'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { getAgentsStatus, configureAgentHook, readJsonObjectSafe } = require('../lib/agents');

test('Agents connector: install, idempotency, preserve existing hooks, uninstall, and corrupt JSON guard', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-agents-'));
  const agyPath = path.join(tmpDir, '.gemini', 'config', 'hooks.json');
  const claudePath = path.join(tmpDir, '.claude', 'settings.json');
  const codexPath = path.join(tmpDir, '.codex', 'hooks.json');

  try {
    // Initial status (missing files -> not installed)
    const initial = getAgentsStatus({ port: 3333, antigravityHooksPath: agyPath, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    assert.equal(initial.agents.find(a => a.id === 'antigravity').connected, false);
    assert.equal(initial.agents.find(a => a.id === 'claude').connected, false);
    assert.equal(initial.agents.find(a => a.id === 'codex').connected, false);

    // Enable & disable Antigravity hook while preserving existing top-level hooks
    fs.mkdirSync(path.dirname(agyPath), { recursive: true });
    fs.writeFileSync(agyPath, JSON.stringify({ 'custom-lint': { enabled: true } }));
    const agyOn = configureAgentHook('antigravity', true, { port: 3333, antigravityHooksPath: agyPath, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    assert.equal(agyOn.ok, true);
    assert.equal(agyOn.connected, true);
    const parsedAgy = JSON.parse(fs.readFileSync(agyPath, 'utf8'));
    assert.equal(parsedAgy['custom-lint'].enabled, true);
    assert.match(parsedAgy['arya-dock-approval'].PreToolUse[0].hooks[0].command, /--hook antigravity/);
    configureAgentHook('antigravity', false, { port: 3333, antigravityHooksPath: agyPath, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    assert.equal(getAgentsStatus({ antigravityHooksPath: agyPath, claudeSettingsPath: claudePath, codexHooksPath: codexPath }).agents.find(a => a.id === 'antigravity').connected, false);

    // Seed existing user settings & hook in Claude settings.json
    fs.mkdirSync(path.dirname(claudePath), { recursive: true });
    fs.writeFileSync(claudePath, JSON.stringify({
      theme: 'dark',
      hooks: {
        PermissionRequest: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo user-hook' }] }]
      }
    }));

    // Enable Claude hook
    const claudeOn = configureAgentHook('claude', true, { port: 4444, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    assert.equal(claudeOn.ok, true);
    assert.equal(claudeOn.connected, true);

    const parsedClaude = JSON.parse(fs.readFileSync(claudePath, 'utf8'));
    assert.equal(parsedClaude.theme, 'dark');
    assert.equal(parsedClaude.hooks.PermissionRequest.length, 2);
    assert.equal(parsedClaude.hooks.PostToolUse.length, 1);
    assert.match(parsedClaude.hooks.PermissionRequest[1].hooks[0].command, /--hook claude --url http:\/\/127\.0\.0\.1:4444/);

    // Idempotent re-enable does not duplicate
    configureAgentHook('claude', true, { port: 4444, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    const parsedClaude2 = JSON.parse(fs.readFileSync(claudePath, 'utf8'));
    assert.equal(parsedClaude2.hooks.PermissionRequest.length, 2);

    // Disable Claude hook preserves user hook
    const claudeOff = configureAgentHook('claude', false, { port: 4444, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    assert.equal(claudeOff.ok, true);
    const parsedClaude3 = JSON.parse(fs.readFileSync(claudePath, 'utf8'));
    assert.equal(parsedClaude3.hooks.PermissionRequest.length, 1);
    assert.equal(parsedClaude3.hooks.PostToolUse, undefined);

    // Enable & disable Codex hook
    const codexOn = configureAgentHook('codex', true, { port: 3333, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    assert.equal(codexOn.ok, true);
    assert.equal(getAgentsStatus({ claudeSettingsPath: claudePath, codexHooksPath: codexPath }).agents.find(a => a.id === 'codex').connected, true);
    configureAgentHook('codex', false, { port: 3333, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    assert.equal(getAgentsStatus({ claudeSettingsPath: claudePath, codexHooksPath: codexPath }).agents.find(a => a.id === 'codex').connected, false);

    // Corrupt JSON fails closed without overwriting
    fs.writeFileSync(codexPath, '{ broken json');
    const corruptRes = configureAgentHook('codex', true, { port: 3333, claudeSettingsPath: claudePath, codexHooksPath: codexPath });
    assert.equal(corruptRes.ok, false);
    assert.equal(corruptRes.code, 'CORRUPT_CONFIG');
    assert.equal(fs.readFileSync(codexPath, 'utf8'), '{ broken json');

    // Unsupported agent & invalid enable
    assert.equal(configureAgentHook('unknown', true).code, 'UNSUPPORTED_AGENT');
    assert.equal(configureAgentHook('claude', 'yes').code, 'INVALID_INPUT');
    assert.equal(readJsonObjectSafe(codexPath).ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
