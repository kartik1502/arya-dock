'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {
  parseArgs,
  loadAuthCredentials,
  buildHookPayload,
  postApproval,
  exitCodeForStatus
} = require('../scripts/request-approval');

test('request-approval CLI: parseArgs, exitCodeForStatus, loadAuthCredentials, and postApproval', async () => {
  const opts = parseArgs([
    '--url', 'http://127.0.0.1:4444',
    '--token', 'tok123',
    '--editor-key', 'ed123',
    '--agent', 'Antigravity',
    '--title', 'Run build',
    '--command', 'npm run build',
    '--description', 'Build bundle',
    '--risk', 'high',
    '--timeout', '5000'
  ]);
  assert.equal(opts.url, 'http://127.0.0.1:4444');
  assert.equal(opts.token, 'tok123');
  assert.equal(opts.editorKey, 'ed123');
  assert.equal(opts.agent, 'Antigravity');
  assert.equal(opts.risk, 'high');
  assert.equal(opts.timeoutMs, 5000);

  assert.equal(exitCodeForStatus('approved'), 0);
  assert.equal(exitCodeForStatus('answered'), 0);
  assert.equal(exitCodeForStatus('denied'), 2);
  assert.equal(exitCodeForStatus('expired'), 3);

  const hookPayload = buildHookPayload('claude', JSON.stringify({
    session_id: 's-1',
    tool_name: 'Bash',
    tool_input: { command: 'npm test' },
    cwd: '/repo'
  }), opts);
  assert.equal(hookPayload.agent, 'Claude Code');
  assert.equal(hookPayload.risk, 'high');
  assert.equal(hookPayload.command, 'npm test');
  assert.equal(hookPayload.options.length, 2);

  const agyPayload = buildHookPayload('antigravity', JSON.stringify({
    conversationId: 'conv-1',
    cwd: 'E:\\arya-dock',
    toolCall: {
      name: 'run_command',
      args: { CommandLine: 'git status', BypassSandbox: true }
    }
  }), opts);
  assert.equal(agyPayload.agent, 'Antigravity');
  assert.equal(agyPayload.risk, 'high');
  assert.equal(agyPayload.session, 'conv-1');
  assert.equal(agyPayload.command, 'git status');
  assert.equal(agyPayload.options.length, 3);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-cli-auth-'));
  const tmpAuth = path.join(tmpDir, 'auth.json');
  fs.writeFileSync(tmpAuth, JSON.stringify({ pairingToken: 'p1', editorKey: 'e1' }));
  assert.deepEqual(loadAuthCredentials(tmpAuth), { pairingToken: 'p1', editorKey: 'e1' });
  assert.deepEqual(loadAuthCredentials(path.join(tmpDir, 'missing.json')), {});
  fs.rmSync(tmpDir, { recursive: true, force: true });

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const payload = JSON.parse(raw);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'a1', status: 'approved', title: payload.title }));
    });
  });

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const port = server.address().port;
    const res = await postApproval({
      ...opts,
      url: `http://127.0.0.1:${port}`
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.data.status, 'approved');
    assert.equal(res.data.title, 'Run build');
  } finally {
    await new Promise(r => server.close(r));
  }
});
