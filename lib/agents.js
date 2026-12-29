'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const HOOK_SCRIPT_PATH = path.resolve(__dirname, '..', 'scripts', 'request-approval.js');
const HOOK_MARKER = 'request-approval.js';
const AGY_HOOK_KEY = 'arya-dock-approval';

function getAntigravityHooksPath() {
  return path.join(os.homedir(), '.gemini', 'config', 'hooks.json');
}

function getClaudeSettingsPath() {
  return path.join(os.homedir(), '.claude', 'settings.json');
}

function getCodexHooksPath() {
  const codexHome = process.env.CODEX_HOME && process.env.CODEX_HOME.trim()
    ? process.env.CODEX_HOME.trim()
    : path.join(os.homedir(), '.codex');
  return path.join(codexHome, 'hooks.json');
}

function readJsonObjectSafe(filePath) {
  if (!fs.existsSync(filePath)) {
    return { exists: false, ok: true, data: {} };
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) {
      return { exists: true, ok: true, data: {} };
    }
    const parsed = JSON.parse(raw, (key, value) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new Error(`Rejected forbidden key: ${key}`);
      }
      return value;
    });
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { exists: true, ok: false, error: 'Root JSON value must be an object' };
    }
    return { exists: true, ok: true, data: parsed };
  } catch (err) {
    return { exists: true, ok: false, error: err.message };
  }
}

function writeJsonAtomic(filePath, obj) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function buildHookCommand(agentId, port, mode = 'hook') {
  const safePort = Number.isInteger(Number(port)) && Number(port) >= 1 && Number(port) <= 65535
    ? Number(port)
    : 3333;
  const nodeBin = `"${process.execPath}"`;
  const script = `"${HOOK_SCRIPT_PATH}"`;
  const flag = mode === 'withdraw' ? `--withdraw ${agentId}` : `--hook ${agentId}`;
  return `${nodeBin} ${script} ${flag} --url http://127.0.0.1:${safePort}`;
}

function hasAryaHook(hooksObj, eventName) {
  const list = hooksObj && Array.isArray(hooksObj[eventName]) ? hooksObj[eventName] : [];
  return list.some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const inner = Array.isArray(entry.hooks) ? entry.hooks : [];
    return inner.some(h => h && typeof h.command === 'string' && h.command.includes(HOOK_MARKER));
  });
}

function upsertHookEntry(hooksObj, eventName, command, timeoutSec = 120) {
  const next = { ...hooksObj };
  const existing = Array.isArray(next[eventName]) ? next[eventName] : [];
  const filtered = existing.filter((entry) => {
    if (!entry || typeof entry !== 'object') return true;
    const inner = Array.isArray(entry.hooks) ? entry.hooks : [];
    return !inner.some(h => h && typeof h.command === 'string' && h.command.includes(HOOK_MARKER));
  });
  filtered.push({
    matcher: '*',
    hooks: [{ type: 'command', command, timeout: timeoutSec }]
  });
  next[eventName] = filtered;
  return next;
}

function removeHookEntry(hooksObj, eventName) {
  if (!hooksObj || !Array.isArray(hooksObj[eventName])) return hooksObj;
  const next = { ...hooksObj };
  const filtered = next[eventName].filter((entry) => {
    if (!entry || typeof entry !== 'object') return true;
    const inner = Array.isArray(entry.hooks) ? entry.hooks : [];
    return !inner.some(h => h && typeof h.command === 'string' && h.command.includes(HOOK_MARKER));
  });
  if (filtered.length === 0) {
    delete next[eventName];
  } else {
    next[eventName] = filtered;
  }
  return next;
}

function inspectHookStatus(filePath, eventName) {
  const read = readJsonObjectSafe(filePath);
  if (!read.ok) {
    return { installed: false, error: read.error };
  }
  const hooks = read.data && typeof read.data.hooks === 'object' ? read.data.hooks : null;
  return { installed: hasAryaHook(hooks, eventName), error: null };
}

function inspectAntigravityHookStatus(filePath) {
  const read = readJsonObjectSafe(filePath);
  if (!read.ok) {
    return { installed: false, error: read.error };
  }
  const entry = read.data && typeof read.data[AGY_HOOK_KEY] === 'object' ? read.data[AGY_HOOK_KEY] : null;
  return { installed: hasAryaHook(entry, 'PreToolUse'), error: null };
}

function getAgentsStatus({
  port = 3333,
  antigravityHooksPath = getAntigravityHooksPath(),
  claudeSettingsPath = getClaudeSettingsPath(),
  codexHooksPath = getCodexHooksPath()
} = {}) {
  const safePort = Number.isInteger(Number(port)) && Number(port) >= 1 && Number(port) <= 65535
    ? Number(port)
    : 3333;

  const antigravity = inspectAntigravityHookStatus(antigravityHooksPath);
  const claude = inspectHookStatus(claudeSettingsPath, 'PermissionRequest');
  const codex = inspectHookStatus(codexHooksPath, 'PermissionRequest');

  return {
    agents: [
      {
        id: 'antigravity',
        name: 'Antigravity',
        kind: 'hook',
        connected: antigravity.installed,
        canConfigure: true,
        detail: antigravity.error
          ? `Hooks error: ${antigravity.error}`
          : (antigravity.installed ? 'PreToolUse & PostToolUse hooks installed' : 'Hook not installed'),
        commandHint: 'PreToolUse + PostToolUse hook'
      },
      {
        id: 'claude',
        name: 'Claude Code',
        kind: 'hook',
        connected: claude.installed,
        canConfigure: true,
        detail: claude.error
          ? `Settings error: ${claude.error}`
          : (claude.installed ? 'PermissionRequest & PostToolUse hooks installed' : 'Hook not installed'),
        commandHint: 'PermissionRequest + PostToolUse hook'
      },
      {
        id: 'codex',
        name: 'Codex',
        kind: 'hook',
        connected: codex.installed,
        canConfigure: true,
        detail: codex.error
          ? `Hooks error: ${codex.error}`
          : (codex.installed ? 'PermissionRequest hook installed' : 'Hook not installed'),
        commandHint: 'PermissionRequest hook'
      },
      {
        id: 'http',
        name: 'HTTP / Webhook',
        kind: 'api',
        connected: true,
        canConfigure: false,
        detail: `POST http://127.0.0.1:${safePort}/api/approvals`,
        commandHint: `POST /api/approvals`
      }
    ]
  };
}

function configureAgentHook(agentId, enable, {
  port = 3333,
  antigravityHooksPath = getAntigravityHooksPath(),
  claudeSettingsPath = getClaudeSettingsPath(),
  codexHooksPath = getCodexHooksPath()
} = {}) {
  if (typeof enable !== 'boolean') {
    return { ok: false, code: 'INVALID_INPUT', message: 'enable must be a boolean' };
  }
  if (agentId !== 'antigravity' && agentId !== 'claude' && agentId !== 'codex') {
    return { ok: false, code: 'UNSUPPORTED_AGENT', message: 'Only antigravity, claude, and codex hooks can be configured' };
  }

  let targetPath = codexHooksPath;
  if (agentId === 'antigravity') targetPath = antigravityHooksPath;
  else if (agentId === 'claude') targetPath = claudeSettingsPath;

  const read = readJsonObjectSafe(targetPath);
  if (!read.ok) {
    return { ok: false, code: 'CORRUPT_CONFIG', message: `Cannot update ${agentId} config: ${read.error}` };
  }

  const root = { ...read.data };

  if (agentId === 'antigravity') {
    if (enable) {
      root[AGY_HOOK_KEY] = {
        PreToolUse: [{
          matcher: 'run_command',
          hooks: [{ type: 'command', command: buildHookCommand('antigravity', port, 'hook'), timeout: 120 }]
        }],
        PostToolUse: [{
          matcher: 'run_command',
          hooks: [{ type: 'command', command: buildHookCommand('antigravity', port, 'withdraw'), timeout: 5 }]
        }]
      };
    } else {
      delete root[AGY_HOOK_KEY];
    }
    writeJsonAtomic(targetPath, root);
    return {
      ok: true,
      agentId,
      connected: enable,
      status: getAgentsStatus({ port, antigravityHooksPath, claudeSettingsPath, codexHooksPath })
    };
  }

  let hooks = (root.hooks && typeof root.hooks === 'object' && !Array.isArray(root.hooks))
    ? { ...root.hooks }
    : {};

  if (enable) {
    hooks = upsertHookEntry(hooks, 'PermissionRequest', buildHookCommand(agentId, port, 'hook'), 120);
    if (agentId === 'claude') {
      hooks = upsertHookEntry(hooks, 'PostToolUse', buildHookCommand(agentId, port, 'withdraw'), 5);
    }
  } else {
    hooks = removeHookEntry(hooks, 'PermissionRequest');
    if (agentId === 'claude') {
      hooks = removeHookEntry(hooks, 'PostToolUse');
    }
  }

  if (Object.keys(hooks).length === 0) {
    delete root.hooks;
  } else {
    root.hooks = hooks;
  }

  writeJsonAtomic(targetPath, root);
  return {
    ok: true,
    agentId,
    connected: enable,
    status: getAgentsStatus({ port, antigravityHooksPath, claudeSettingsPath, codexHooksPath })
  };
}

module.exports = {
  getAgentsStatus,
  configureAgentHook,
  readJsonObjectSafe
};
