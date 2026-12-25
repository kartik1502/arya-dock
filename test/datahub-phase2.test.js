'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const WebSocket = require('ws');

const { createServer } = require('../server');
const { createDataHub } = require('../lib/datahub');
const hostCollectors = require('../lib/collectors/host');
const { listWidgets } = require('../lib/widgets/catalog');
const { getTemplates } = require('../lib/widgets/templates');
const { validateCanvasPage } = require('../lib/widgets/validate');
const { adapters, createDegradedAdapter } = require('../platform');

function createMessageQueue(ws) {
  const queue = [];
  let waiter = null;
  ws.on('message', (raw) => {
    const data = JSON.parse(raw);
    if (waiter) {
      const w = waiter;
      waiter = null;
      w(data);
    } else {
      queue.push(data);
    }
  });
  return function nextMessage(predicate) {
    if (predicate) {
      const idx = queue.findIndex(predicate);
      if (idx !== -1) return Promise.resolve(queue.splice(idx, 1)[0]);
      return new Promise((resolve) => {
        const check = (msg) => {
          if (predicate(msg)) {
            resolve(msg);
          } else {
            queue.push(msg);
            waiter = check;
          }
        };
        waiter = check;
      });
    }
    if (queue.length > 0) return Promise.resolve(queue.shift());
    return new Promise((resolve) => {
      waiter = resolve;
    });
  };
}

test('Phase 2 Host Collectors: pure parsers and killProcessSafe guards', () => {
  const dfOut = [
    'Filesystem     1024-blocks      Used Available Capacity Mounted on',
    '/dev/nvme0n1p2   487652864 120000000 342652864      26% /',
    'tmpfs              8192000         0   8192000       0% /run',
    '/dev/sda1        976762584 500000000 476762584      52% /data'
  ].join('\n');
  const disks = hostCollectors.parseDfPosix(dfOut);
  assert.equal(disks.length, 2);
  assert.equal(disks[0].mount, '/');
  assert.equal(disks[1].mount, '/data');
  assert.ok(disks[0].usedPct > 20 && disks[0].usedPct < 30);

  const netRaw = [
    'Inter-|   Receive                                                |  Transmit',
    ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets',
    '    lo: 100000  1000    0    0    0     0          0         0  100000  1000',
    '  eth0: 204800  1200    0    0    0     0          0         0  102400   800'
  ].join('\n');
  const net = hostCollectors.parseLinuxNetDev(netRaw);
  assert.deepEqual(net, { rxBytes: 204800, txBytes: 102400 });

  const psOut = [
    '  PID %CPU %MEM COMMAND',
    ' 1234 14.2  3.1 node',
    ' 5678  2.0  1.5 bash'
  ].join('\n');
  const procs = hostCollectors.parsePsOutput(psOut, 10);
  assert.equal(procs.length, 2);
  assert.deepEqual(procs[0], { pid: 1234, cpuPct: 14.2, memPct: 3.1, name: 'node' });

  assert.equal(hostCollectors.killProcessSafe(1).ok, false);
  assert.equal(hostCollectors.killProcessSafe(-5).ok, false);
  assert.equal(hostCollectors.killProcessSafe(process.pid).ok, false);
});

test('Phase 2 DataHub: multi-channel lazy subscriptions, history, and capability gating', async () => {
  const fake = adapters.fake.createFakeAdapter();
  const sentFrames = [];
  const client = {
    readyState: 1,
    send: (raw) => sentFrames.push(JSON.parse(raw))
  };

  const hub = createDataHub({
    intervalMs: 60000,
    procsIntervalMs: 60000,
    mediaIntervalMs: 60000,
    platformAdapter: fake
  });

  try {
    hub.setClientView(client, ['metrics', 'procs', 'media']);
    await new Promise(r => setTimeout(r, 40));

    assert.equal(hub.getStatus().running, true);
    assert.equal(hub.getStatus().channels.metrics.subscribers, 1);
    assert.equal(hub.getStatus().channels.procs.subscribers, 1);
    assert.equal(hub.getStatus().channels.media.subscribers, 1);

    const metricsFrame = sentFrames.find(f => f.channel === 'metrics');
    const procsFrame = sentFrames.find(f => f.channel === 'procs');
    const mediaFrame = sentFrames.find(f => f.channel === 'media');
    assert.ok(metricsFrame && Array.isArray(metricsFrame.data.history));
    assert.ok(procsFrame && procsFrame.data.available === true && procsFrame.data.list.length === 3);
    assert.ok(mediaFrame && mediaFrame.data.available === true && mediaFrame.data.title === 'Midnight Telemetry');

    // Unsubscribing stops all channel timers
    hub.setClientView(client, []);
    assert.equal(hub.getStatus().running, false);

    // Degraded adapter reports unavailable cleanly
    const degraded = createDegradedAdapter('plan9', 'unsupported');
    const hub2 = createDataHub({ intervalMs: 60000, platformAdapter: degraded });
    const frames2 = [];
    const client2 = { readyState: 1, send: (raw) => frames2.push(JSON.parse(raw)) };
    hub2.setClientView(client2, ['procs', 'media']);
    await new Promise(r => setTimeout(r, 40));
    const p2 = frames2.find(f => f.channel === 'procs');
    const m2 = frames2.find(f => f.channel === 'media');
    assert.equal(p2.data.available, false);
    assert.equal(m2.data.available, false);
    hub2.close();
  } finally {
    hub.close();
  }
});

test('Phase 2 Catalog & Templates: all widgets and templates validate strictly', () => {
  const widgets = listWidgets();
  const types = new Set(widgets.map(w => w.type));
  for (const expected of ['gauge', 'chart', 'meters', 'topprocs', 'processes', 'media']) {
    assert.ok(types.has(expected), `Expected widget '${expected}' in catalog`);
  }

  const templates = getTemplates();
  const tplIds = new Set(templates.map(t => t.id));
  for (const expected of ['system', 'procs', 'music']) {
    assert.ok(tplIds.has(expected), `Expected template '${expected}'`);
  }
  for (const tpl of templates) {
    const res = validateCanvasPage({ id: `tpl-${tpl.id}`, ...tpl.page }, { repair: false });
    assert.equal(res.valid, true, `Template ${tpl.id} failed validation: ${(res.errors || []).join(', ')}`);
  }
});

test('Phase 2 WS WIDGET_ACTION: processes killProcess (editor-only) and mediaControl', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-p2-ws-'));
  const configPath = path.join(tmpDir, 'profiles.json');
  const authPath = path.join(tmpDir, 'auth.json');
  const fake = adapters.fake.createFakeAdapter();

  const app = createServer({
    configPath,
    authPath,
    platformAdapter: fake,
    mockClientIp: '192.168.1.210',
    debounceMs: 0
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const port = app.server.address().port;
  const token = app.credentials.pairingToken;
  const editorKey = app.credentials.editorKey;

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`, {
    headers: { Origin: `http://127.0.0.1:${port}` }
  });
  const nextMsg = createMessageQueue(ws);
  await new Promise(resolve => ws.on('open', resolve));

  try {
    const init = await nextMsg(m => m.type === 'INIT');
    assert.equal(init.role, 'operator');

    // Elevate briefly to create a canvas page with processes & media widgets
    ws.send(JSON.stringify({ type: 'AUTH_EDIT', editKey: editorKey }));
    await nextMsg(m => m.type === 'ROLE_UPDATE');

    ws.send(JSON.stringify({
      type: 'ADD_CANVAS_PAGE',
      workspaceId: 'developer',
      name: 'Ops'
    }));
    const state1 = await nextMsg(m => m.type === 'STATE_UPDATE');
    const opsPage = state1.pages.find(p => p.name === 'Ops');
    assert.ok(opsPage);

    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: opsPage.id,
      widget: { id: 'w-procs', type: 'processes', x: 0, y: 0, w: 12, h: 4, options: { allowKill: true } }
    }));
    await nextMsg(m => m.type === 'STATE_UPDATE');

    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: opsPage.id,
      widget: { id: 'w-media', type: 'media', x: 0, y: 4, w: 6, h: 2 }
    }));
    await nextMsg(m => m.type === 'STATE_UPDATE');

    // Editor killProcess succeeds
    ws.send(JSON.stringify({
      type: 'WIDGET_ACTION',
      pageId: opsPage.id,
      widgetId: 'w-procs',
      action: 'killProcess',
      payload: { pid: 4001 }
    }));
    const killAck = await nextMsg(m => m.type === 'WIDGET_ACTION_ACK');
    assert.equal(killAck.action, 'killProcess');
    assert.equal(killAck.pid, 4001);
    assert.ok(fake.calls.killProcess.includes(4001));

    // mediaControl succeeds
    ws.send(JSON.stringify({
      type: 'WIDGET_ACTION',
      pageId: opsPage.id,
      widgetId: 'w-media',
      action: 'mediaControl',
      payload: { command: 'play-pause' }
    }));
    const mediaAck = await nextMsg(m => m.type === 'WIDGET_ACTION_ACK');
    assert.equal(mediaAck.action, 'mediaControl');
    assert.equal(mediaAck.command, 'play-pause');
    assert.ok(fake.calls.mediaControl.includes('play-pause'));

    // Operator client cannot killProcess
    const opWs = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`, {
      headers: { Origin: `http://127.0.0.1:${port}` }
    });
    const nextOpMsg = createMessageQueue(opWs);
    await new Promise(resolve => opWs.on('open', resolve));
    await nextOpMsg(m => m.type === 'INIT');
    opWs.send(JSON.stringify({
      type: 'WIDGET_ACTION',
      pageId: opsPage.id,
      widgetId: 'w-procs',
      action: 'killProcess',
      payload: { pid: 4002 }
    }));
    const opErr = await nextOpMsg(m => m.type === 'ERROR');
    assert.equal(opErr.code, 'UNAUTHORIZED');
    opWs.close();

    ws.close();
  } finally {
    await new Promise(resolve => app.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
