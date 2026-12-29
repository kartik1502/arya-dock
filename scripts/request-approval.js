#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { getDefaultAuthPath } = require('../lib/auth');

function parseArgs(argv) {
  const opts = {
    url: process.env.ARYA_DOCK_URL || 'http://127.0.0.1:3333',
    token: process.env.ARYA_PAIRING_TOKEN || '',
    editorKey: process.env.ARYA_EDITOR_KEY || '',
    agent: 'AI Agent',
    title: 'Approval Required',
    command: '',
    description: '',
    risk: 'medium',
    kind: 'permission',
    session: '',
    hook: '',
    withdraw: '',
    timeoutMs: 120000
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--url' && next) { opts.url = next; i++; }
    else if (arg === '--token' && next) { opts.token = next; i++; }
    else if (arg === '--editor-key' && next) { opts.editorKey = next; i++; }
    else if (arg === '--agent' && next) { opts.agent = next; i++; }
    else if (arg === '--title' && next) { opts.title = next; i++; }
    else if (arg === '--command' && next) { opts.command = next; i++; }
    else if (arg === '--description' && next) { opts.description = next; i++; }
    else if (arg === '--risk' && next) { opts.risk = next; i++; }
    else if (arg === '--kind' && next) { opts.kind = next; i++; }
    else if (arg === '--session' && next) { opts.session = next; i++; }
    else if (arg === 'hook' || (arg === '--hook' && next)) { if (arg === '--hook') { opts.hook = next; i++; } }
    else if (arg === '--withdraw' && next) { opts.withdraw = next; i++; }
    else if (arg === '--timeout' && next) {
      const parsed = Number.parseInt(next, 10);
      if (!Number.isNaN(parsed) && parsed > 0) opts.timeoutMs = parsed;
      i++;
    }
  }
  return opts;
}

function loadAuthCredentials(authPath = getDefaultAuthPath()) {
  try {
    if (!fs.existsSync(authPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(authPath, 'utf8'));
    return {
      pairingToken: typeof parsed.pairingToken === 'string' ? parsed.pairingToken : '',
      editorKey: typeof parsed.editorKey === 'string' ? parsed.editorKey : ''
    };
  } catch (_) {
    return {};
  }
}

function readStdinSync() {
  try {
    if (process.stdin.isTTY) return '';
    return fs.readFileSync(0, 'utf8');
  } catch (_) {
    return '';
  }
}

function buildHookPayload(hookAgent, rawInput, opts) {
  let input = {};
  try {
    input = rawInput && rawInput.trim() ? JSON.parse(rawInput) : {};
  } catch (_) {
    input = {};
  }

  if (hookAgent === 'antigravity') {
    const toolCall = input.toolCall && typeof input.toolCall === 'object' ? input.toolCall : {};
    const toolName = typeof toolCall.name === 'string' ? toolCall.name : 'run_command';
    const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : {};
    const cmd = typeof args.CommandLine === 'string'
      ? args.CommandLine
      : (typeof args.Path === 'string' ? args.Path : JSON.stringify(args).slice(0, 400));
    const isHighRisk = Boolean(args.BypassSandbox);

    return {
      agent: 'Antigravity',
      kind: 'permission',
      title: `Antigravity: ${toolName}`,
      command: cmd === '{}' ? '' : cmd,
      description: typeof input.cwd === 'string' ? `Working dir: ${input.cwd}` : '',
      session: typeof input.conversationId === 'string' ? input.conversationId : opts.session,
      risk: isHighRisk ? 'high' : 'medium',
      options: [
        { value: 'allow', label: 'Allow', style: 'primary' },
        { value: 'ask', label: 'Ask on PC', style: 'secondary' },
        { value: 'deny', label: 'Deny', style: 'danger' }
      ],
      timeoutMs: opts.timeoutMs
    };
  }

  const agentName = hookAgent === 'codex' ? 'Codex' : 'Claude Code';
  const tool = typeof input.tool_name === 'string' ? input.tool_name : 'Tool';
  const toolInput = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
  const cmd = typeof toolInput.command === 'string'
    ? toolInput.command
    : (typeof toolInput.file_path === 'string' ? toolInput.file_path : JSON.stringify(toolInput).slice(0, 400));

  return {
    agent: agentName,
    kind: 'permission',
    title: `${agentName}: ${tool}`,
    command: cmd === '{}' ? '' : cmd,
    description: typeof input.cwd === 'string' ? `Working dir: ${input.cwd}` : '',
    session: typeof input.session_id === 'string' ? input.session_id : opts.session,
    risk: tool === 'Bash' ? 'high' : 'medium',
    options: [
      { value: 'allow_once', label: 'Allow Once', style: 'primary' },
      { value: 'deny', label: 'Deny', style: 'danger' }
    ],
    timeoutMs: opts.timeoutMs
  };
}

function postJson(endpointPath, opts, payloadObj) {
  return new Promise((resolve, reject) => {
    const base = new URL(endpointPath, opts.url);
    const client = base.protocol === 'https:' ? https : http;
    const creds = (!opts.token || !opts.editorKey) ? loadAuthCredentials() : {};
    const token = opts.token || creds.pairingToken || '';
    const editorKey = opts.editorKey || creds.editorKey || '';

    const body = JSON.stringify(payloadObj);
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body)
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (editorKey) headers['X-Editor-Key'] = editorKey;

    const req = client.request({
      hostname: base.hostname,
      port: base.port,
      path: base.pathname + base.search,
      method: 'POST',
      headers
    }, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          const data = raw ? JSON.parse(raw) : {};
          resolve({ statusCode: res.statusCode, data });
        } catch (err) {
          reject(err);
        }
      });
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function postApproval(opts) {
  return postJson('/api/approvals', opts, {
    agent: opts.agent,
    kind: opts.kind,
    title: opts.title,
    command: opts.command,
    description: opts.description,
    risk: opts.risk,
    session: opts.session,
    timeoutMs: opts.timeoutMs
  });
}

function exitCodeForStatus(status) {
  if (status === 'approved' || status === 'answered') return 0;
  if (status === 'denied') return 2;
  return 3;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  try {
    if (opts.withdraw) {
      const raw = readStdinSync();
      let input = {};
      try { input = raw && raw.trim() ? JSON.parse(raw) : {}; } catch (_) {}
      const session = typeof input.session_id === 'string'
        ? input.session_id
        : (typeof input.conversationId === 'string' ? input.conversationId : opts.session);
      if (session) {
        let agent = 'Claude Code';
        if (opts.withdraw === 'codex') agent = 'Codex';
        else if (opts.withdraw === 'antigravity') agent = 'Antigravity';
        await postJson('/api/approvals/withdraw', opts, { session, agent, reason: 'pc_answered' });
      }
      process.exit(0);
    }

    if (opts.hook) {
      const payload = buildHookPayload(opts.hook, readStdinSync(), opts);
      const res = await postJson('/api/approvals', opts, payload);
      if (opts.hook === 'antigravity') {
        if (res.statusCode === 200 && res.data) {
          if (res.data.status === 'approved' || res.data.value === 'allow') {
            process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
          } else if (res.data.status === 'denied' || res.data.value === 'deny') {
            process.stdout.write(JSON.stringify({ decision: 'deny', reason: 'Denied from Arya Dock operator' }) + '\n');
          } else {
            process.stdout.write(JSON.stringify({ decision: 'ask' }) + '\n');
          }
        } else {
          process.stdout.write(JSON.stringify({ decision: 'ask' }) + '\n');
        }
        process.exit(0);
      }
      if (res.statusCode === 200 && res.data) {
        if (res.data.status === 'approved' || (res.data.status === 'answered' && res.data.value !== 'deny')) {
          process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } }) + '\n');
        } else if (res.data.status === 'denied' || res.data.value === 'deny') {
          process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'Denied from Arya Dock operator' } } }) + '\n');
        }
      }
      process.exit(0);
    }

    const res = await postApproval(opts);
    process.stdout.write(JSON.stringify(res.data) + '\n');
    if (res.statusCode !== 200) {
      process.exit(3);
    }
    process.exit(exitCodeForStatus(res.data && res.data.status));
  } catch (err) {
    if (opts.hook || opts.withdraw) {
      process.exit(0);
    }
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(3);
  }
}

if (require.main === module) {
  void main();
}

module.exports = {
  parseArgs,
  loadAuthCredentials,
  buildHookPayload,
  postApproval,
  postJson,
  exitCodeForStatus
};
