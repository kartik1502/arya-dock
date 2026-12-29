'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const WebSocket = require('ws');
const { createServer } = require('../server');
const platform = require('../platform');

function makeTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-approvals-'));
  return {
    dir,
    configPath: path.join(dir, 'config.json'),
    authPath: path.join(dir, 'auth.json')
  };
}

function httpRequestJson(url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = http.request({
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      method,
      headers: {
        Connection: 'close',
        ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      }
    }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: raw ? JSON.parse(raw) : null });
        } catch (_) {
          resolve({ status: res.statusCode, data: raw });
        }
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(JSON.stringify(body));
    req.end();
  });
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()));
    });
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

async function waitForMsg(messages, predicate, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = messages.find(predicate);
    if (found) return found;
    await new Promise(r => setTimeout(r, 15));
  }
  throw new Error('Timed out waiting for WS message');
}

test('Approvals HTTP + WS: host emits approval, remote operator approves, host unblocks', async () => {
  const { dir, configPath, authPath } = makeTempPaths();
  const fakeAdapter = platform.adapters.fake.createFakeAdapter({ initialApp: 'code' });
  const instance = createServer({ configPath, authPath, platformAdapter: fakeAdapter, registerSignalHandlers: false });

  try {
    await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
    const port = instance.server.address().port;
    const token = instance.credentials.pairingToken;
    const editorKey = instance.credentials.editorKey;
    const base = `http://127.0.0.1:${port}`;

    // 1. Unauthenticated POST /api/approvals -> 401
    const unauth = await httpRequestJson(`${base}/api/approvals`, {
      method: 'POST',
      body: { title: 'Test' }
    });
    assert.equal(unauth.status, 401);

    // 2. Connect two WS clients (both authenticated; localhost is editor, we also verify operator via mock/ws)
    const c1 = await connectWs(`ws://127.0.0.1:${port}/ws?token=${token}`);
    const init1 = await waitForMsg(c1.messages, m => m.type === 'INIT');
    assert.ok(Array.isArray(init1.pendingApprovals));

    // Simulate remote operator WS client using server's approvalBroker directly as operator role
    const c2 = await connectWs(`ws://127.0.0.1:${port}/ws?token=${token}`);
    await waitForMsg(c2.messages, m => m.type === 'INIT');

    // 3. Host emits blocking approval via POST /api/approvals
    const hostPostPromise = httpRequestJson(`${base}/api/approvals?token=${token}`, {
      method: 'POST',
      headers: { 'X-Editor-Key': editorKey },
      body: {
        agent: 'Antigravity',
        title: 'Run npm test',
        command: 'npm test',
        description: 'Execute test suite',
        risk: 'low',
        timeoutMs: 10000
      }
    });

    const reqMsg1 = await waitForMsg(c1.messages, m => m.type === 'APPROVAL_REQUEST');
    const reqMsg2 = await waitForMsg(c2.messages, m => m.type === 'APPROVAL_REQUEST');
    assert.equal(reqMsg1.request.title, 'Run npm test');
    assert.equal(reqMsg1.request.id, reqMsg2.request.id);

    // GET /api/approvals lists the pending request and history
    const listRes = await httpRequestJson(`${base}/api/approvals?token=${token}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.pending.length, 1);
    assert.ok(Array.isArray(listRes.data.history));

    // GET /api/agents returns agent connector status
    const agentsRes = await httpRequestJson(`${base}/api/agents?token=${token}`);
    assert.equal(agentsRes.status, 200);
    assert.ok(Array.isArray(agentsRes.data.agents));

    // Client 1 approves
    c1.ws.send(JSON.stringify({
      type: 'APPROVAL_DECISION',
      id: reqMsg1.request.id,
      decision: 'approve'
    }));

    const resolved1 = await waitForMsg(c1.messages, m => m.type === 'APPROVAL_RESOLVED');
    const resolved2 = await waitForMsg(c2.messages, m => m.type === 'APPROVAL_RESOLVED');
    assert.equal(resolved1.status, 'approved');
    assert.equal(resolved2.status, 'approved');

    const hostRes = await hostPostPromise;
    assert.equal(hostRes.status, 200);
    assert.equal(hostRes.data.status, 'approved');
    assert.equal(hostRes.data.decision, 'approve');

    // Client 2 tries to resolve already-resolved ID -> ERROR
    c2.ws.send(JSON.stringify({
      type: 'APPROVAL_DECISION',
      id: reqMsg1.request.id,
      decision: 'deny'
    }));
    const errMsg = await waitForMsg(c2.messages, m => m.type === 'ERROR');
    assert.equal(errMsg.code, 'ALREADY_RESOLVED');

    c1.ws.close();
    c2.ws.close();
  } finally {
    await new Promise((resolve) => instance.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Approvals HTTP + WS: remote operator role can approve via WS, but cannot emit via POST /api/approvals', async () => {
  const { dir, configPath, authPath } = makeTempPaths();
  const fakeAdapter = platform.adapters.fake.createFakeAdapter({ initialApp: 'code' });
  const instance = createServer({
    configPath,
    authPath,
    platformAdapter: fakeAdapter,
    mockClientIp: '192.168.1.77',
    registerSignalHandlers: false
  });

  try {
    await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
    const port = instance.server.address().port;
    const token = instance.credentials.pairingToken;
    const editorKey = instance.credentials.editorKey;
    const base = `http://127.0.0.1:${port}`;

    // Remote operator without editorKey cannot emit approval (403)
    const forbidden = await httpRequestJson(`${base}/api/approvals?token=${token}`, {
      method: 'POST',
      body: { title: 'Spoofed prompt' }
    });
    assert.equal(forbidden.status, 403);

    // Remote operator connects via WS (gets role: 'operator')
    const op = await connectWs(`ws://127.0.0.1:${port}/ws?token=${token}`);
    const init = await waitForMsg(op.messages, m => m.type === 'INIT');
    assert.equal(init.role, 'operator');

    // Host emits approval with X-Editor-Key
    const hostPromise = httpRequestJson(`${base}/api/approvals?token=${token}`, {
      method: 'POST',
      headers: { 'X-Editor-Key': editorKey },
      body: { agent: 'Claude', title: 'Delete temp file', risk: 'high', timeoutMs: 10000 }
    });

    const reqMsg = await waitForMsg(op.messages, m => m.type === 'APPROVAL_REQUEST');
    op.ws.send(JSON.stringify({
      type: 'APPROVAL_DECISION',
      id: reqMsg.request.id,
      decision: 'deny'
    }));

    const hostRes = await hostPromise;
    assert.equal(hostRes.status, 200);
    assert.equal(hostRes.data.status, 'denied');
    assert.match(hostRes.data.decidedBy, /^operator:/);

    op.ws.close();
  } finally {
    await new Promise((resolve) => instance.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
