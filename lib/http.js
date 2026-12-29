const fs = require('fs');
const path = require('path');
const { safeEqual, isLocalAddress, getRole } = require('./auth');
const { getInstalledApplications, getSuggestedProjectDirs } = require('./apps');
const { validateConfig, CURRENT_SCHEMA_VERSION } = require('./config');
const { listWidgets, WIDGET_CATEGORIES } = require('./widgets/catalog');
const { getTemplates } = require('./widgets/templates');
const {
  STATIC_PRESETS,
  detectHostEcosystem,
  generateCuratedWorkspaces,
  ALLOWED_STARTER_IDS
} = require('./presets');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

/**
 * Creates the HTTP request handler for static assets and REST API endpoints.
 */
function readJsonBody(req, res, { maxBytes = 2 * 1024 * 1024, emptyAsObject = false } = {}) {
  return new Promise((resolve) => {
    let body = '';
    let receivedBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > maxBytes) {
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `Payload Too Large: exceeds ${maxBytes} byte limit`, code: 'ERR_PAYLOAD_TOO_LARGE' }));
        req.destroy();
        resolve(null);
        return;
      }
      body += chunk;
    });

    req.on('end', () => {
      if (aborted) return;
      if (!body.trim() && emptyAsObject) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(body, (key, value) => {
          if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
            throw new Error(`Dangerous prototype pollution key rejected: ${key}`);
          }
          return value;
        });
        resolve(parsed);
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Malformed JSON payload: ' + err.message, code: 'ERR_INVALID_PAYLOAD' }));
        resolve(null);
      }
    });

    req.on('error', () => {
      if (!aborted) {
        aborted = true;
        resolve(null);
      }
    });
  });
}

function createHttpHandler(options = {}) {
  const {
    credentials,
    getConfig,
    onImportConfig,
    approvalBroker = null,
    getAgentsStatus = null,
    onConfigureAgent = null,
    publicDir = path.join(__dirname, '..', 'public'),
    mockClientIp = null
  } = options;

  return function handleHttpRequest(req, res) {
    // Check raw path (before query string) for traversal attacks
    const rawPath = (req.url || '').split('?')[0];
    let decodedRawPath = '';
    try {
      decodedRawPath = decodeURIComponent(rawPath);
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Bad Request');
      return;
    }

    if (rawPath.includes('..') || rawPath.includes('%2e') || rawPath.includes('%2E') || decodedRawPath.includes('..')) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Access Denied');
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Bad Request');
      return;
    }

    let reqPath = parsedUrl.pathname;
    const normalizedReqPath = (reqPath.length > 1 && reqPath.endsWith('/')) ? reqPath.slice(0, -1) : reqPath;
    const clientIp = mockClientIp || req.socket.remoteAddress;

    // Helper: authenticate HTTP request
    function checkHttpAuth() {
      let authHeader = req.headers['authorization'];
      if (Array.isArray(authHeader)) authHeader = authHeader[0];
      let token = null;
      if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        token = authHeader.slice(7).trim();
      } else if (req.headers['x-pairing-token']) {
        const h = req.headers['x-pairing-token'];
        token = Array.isArray(h) ? h[0] : h;
      } else {
        token = parsedUrl.searchParams.get('token');
      }
      return token && safeEqual(token, credentials.pairingToken);
    }

    // Helper: verify editor role privilege
    function checkEditorPrivilege() {
      let editKey = req.headers['x-editor-key'];
      if (Array.isArray(editKey)) editKey = editKey[0];
      return getRole(clientIp, editKey, credentials.editorKey) === 'editor';
    }

    // Security Headers: tightened CSP connect-src, Referrer-Policy, nosniff, DENY
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss: http://127.0.0.1:* ws://127.0.0.1:*; font-src 'self';"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');

    // Health check endpoint (for container probes, systemd, and uptime monitoring)
    if (normalizedReqPath === '/health' || normalizedReqPath === '/api/health') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain', 'Allow': 'GET, HEAD' });
        res.end('Method Not Allowed');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate'
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(JSON.stringify({
        status: 'ok',
        uptime: Math.floor(process.uptime()),
        timestamp: Date.now()
      }));
      return;
    }

    const guardApiRoute = (allowedMethods, { requireEditor = false, forbiddenMessage = 'Forbidden: editor privilege required', plainMethodError = false } = {}) => {
      if (!allowedMethods.includes(req.method)) {
        if (typeof req.resume === 'function') req.resume();
        if (plainMethodError) {
          res.writeHead(405, { 'Content-Type': 'text/plain', 'Allow': allowedMethods.join(', ') });
          res.end('Method Not Allowed');
        } else {
          res.writeHead(405, { 'Content-Type': 'application/json', 'Allow': allowedMethods.join(', ') });
          res.end(JSON.stringify({ error: 'Method Not Allowed', code: 'ERR_METHOD_NOT_ALLOWED' }));
        }
        return false;
      }
      if (!checkHttpAuth()) {
        if (typeof req.resume === 'function') req.resume();
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized: pairing token required', code: 'ERR_UNAUTHORIZED' }));
        return false;
      }
      if (requireEditor && !checkEditorPrivilege()) {
        if (typeof req.resume === 'function') req.resume();
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: forbiddenMessage, code: 'ERR_FORBIDDEN' }));
        return false;
      }
      return true;
    };

    const sendJsonNoCache = (payload, extraHeaders = {}, contentType = 'application/json; charset=utf-8') => {
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        ...extraHeaders
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };

    // API Route: Widget catalog (requires pairing token)
    if (normalizedReqPath === '/api/widgets/catalog') {
      if (!guardApiRoute(['GET', 'HEAD'])) return;
      sendJsonNoCache({
        status: 'ok',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        categories: WIDGET_CATEGORIES,
        widgets: listWidgets()
      });
      return;
    }

    // API Route: Canvas templates (requires pairing token)
    if (normalizedReqPath === '/api/widgets/templates') {
      if (!guardApiRoute(['GET', 'HEAD'])) return;
      sendJsonNoCache({
        status: 'ok',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        templates: getTemplates()
      });
      return;
    }

    // API Route: Installed system applications (requires pairing token AND editor role)
    if (normalizedReqPath === '/api/apps') {
      if (!guardApiRoute(['GET', 'HEAD'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required for application scan',
        plainMethodError: true
      })) return;

      const forceRefresh = parsedUrl.searchParams.get('refresh') === 'true';
      const apps = getInstalledApplications(forceRefresh);
      sendJsonNoCache(apps, {}, 'application/json');
      return;
    }

    // API Route: Suggested project directories (requires pairing token AND editor role)
    if (normalizedReqPath === '/api/directories') {
      if (!guardApiRoute(['GET', 'HEAD'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required for directory suggestions',
        plainMethodError: true
      })) return;

      const appConfig = (typeof getConfig === 'function') ? getConfig() : (options.appConfig || {});
      const dirs = getSuggestedProjectDirs(appConfig.suggestedDirs);
      sendJsonNoCache(dirs, {}, 'application/json');
      return;
    }

    // API Route: Static Presets Catalog (requires pairing token)
    if (normalizedReqPath === '/api/presets/catalog') {
      if (!guardApiRoute(['GET', 'HEAD'])) return;
      sendJsonNoCache({ presets: STATIC_PRESETS }, {}, 'application/json');
      return;
    }

    // API Route: Host Ecosystem Diagnostic Scan (requires pairing token AND editor role)
    if (normalizedReqPath === '/api/presets/detect') {
      if (!guardApiRoute(['GET', 'HEAD'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required for ecosystem scan'
      })) return;

      const forceRefresh = parsedUrl.searchParams.get('refresh') === 'true';
      detectHostEcosystem({ forceRefresh })
        .then((detected) => {
          sendJsonNoCache(detected, {}, 'application/json');
        })
        .catch((err) => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Failed to detect host ecosystem: ' + err.message, code: 'ERR_INTERNAL' }));
        });
      return;
    }

    // API Route: AI Agent Approvals (host emits & blocks; operator/editor resolves via WS)
    if (normalizedReqPath === '/api/approvals') {
      if (!approvalBroker) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Approval broker unavailable', code: 'ERR_UNAVAILABLE' }));
        return;
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        if (!guardApiRoute(['GET', 'HEAD'])) return;
        sendJsonNoCache({
          pending: approvalBroker.listPending(),
          history: typeof approvalBroker.listHistory === 'function' ? approvalBroker.listHistory() : []
        });
        return;
      }

      if (!guardApiRoute(['POST'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required to emit approvals'
      })) return;

      void readJsonBody(req, res, { maxBytes: 64 * 1024, emptyAsObject: true }).then(async (payload) => {
        if (!payload) return;

        const created = approvalBroker.createRequest(payload);
        if (!created.ok) {
          const status = created.code === 'TOO_MANY_PENDING' ? 429 : 400;
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: created.message, code: created.code }));
          return;
        }

        if (typeof req.setTimeout === 'function') req.setTimeout(0);
        if (typeof res.setTimeout === 'function') res.setTimeout(0);

        const ac = new AbortController();
        const onClose = () => {
          if (!res.writableEnded) {
            ac.abort();
            approvalBroker.cancelRequest(created.request.id, 'client_disconnected');
          }
        };
        res.on('close', onClose);

        try {
          const result = await approvalBroker.waitForDecision(created.request.id, ac.signal);
          res.removeListener('close', onClose);
          if (!res.writableEnded) {
            sendJsonNoCache(result);
          }
        } catch (_) {
          res.removeListener('close', onClose);
        }
      });
      return;
    }

    // API Route: Withdraw pending approvals (e.g. answered on host PC)
    if (normalizedReqPath === '/api/approvals/withdraw') {
      if (!approvalBroker) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Approval broker unavailable', code: 'ERR_UNAVAILABLE' }));
        return;
      }
      if (!guardApiRoute(['POST'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required to withdraw approvals'
      })) return;

      void readJsonBody(req, res, { maxBytes: 16 * 1024, emptyAsObject: true }).then((payload) => {
        if (!payload) return;
        const reason = typeof payload.reason === 'string' ? payload.reason : 'pc_answered';
        if (typeof payload.id === 'string' && payload.id.trim()) {
          const cancelled = approvalBroker.cancelRequest(payload.id.trim(), reason, 'withdrawn');
          if (!cancelled.ok) {
            const code = cancelled.code === 'ALREADY_RESOLVED' ? 409 : 404;
            res.writeHead(code, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: cancelled.message, code: cancelled.code }));
            return;
          }
          sendJsonNoCache({ withdrawn: 1, results: [cancelled.result] });
          return;
        }
        if (typeof payload.session === 'string' && payload.session.trim()) {
          const results = approvalBroker.withdrawBySession(payload.session.trim(), payload.agent || '', reason);
          sendJsonNoCache({ withdrawn: results.length, results });
          return;
        }
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'id or session is required', code: 'INVALID_INPUT' }));
      });
      return;
    }

    // API Route: Agent Connectors Status (read-only for authenticated operators & editors)
    if (normalizedReqPath === '/api/agents') {
      if (!guardApiRoute(['GET', 'HEAD'])) return;
      const status = typeof getAgentsStatus === 'function' ? getAgentsStatus() : { agents: [] };
      sendJsonNoCache(status);
      return;
    }

    // API Route: Configure local agent hooks (editor-only)
    if (normalizedReqPath === '/api/agents/configure') {
      if (!guardApiRoute(['POST'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required to configure agents'
      })) return;
      if (typeof onConfigureAgent !== 'function') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Agent configuration unavailable', code: 'ERR_UNAVAILABLE' }));
        return;
      }
      void readJsonBody(req, res, { maxBytes: 8 * 1024 }).then((payload) => {
        if (!payload) return;
        const agentId = typeof payload.agentId === 'string' ? payload.agentId.trim().toLowerCase() : '';
        const enable = payload.enable;
        const result = onConfigureAgent(agentId, enable);
        if (!result.ok) {
          const status = result.code === 'CORRUPT_CONFIG' ? 409 : 400;
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: result.message, code: result.code }));
          return;
        }
        sendJsonNoCache({ status: 'ok', ...result });
      });
      return;
    }

    // API Route: Apply Starter Workspaces (requires pairing token AND editor role)
    if (normalizedReqPath === '/api/presets/apply') {
      if (!guardApiRoute(['POST'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required to apply presets'
      })) return;

      void readJsonBody(req, res, { maxBytes: 2 * 1024 * 1024 }).then(async (payload) => {
        if (!payload) return;

        const appConfig = (typeof getConfig === 'function') ? getConfig() : (options.appConfig || {});
        const mode = (typeof payload.mode === 'string') ? payload.mode.toLowerCase() : 'replace';

        if (mode === 'skip') {
          const nextConfig = {
            ...appConfig,
            onboardingCompleted: true
          };
          if (typeof onImportConfig === 'function') {
            try {
              await onImportConfig(nextConfig);
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Failed to persist configuration: ' + err.message, code: 'ERR_INTERNAL' }));
              return;
            }
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'ok', onboardingCompleted: true }));
          return;
        }

        const rawIds = Array.isArray(payload.workspaceIds) ? payload.workspaceIds : ['developer'];
        const selectedIds = rawIds.filter(id => ALLOWED_STARTER_IDS.includes(id));
        if (selectedIds.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'At least one valid workspaceId required', code: 'ERR_INVALID_PAYLOAD' }));
          return;
        }

        let detected;
        try {
          detected = await detectHostEcosystem();
        } catch (_) {
          detected = {};
        }

        const starterWorkspaces = generateCuratedWorkspaces(selectedIds, detected);
        let nextWorkspaces = [];

        if (mode === 'merge') {
          nextWorkspaces = Array.isArray(appConfig.workspaces) ? [...appConfig.workspaces] : [];
          for (const sw of starterWorkspaces) {
            const existingIdx = nextWorkspaces.findIndex(w => w.id === sw.id);
            if (existingIdx !== -1) {
              nextWorkspaces[existingIdx] = sw;
            } else {
              nextWorkspaces.push(sw);
            }
          }
        } else {
          // 'replace'
          nextWorkspaces = starterWorkspaces;
        }

        const nextConfig = {
          ...appConfig,
          onboardingCompleted: true,
          activeWorkspaceId: nextWorkspaces[0] ? nextWorkspaces[0].id : 'developer',
          workspaces: nextWorkspaces
        };

        if (typeof onImportConfig === 'function') {
          try {
            await onImportConfig(nextConfig);
          } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Failed to persist configuration: ' + err.message, code: 'ERR_INTERNAL' }));
            return;
          }
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'ok',
          workspaceCount: nextWorkspaces.length,
          workspacesCount: nextWorkspaces.length,
          activeWorkspaceId: nextConfig.activeWorkspaceId,
          onboardingCompleted: true
        }));
      });

      return;
    }

    // API Route: Configuration Export (requires pairing token AND editor role)
    if (normalizedReqPath === '/api/config/export') {
      if (!guardApiRoute(['GET', 'HEAD'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required to export configuration'
      })) return;

      const appConfig = (typeof getConfig === 'function') ? getConfig() : (options.appConfig || {});
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const timestampStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const filename = `arya-dock-config-${timestampStr}.json`;

      const exportPayload = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        onboardingCompleted: Boolean(appConfig.onboardingCompleted),
        activeWorkspaceId: appConfig.activeWorkspaceId || (appConfig.workspaces && appConfig.workspaces[0] && appConfig.workspaces[0].id) || 'developer',
        appearance: appConfig.appearance || undefined,
        workspaces: Array.isArray(appConfig.workspaces) ? appConfig.workspaces : [],
        profiles: (appConfig.profiles && typeof appConfig.profiles === 'object') ? appConfig.profiles : {},
        exportedAt: Date.now()
      };

      sendJsonNoCache(
        JSON.stringify(exportPayload, null, 2),
        { 'Content-Disposition': `attachment; filename="${filename}"` }
      );
      return;
    }

    // API Route: Configuration Import (requires pairing token AND editor role)
    if (normalizedReqPath === '/api/config/import') {
      if (!guardApiRoute(['POST'], {
        requireEditor: true,
        forbiddenMessage: 'Forbidden: editor privilege required to import configuration'
      })) return;

      const contentType = (req.headers['content-type'] || '').toLowerCase();
      if (!contentType.startsWith('application/json')) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Bad Request: Content-Type must be application/json', code: 'ERR_INVALID_CONTENT_TYPE' }));
        return;
      }

      let totalBytes = 0;
      let bodyText = '';
      const MAX_BYTES = 2 * 1024 * 1024; // 2MB
      let aborted = false;

      req.on('data', chunk => {
        if (aborted) return;
        totalBytes += chunk.length;
        if (totalBytes > MAX_BYTES) {
          aborted = true;
          req.destroy();
          if (!res.headersSent) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              error: 'Payload Too Large: import configuration exceeds 2MB limit',
              code: 'ERR_PAYLOAD_TOO_LARGE'
            }));
          }
          return;
        }
        bodyText += chunk;
      });

      req.on('end', async () => {
        if (aborted) return;

        let parsed = null;
        try {
          if (!bodyText.trim()) {
            throw new Error('Empty request body');
          }
          parsed = JSON.parse(bodyText, (key, value) => {
            if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
              throw new Error(`Prohibited prototype key "${key}" detected`);
            }
            return value;
          });
        } catch (parseErr) {
          if (!res.headersSent) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              error: `Bad Request: Malformed JSON or security violation (${parseErr.message})`,
              code: 'ERR_INVALID_JSON'
            }));
          }
          return;
        }

        const validation = validateConfig(parsed, { repair: false });
        if (!validation.valid) {
          if (!res.headersSent) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              error: `Bad Request: ${validation.error}`,
              code: 'ERR_INVALID_SCHEMA'
            }));
          }
          return;
        }

        if (typeof onImportConfig !== 'function') {
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              error: 'Internal Server Error: onImportConfig handler not configured',
              code: 'ERR_IMPORT_FAILED'
            }));
          }
          return;
        }

        try {
          await onImportConfig(validation.config);
          if (!res.headersSent) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              status: 'ok',
              message: 'Configuration successfully imported',
              workspaceCount: validation.config.workspaces.length,
              activeWorkspaceId: validation.config.activeWorkspaceId
            }));
          }
        } catch (importErr) {
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              error: `Internal Server Error: Import application failed (${importErr.message})`,
              code: 'ERR_IMPORT_FAILED'
            }));
          }
        }
      });

      return;
    }

    // Static Files Serving - only allow GET and HEAD
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain', 'Allow': 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }

    if (reqPath === '/' || reqPath === '') reqPath = '/index.html';

    const safePath = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
    const filePath = path.resolve(publicDir, '.' + safePath);

    // Path traversal check
    const relative = path.relative(publicDir, filePath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Access Denied');
      return;
    }

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = Object.prototype.hasOwnProperty.call(MIME_TYPES, ext) ? MIME_TYPES[ext] : 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'Content-Length': stats.size
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
        }
        res.end('Internal Server Error');
      });
      stream.pipe(res);
    });
  };
}

module.exports = {
  createHttpHandler,
  MIME_TYPES
};
