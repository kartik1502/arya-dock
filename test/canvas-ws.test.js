'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const WebSocket = require('ws');
const { createServer } = require('../server');
const { rectsOverlap } = require('../lib/widgets/validate');
const { GLOBAL_APPEARANCE_DEFAULTS, BACKGROUND_DEFAULTS } = require('../lib/widgets/appearance');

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
  return function nextMessage() {
    if (queue.length > 0) {
      return Promise.resolve(queue.shift());
    }
    return new Promise(resolve => {
      waiter = resolve;
    });
  };
}

async function connectWs(port, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`, {
    headers: { Origin: `http://127.0.0.1:${port}` }
  });
  const nextMsg = createMessageQueue(ws);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return { ws, nextMsg };
}

function makeRequest(options, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (_) {}
        resolve({ statusCode: res.statusCode, headers: res.headers, data, json });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('Canvas WS: page creation, widget CRUD, appearance, templates, reorder and deletion', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-canvas-ws-'));
  const configPath = path.join(tmpDir, 'profiles.json');
  const authPath = path.join(tmpDir, 'auth.json');
  const app = createServer({ configPath, authPath, metricsIntervalMs: 60, silent: true });
  const server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const token = app.credentials.pairingToken;

  const { ws, nextMsg } = await connectWs(port, token);
  try {
    // 1. INIT stays backwards compatible and exposes additive v3 fields
    const init = await nextMsg();
    assert.equal(init.type, 'INIT');
    assert.equal(init.role, 'editor');
    assert.equal(init.canEdit, true);
    assert.equal(init.pageKind, 'keypad');
    assert.equal(init.pageId, 'page-1');
    assert.deepEqual(init.widgets, []);
    assert.equal(init.pages.length, 2);
    assert.ok(init.pages.every(p => p.kind === 'keypad' && p.enabled === true && p.home === false));
    assert.equal(init.keypadButtons.length, 7);
    assert.equal(init.allButtons.length, 12);
    assert.equal(init.appearance.theme, 'cockpit');
    assert.equal(init.appearance.style, 'default');
    assert.equal(init.pageAppearance, null);
    assert.equal(init.background, null);

    // 2. ADD_CANVAS_PAGE appends a blank canvas page and honours home:true
    ws.send(JSON.stringify({ type: 'ADD_CANVAS_PAGE', name: 'Ops Canvas', home: true }));
    let state = await nextMsg();
    assert.equal(state.type, 'STATE_UPDATE');
    assert.equal(state.pages.length, 3);
    const ops = state.pages[2];
    assert.equal(ops.id, 'ops-canvas');
    assert.equal(ops.name, 'Ops Canvas');
    assert.equal(ops.kind, 'canvas');
    assert.equal(ops.home, true);
    assert.equal(ops.enabled, true);
    assert.equal(ops.pageNumber, 3);
    // Current client remains on the keypad page
    assert.equal(state.pageKind, 'keypad');
    assert.equal(state.pageId, 'page-1');
    assert.equal(state.keypadButtons.length, 7);
    // Second canvas page with home:true steals the flag
    ws.send(JSON.stringify({ type: 'ADD_CANVAS_PAGE', name: 'Second Canvas', id: 'second-canvas', home: true }));
    state = await nextMsg();
    assert.equal(state.pages.length, 4);
    assert.equal(state.pages.find(p => p.id === 'ops-canvas').home, false);
    assert.equal(state.pages.find(p => p.id === 'second-canvas').home, true);

    // Duplicate page id / invalid id rejected
    ws.send(JSON.stringify({ type: 'ADD_CANVAS_PAGE', name: 'Dup', id: 'second-canvas' }));
    let err = await nextMsg();
    assert.equal(err.type, 'ERROR');
    assert.equal(err.code, 'DUPLICATE_PAGE_ID');
    ws.send(JSON.stringify({ type: 'ADD_CANVAS_PAGE', name: 'Bad', id: 'Bad ID' }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_PAGE_ID');
    ws.send(JSON.stringify({ type: 'ADD_CANVAS_PAGE', name: 'Missing template', templateId: 'nope' }));
    err = await nextMsg();
    assert.equal(err.code, 'TEMPLATE_NOT_FOUND');

    // 3. Navigate to the canvas page; SET_PAGE_INDEX returns canvas payload fields
    ws.send(JSON.stringify({ type: 'SET_PAGE_INDEX', pageIndex: 2 }));
    state = await nextMsg();
    assert.equal(state.type, 'STATE_UPDATE');
    assert.equal(state.pageKind, 'canvas');
    assert.equal(state.pageId, 'ops-canvas');
    assert.equal(state.pageName, 'Ops Canvas');
    assert.equal(state.buttons.length, 0);
    assert.deepEqual(state.widgets, []);
    assert.deepEqual(state.background, BACKGROUND_DEFAULTS);
    assert.equal(state.pageAppearance, null);
    // keypadButtons still exposes the first keypad page for shortcut widgets
    assert.equal(state.keypadButtons.length, 7);
    assert.equal(state.allButtons.length, 12);

    // 4. Keypad mutations are rejected on canvas pages
    ws.send(JSON.stringify({ type: 'ADD_BUTTON', button: { label: 'Nope' } }));
    err = await nextMsg();
    assert.equal(err.type, 'ERROR');
    assert.equal(err.code, 'NOT_KEYPAD_PAGE');
    ws.send(JSON.stringify({ type: 'UPDATE_BUTTON', buttonId: 0, button: { id: 0, label: 'Nope' } }));
    err = await nextMsg();
    assert.equal(err.code, 'NOT_KEYPAD_PAGE');
    ws.send(JSON.stringify({ type: 'DELETE_BUTTON', buttonId: 0 }));
    err = await nextMsg();
    assert.equal(err.code, 'NOT_KEYPAD_PAGE');

    // 5. ADD_WIDGET validation, generated IDs and defaults
    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: 'ops-canvas',
      widget: { type: 'clock', x: 0, y: 0, w: 6, h: 2, options: { showSeconds: true } }
    }));
    state = await nextMsg();
    assert.equal(state.type, 'STATE_UPDATE');
    assert.equal(state.widgets.length, 1);
    const clock = state.widgets[0];
    assert.equal(clock.id, 'w-clock-1');
    assert.equal(clock.type, 'clock');
    assert.equal(clock.options.showSeconds, true);
    assert.equal(clock.options.showDate, true, 'defaults are filled');
    assert.equal(clock.options.use24Hour, true);
    assert.equal(clock.appearance, null);
    assert.equal(clock.landscapeHidden, false);
    assert.equal(clock.upright, undefined);

    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: 'ops-canvas',
      widget: { type: 'label', x: 3, y: 0, w: 4, h: 1 }
    }));
    err = await nextMsg();
    assert.equal(err.type, 'ERROR');
    assert.equal(err.code, 'WIDGET_OVERLAP');

    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: 'ops-canvas',
      widget: { type: 'label', x: 6, y: 0, w: 4, h: 1 }
    }));
    state = await nextMsg();
    assert.equal(state.widgets.length, 2);
    const label = state.widgets.find(w => w.type === 'label');
    assert.equal(label.id, 'w-label-1');
    assert.equal(label.options.text, 'Section title');

    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: 'ops-canvas',
      widget: { type: 'hologram', x: 0, y: 4, w: 2, h: 2 }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_WIDGET');
    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: 'ops-canvas',
      widget: { type: 'label', id: 'w-clock-1', x: 0, y: 4, w: 2, h: 1 }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'DUPLICATE_WIDGET_ID');
    ws.send(JSON.stringify({ type: 'ADD_WIDGET', pageId: 'page-1', widget: { type: 'label', x: 0, y: 0, w: 2, h: 1 } }));
    err = await nextMsg();
    assert.equal(err.code, 'NOT_CANVAS_PAGE');
    ws.send(JSON.stringify({ type: 'ADD_WIDGET', pageId: 'missing-page', widget: { type: 'label', x: 0, y: 0, w: 2, h: 1 } }));
    err = await nextMsg();
    assert.equal(err.code, 'PAGE_NOT_FOUND');

    // 6. UPDATE_WIDGET: option merge, immutable type/id, geometry, upright overlap
    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET',
      pageId: 'ops-canvas',
      widgetId: 'w-clock-1',
      patch: { options: { use24Hour: false } }
    }));
    state = await nextMsg();
    let updatedClock = state.widgets.find(w => w.id === 'w-clock-1');
    assert.equal(updatedClock.options.use24Hour, false);
    assert.equal(updatedClock.options.showSeconds, true, 'shallow option merge preserves other options');
    assert.equal(updatedClock.x, 0);

    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET', pageId: 'ops-canvas', widgetId: 'w-clock-1', patch: { type: 'label' }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_WIDGET');
    assert.match(err.message, /immutable/i);
    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET', pageId: 'ops-canvas', widgetId: 'w-clock-1', patch: { id: 'other' }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_WIDGET');
    assert.match(err.message, /immutable/i);
    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET', pageId: 'ops-canvas', widgetId: 'w-clock-1', patch: { options: { bogus: 1 } }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_WIDGET');
    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET', pageId: 'ops-canvas', widgetId: 'w-clock-1', patch: null
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_PATCH');

    // Move clock below label
    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET', pageId: 'ops-canvas', widgetId: 'w-clock-1', patch: { y: 2 }
    }));
    state = await nextMsg();
    updatedClock = state.widgets.find(w => w.id === 'w-clock-1');
    assert.equal(updatedClock.x, 0);
    assert.equal(updatedClock.y, 2);

    // Overlap with label rejected
    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET', pageId: 'ops-canvas', widgetId: 'w-clock-1', patch: { x: 6, y: 0 }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'WIDGET_OVERLAP');

    // Upright placement: valid, then overlap rejected
    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET',
      pageId: 'ops-canvas',
      widgetId: 'w-clock-1',
      patch: { upright: { x: 0, y: 0, w: 3, h: 2 } }
    }));
    state = await nextMsg();
    updatedClock = state.widgets.find(w => w.id === 'w-clock-1');
    assert.deepEqual(updatedClock.upright, { x: 0, y: 0, w: 3, h: 2 });

    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET',
      pageId: 'ops-canvas',
      widgetId: 'w-label-1',
      patch: { upright: { x: 2, y: 1, w: 3, h: 1 } }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'WIDGET_OVERLAP');
    assert.match(err.message, /upright/i);

    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET',
      pageId: 'ops-canvas',
      widgetId: 'w-label-1',
      patch: { upright: { x: 3, y: 0, w: 3, h: 1 } }
    }));
    state = await nextMsg();
    assert.deepEqual(state.widgets.find(w => w.id === 'w-label-1').upright, { x: 3, y: 0, w: 3, h: 1 });

    ws.send(JSON.stringify({
      type: 'UPDATE_WIDGET', pageId: 'ops-canvas', widgetId: 'missing-widget', patch: { x: 0 }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'WIDGET_NOT_FOUND');

    // 7. DUPLICATE_WIDGET relocates into free space and clones options
    ws.send(JSON.stringify({ type: 'DUPLICATE_WIDGET', pageId: 'ops-canvas', widgetId: 'w-clock-1' }));
    state = await nextMsg();
    assert.equal(state.widgets.length, 3);
    const clone = state.widgets.find(w => w.id !== 'w-clock-1' && w.id !== 'w-label-1');
    assert.ok(clone);
    assert.equal(clone.type, 'clock');
    assert.equal(clone.options.use24Hour, false);
    assert.equal(clone.options.showSeconds, true);
    for (const other of state.widgets) {
      if (other.id === clone.id) continue;
      assert.equal(rectsOverlap(clone, other), false, 'duplicate must not overlap landscape rects');
      if (clone.upright && other.upright) {
        assert.equal(rectsOverlap(clone.upright, other.upright), false, 'duplicate upright must not overlap');
      }
    }
    // 8. DELETE_WIDGET
    ws.send(JSON.stringify({ type: 'DELETE_WIDGET', pageId: 'ops-canvas', widgetId: clone.id }));
    state = await nextMsg();
    assert.equal(state.widgets.length, 2);
    ws.send(JSON.stringify({ type: 'DELETE_WIDGET', pageId: 'ops-canvas', widgetId: clone.id }));
    err = await nextMsg();
    assert.equal(err.code, 'WIDGET_NOT_FOUND');

    // 9. SET_APPEARANCE at global, page and widget scopes
    ws.send(JSON.stringify({
      type: 'SET_APPEARANCE',
      scope: 'global',
      appearance: { theme: 'original', accent: '#FF00AA', style: 'glass' }
    }));
    state = await nextMsg();
    assert.equal(state.appearance.theme, 'original');
    assert.equal(state.appearance.accent, '#ff00aa');
    assert.equal(state.appearance.style, 'glass');
    assert.equal(state.appearance.fontScale, 100);
    assert.equal(state.appearance.border, true);
    assert.equal(state.appearance.radius, GLOBAL_APPEARANCE_DEFAULTS.radius);

    ws.send(JSON.stringify({
      type: 'SET_APPEARANCE',
      scope: 'page',
      pageId: 'ops-canvas',
      appearance: { accent: '#112233', radius: 10 }
    }));
    state = await nextMsg();
    assert.deepEqual(state.pageAppearance, { accent: '#112233', radius: 10 });

    ws.send(JSON.stringify({
      type: 'SET_APPEARANCE', scope: 'page', pageId: 'ops-canvas', appearance: { accent: 'red' }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_APPEARANCE');
    ws.send(JSON.stringify({ type: 'SET_APPEARANCE', scope: 'galaxy', appearance: {} }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_SCOPE');
    ws.send(JSON.stringify({
      type: 'SET_APPEARANCE', scope: 'page', pageId: 'ops-canvas', appearance: { theme: 'original' }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_APPEARANCE');

    ws.send(JSON.stringify({
      type: 'SET_APPEARANCE',
      scope: 'widget',
      pageId: 'ops-canvas',
      widgetId: 'w-clock-1',
      appearance: { style: 'cards', border: false }
    }));
    state = await nextMsg();
    assert.deepEqual(state.widgets.find(w => w.id === 'w-clock-1').appearance, { style: 'cards', border: false });
    ws.send(JSON.stringify({
      type: 'SET_APPEARANCE', scope: 'widget', pageId: 'ops-canvas', widgetId: 'missing', appearance: { style: 'cards' }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'WIDGET_NOT_FOUND');
    ws.send(JSON.stringify({
      type: 'SET_APPEARANCE', scope: 'widget', pageId: 'ops-canvas', widgetId: 'w-clock-1', appearance: { gap: 4 }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_APPEARANCE');

    // 10. UPDATE_CANVAS_PAGE: fields, background merge, strict validation, home exclusivity
    ws.send(JSON.stringify({
      type: 'UPDATE_CANVAS_PAGE',
      pageId: 'ops-canvas',
      patch: {
        name: 'Mission Control',
        enabled: false,
        background: { source: 'gradient', from: '#112233' }
      }
    }));
    state = await nextMsg();
    assert.equal(state.pageName, 'Mission Control');
    assert.equal(state.pages.find(p => p.id === 'ops-canvas').enabled, false);
    assert.equal(state.background.source, 'gradient');
    assert.equal(state.background.from, '#112233');
    assert.equal(state.background.to, BACKGROUND_DEFAULTS.to, 'background patch merges with existing descriptor');
    assert.equal(state.background.dim, BACKGROUND_DEFAULTS.dim);

    ws.send(JSON.stringify({
      type: 'UPDATE_CANVAS_PAGE',
      pageId: 'ops-canvas',
      patch: {
        widgets: [
          { id: 'w-clock-1', type: 'clock', x: 0, y: 0, w: 6, h: 2 },
          { id: 'w-label-1', type: 'label', x: 2, y: 0, w: 4, h: 1 }
        ]
      }
    }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_CANVAS_PAGE');
    assert.match(err.message, /overlap/i);
    ws.send(JSON.stringify({ type: 'UPDATE_CANVAS_PAGE', pageId: 'ops-canvas', patch: [] }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_PATCH');
    ws.send(JSON.stringify({ type: 'UPDATE_CANVAS_PAGE', pageId: 'page-1', patch: { name: 'Nope' } }));
    err = await nextMsg();
    assert.equal(err.code, 'NOT_CANVAS_PAGE');

    ws.send(JSON.stringify({ type: 'UPDATE_CANVAS_PAGE', pageId: 'ops-canvas', patch: { home: true } }));
    state = await nextMsg();
    assert.equal(state.pages.find(p => p.id === 'ops-canvas').home, true);
    assert.equal(state.pages.find(p => p.id === 'second-canvas').home, false, 'home is exclusive across canvas pages');
    assert.equal(state.pages.find(p => p.id === 'page-1').home, false);

    // 11. APPLY_TEMPLATE modes: new, replace, append and errors
    ws.send(JSON.stringify({ type: 'APPLY_TEMPLATE', templateId: 'dashboard', mode: 'new' }));
    state = await nextMsg();
    assert.equal(state.pages.length, 5);
    const dashSummary = state.pages[4];
    assert.equal(dashSummary.kind, 'canvas');
    assert.equal(dashSummary.name, 'Dashboard');
    assert.equal(dashSummary.home, false);
    assert.equal(dashSummary.pageNumber, 5);
    assert.ok(app.getConfig().workspaces[0].pages[4].widgets.length === 8);

    ws.send(JSON.stringify({ type: 'APPLY_TEMPLATE', templateId: 'clock', mode: 'replace', pageId: 'ops-canvas' }));
    state = await nextMsg();
    assert.equal(state.widgets.length, 3);
    assert.deepEqual(state.widgets.map(w => w.type).sort(), ['clock', 'countdown', 'label']);
    assert.equal(state.pageName, 'Mission Control', 'replace preserves page name');
    assert.equal(state.background.from, '#101a33');
    assert.equal(state.background.to, '#04060b');
    assert.equal(state.background.dim, 40);
    assert.equal(state.pageAppearance, null, 'template replace applies the template page appearance');

    ws.send(JSON.stringify({ type: 'APPLY_TEMPLATE', templateId: 'focus', mode: 'append', pageId: 'ops-canvas' }));
    state = await nextMsg();
    assert.equal(state.widgets.length, 6);
    const ids = state.widgets.map(w => w.id);
    assert.equal(new Set(ids).size, ids.length, 'append assigns unique ids');
    assert.ok(ids.includes('w-countdown-2'), 'colliding template widget ids are regenerated');
    for (let i = 0; i < state.widgets.length; i++) {
      for (let j = i + 1; j < state.widgets.length; j++) {
        assert.equal(rectsOverlap(state.widgets[i], state.widgets[j]), false, 'appended widgets must not overlap');
      }
    }

    ws.send(JSON.stringify({ type: 'APPLY_TEMPLATE', templateId: 'focus', mode: 'replace', pageId: 'page-1' }));
    err = await nextMsg();
    assert.equal(err.code, 'NOT_CANVAS_PAGE');
    ws.send(JSON.stringify({ type: 'APPLY_TEMPLATE', templateId: 'missing', mode: 'new' }));
    err = await nextMsg();
    assert.equal(err.code, 'TEMPLATE_NOT_FOUND');

    // 12. REORDER_PAGE reconciles the active client's page index and renumbers pages
    // Current order: [page-1, page-2, ops-canvas, second-canvas, dashboard]; active index 2.
    ws.send(JSON.stringify({ type: 'REORDER_PAGE', pageId: 'ops-canvas', toIndex: 0 }));
    state = await nextMsg();
    assert.deepEqual(state.pages.map(p => p.id), ['ops-canvas', 'page-1', 'page-2', 'second-canvas', 'dashboard']);
    assert.deepEqual(state.pages.map(p => p.pageNumber), [1, 2, 3, 4, 5]);
    assert.equal(state.navigation.pageIndex, 0);
    assert.equal(state.pageId, 'ops-canvas');
    assert.equal(state.widgets.length, 6);

    ws.send(JSON.stringify({ type: 'REORDER_PAGE', pageId: 'ops-canvas', toIndex: 99 }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_INDEX');
    ws.send(JSON.stringify({ type: 'REORDER_PAGE', pageId: 'nope', toIndex: 0 }));
    err = await nextMsg();
    assert.equal(err.code, 'PAGE_NOT_FOUND');
    // Reorder a page located after the active page -> active index stays put
    ws.send(JSON.stringify({ type: 'REORDER_PAGE', pageId: 'page-1', toIndex: 2 }));
    state = await nextMsg();
    assert.deepEqual(state.pages.map(p => p.id), ['ops-canvas', 'page-2', 'page-1', 'second-canvas', 'dashboard']);
    assert.equal(state.navigation.pageIndex, 0);
    assert.equal(state.pageId, 'ops-canvas');

    // 13. DELETE_CANVAS_PAGE: removes page, reconciles page index, rejects keypad/unknown
    ws.send(JSON.stringify({ type: 'DELETE_CANVAS_PAGE', pageId: 'dashboard' }));
    state = await nextMsg();
    assert.equal(state.pages.length, 4);
    assert.equal(state.pages.some(p => p.id === 'dashboard'), false);
    assert.equal(state.pageId, 'ops-canvas');
    assert.equal(state.navigation.pageIndex, 0);

    // Delete a non-active page -> active page remains ops-canvas
    ws.send(JSON.stringify({ type: 'DELETE_CANVAS_PAGE', pageId: 'second-canvas' }));
    state = await nextMsg();
    assert.equal(state.pages.length, 3);
    assert.equal(state.pageId, 'ops-canvas');
    assert.equal(state.navigation.pageIndex, 0);

    ws.send(JSON.stringify({ type: 'DELETE_CANVAS_PAGE', pageId: 'page-1' }));
    err = await nextMsg();
    assert.equal(err.code, 'NOT_CANVAS_PAGE');
    ws.send(JSON.stringify({ type: 'DELETE_CANVAS_PAGE', pageId: 'does-not-exist' }));
    err = await nextMsg();
    assert.equal(err.code, 'PAGE_NOT_FOUND');

    // Persisted in-memory config matches the canvas state
    const persisted = app.getConfig().workspaces[0].pages.find(p => p.id === 'ops-canvas');
    assert.equal(persisted.kind, 'canvas');
    assert.equal(persisted.name, 'Mission Control');
    assert.equal(persisted.widgets.length, 6);
    assert.equal(persisted.appearance, null, 'clock template replace cleared the page appearance');
    assert.equal(persisted.background.from, '#101a33');
  } finally {
    ws.close();
    await new Promise(resolve => app.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Canvas WS: operator rejection, AUTH_EDIT, widget actions, folder navigation and SET_VIEW metrics', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-canvas-op-'));
  const configPath = path.join(tmpDir, 'profiles.json');
  const authPath = path.join(tmpDir, 'auth.json');
  const app = createServer({
    configPath,
    authPath,
    metricsIntervalMs: 60,
    mockClientIp: '192.168.1.150',
    silent: true
  });
  const server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const token = app.credentials.pairingToken;
  const editorKey = app.credentials.editorKey;

  const { ws, nextMsg } = await connectWs(port, token);
  try {
    const init = await nextMsg();
    assert.equal(init.type, 'INIT');
    assert.equal(init.role, 'operator');
    assert.equal(init.canEdit, false);

    // Canvas mutations require editor role
    ws.send(JSON.stringify({ type: 'ADD_CANVAS_PAGE', name: 'Remote Canvas' }));
    let err = await nextMsg();
    assert.equal(err.type, 'ERROR');
    assert.equal(err.code, 'EDITOR_REQUIRED');
    assert.equal(err.action, 'ADD_CANVAS_PAGE');
    ws.send(JSON.stringify({ type: 'SET_APPEARANCE', scope: 'global', appearance: { theme: 'original' } }));
    err = await nextMsg();
    assert.equal(err.code, 'EDITOR_REQUIRED');
    ws.send(JSON.stringify({ type: 'ADD_WIDGET', pageId: 'page-1', widget: { type: 'label', x: 0, y: 0, w: 2, h: 1 } }));
    err = await nextMsg();
    assert.equal(err.code, 'EDITOR_REQUIRED');

    // Wrong editor key rejected, correct key elevates
    ws.send(JSON.stringify({ type: 'AUTH_EDIT', editKey: 'wrong-key' }));
    err = await nextMsg();
    assert.equal(err.type, 'ERROR');
    assert.equal(err.message, 'Invalid editor key');
    ws.send(JSON.stringify({ type: 'AUTH_EDIT', editKey: editorKey }));
    let msg = await nextMsg();
    assert.equal(msg.type, 'ROLE_UPDATE');
    assert.equal(msg.role, 'editor');
    assert.equal(msg.canEdit, true);

    // Operator can still navigate pages
    ws.send(JSON.stringify({ type: 'SET_PAGE_INDEX', pageIndex: 0 }));
    msg = await nextMsg();
    assert.equal(msg.type, 'STATE_UPDATE');
    assert.equal(msg.pageKind, 'keypad');

    // Add a folder button to the keypad page, then a canvas page and button widget
    ws.send(JSON.stringify({
      type: 'ADD_BUTTON',
      button: {
        label: 'Tools Folder',
        sublabel: 'FOLDER',
        icon: '📁',
        color: '#1c69d4',
        actionType: 'folder',
        folderId: 'f-tools',
        command: '',
        url: ''
      }
    }));
    msg = await nextMsg();
    assert.equal(msg.type, 'STATE_UPDATE');
    assert.equal(msg.keypadButtons.length, 8);
    let folderButton = msg.keypadButtons[msg.keypadButtons.length - 1];
    assert.equal(folderButton.actionType, 'folder');
    assert.equal(folderButton.folderId, 'f-tools');

    // Updating a button to a folder auto-provisions the folder entry
    ws.send(JSON.stringify({
      type: 'UPDATE_BUTTON',
      buttonId: folderButton.id,
      button: { ...folderButton, actionType: 'folder', folderId: 'f-tools', command: '', url: '' }
    }));
    msg = await nextMsg();
    assert.equal(msg.type, 'STATE_UPDATE');
    folderButton = msg.keypadButtons.find(b => b.id === folderButton.id);
    assert.equal(folderButton.actionType, 'folder');
    assert.ok(app.getConfig().workspaces[0].folders.some(f => f.id === 'f-tools'));

    ws.send(JSON.stringify({ type: 'ADD_CANVAS_PAGE', name: 'Remote Canvas' }));
    msg = await nextMsg();
    assert.equal(msg.type, 'STATE_UPDATE');
    const canvasPage = msg.pages[msg.pages.length - 1];
    assert.equal(canvasPage.kind, 'canvas');
    assert.equal(canvasPage.id, 'remote-canvas');

    ws.send(JSON.stringify({ type: 'SET_PAGE_INDEX', pageIndex: 2 }));
    msg = await nextMsg();
    assert.equal(msg.pageKind, 'canvas');
    assert.equal(msg.pageId, 'remote-canvas');

    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: 'remote-canvas',
      widget: { type: 'button', x: 0, y: 0, w: 3, h: 2, options: { buttonId: String(folderButton.id), label: 'Open Tools' } }
    }));
    msg = await nextMsg();
    assert.equal(msg.type, 'STATE_UPDATE');
    const actionButton = msg.widgets.find(w => w.type === 'button');
    assert.ok(actionButton);
    assert.equal(actionButton.options.buttonId, String(folderButton.id));

    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: 'remote-canvas',
      widget: { type: 'button', x: 3, y: 0, w: 3, h: 2, options: { buttonId: '9999' } }
    }));
    msg = await nextMsg();
    const missingRefButton = msg.widgets.find(w => w.options && w.options.buttonId === '9999');
    assert.ok(missingRefButton);

    ws.send(JSON.stringify({
      type: 'ADD_WIDGET',
      pageId: 'remote-canvas',
      widget: { type: 'label', x: 6, y: 0, w: 4, h: 1 }
    }));
    msg = await nextMsg();
    const labelWidget = msg.widgets.find(w => w.type === 'label');
    assert.ok(labelWidget);

    // WIDGET_ACTION validation errors
    ws.send(JSON.stringify({ type: 'WIDGET_ACTION', pageId: 'remote-canvas', widgetId: actionButton.id, action: 'hover' }));
    err = await nextMsg();
    assert.equal(err.code, 'INVALID_WIDGET_ACTION');
    ws.send(JSON.stringify({ type: 'WIDGET_ACTION', pageId: 'remote-canvas', widgetId: 'nope', action: 'press' }));
    err = await nextMsg();
    assert.equal(err.code, 'WIDGET_NOT_FOUND');
    ws.send(JSON.stringify({ type: 'WIDGET_ACTION', pageId: 'remote-canvas', widgetId: labelWidget.id, action: 'press' }));
    err = await nextMsg();
    assert.equal(err.code, 'ACTION_NOT_ALLOWED');
    ws.send(JSON.stringify({ type: 'WIDGET_ACTION', pageId: 'remote-canvas', widgetId: missingRefButton.id, action: 'press' }));
    err = await nextMsg();
    assert.equal(err.code, 'BUTTON_NOT_FOUND');
    ws.send(JSON.stringify({ type: 'WIDGET_ACTION', pageId: 'page-1', widgetId: actionButton.id, action: 'press' }));
    err = await nextMsg();
    assert.equal(err.code, 'NOT_CANVAS_PAGE');

    // Pressing the button widget enters the bound folder using its stored buttonId
    ws.send(JSON.stringify({ type: 'WIDGET_ACTION', pageId: 'remote-canvas', widgetId: actionButton.id, action: 'press' }));
    const navChange = await nextMsg();
    assert.equal(navChange.type, 'NAV_CHANGE');
    assert.equal(navChange.pageKind, 'folder');
    assert.equal(navChange.currentFolderName, 'Tools Folder');
    assert.equal(navChange.pageId, null);
    assert.equal(navChange.canGoBack, true);
    assert.equal(navChange.buttons[0].id, '__back__');
    assert.deepEqual(navChange.folderStack, ['f-tools']);
    const ack = await nextMsg();
    assert.equal(ack.type, 'BUTTON_ACK');
    assert.equal(ack.buttonId, folderButton.id);
    assert.equal(ack.status, 'ok');

    // LEAVE_FOLDER returns to the canvas page
    ws.send(JSON.stringify({ type: 'LEAVE_FOLDER' }));
    const leaveChange = await nextMsg();
    assert.equal(leaveChange.type, 'NAV_CHANGE');
    assert.equal(leaveChange.pageKind, 'canvas');
    assert.equal(leaveChange.pageId, 'remote-canvas');
    assert.equal(leaveChange.canGoBack, false);
    assert.deepEqual(leaveChange.folderStack, []);

    // SET_VIEW subscribes to metrics and receives immediate WIDGET_DATA frames
    ws.send(JSON.stringify({ type: 'SET_VIEW', needs: ['metrics'] }));
    const frame = await nextMsg();
    assert.equal(frame.type, 'WIDGET_DATA');
    assert.equal(frame.channel, 'metrics');
    assert.equal(typeof frame.seq, 'number');
    assert.ok(frame.seq >= 1);
    assert.equal(typeof frame.ts, 'number');
    assert.equal(typeof frame.data.cpu, 'number');
    assert.equal(typeof frame.data.memory.usedPct, 'number');
    assert.ok(Array.isArray(frame.data.load));
    assert.equal(typeof frame.data.uptime, 'number');
    assert.equal(typeof frame.data.hostname, 'string');
    assert.equal(app.dataHub.getStatus().subscribers, 1);

    // Unsubscribe stops the stream
    ws.send(JSON.stringify({ type: 'SET_VIEW', needs: [] }));
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(app.dataHub.getStatus().subscribers, 0);
    assert.equal(app.dataHub.getStatus().running, false);
  } finally {
    ws.close();
    await new Promise(resolve => app.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Canvas WS: LAST_PAGE guard on a single-canvas workspace and graceful disconnect cleanup', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-canvas-last-'));
  const configPath = path.join(tmpDir, 'profiles.json');
  const authPath = path.join(tmpDir, 'auth.json');
  const config = {
    schemaVersion: 3,
    activeProfile: 'solo',
    activeWorkspaceId: 'solo',
    onboardingCompleted: true,
    appearance: GLOBAL_APPEARANCE_DEFAULTS,
    workspaces: [
      {
        id: 'solo',
        name: 'Solo Canvas',
        icon: '🎨',
        origin: 'user',
        match: { apps: [] },
        pages: [
          {
            id: 'solo-canvas',
            pageNumber: 1,
            name: 'Solo',
            kind: 'canvas',
            enabled: true,
            home: true,
            appearance: null,
            background: BACKGROUND_DEFAULTS,
            widgets: [
              { id: 'w-clock-1', type: 'clock', x: 0, y: 0, w: 6, h: 2, options: { showSeconds: false, showDate: true, showWeekday: false, use24Hour: true }, appearance: null, landscapeHidden: false }
            ]
          }
        ]
      }
    ],
    profiles: {
      solo: { name: 'Solo Canvas', icon: '🎨', pages: [{ buttons: [] }] }
    }
  };
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');

  const app = createServer({ configPath, authPath, metricsIntervalMs: 60, silent: true });
  const server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const token = app.credentials.pairingToken;

  const { ws, nextMsg } = await connectWs(port, token);
  try {
    const init = await nextMsg();
    assert.equal(init.type, 'INIT');
    assert.equal(init.workspaceId, 'solo');
    assert.equal(init.pageKind, 'canvas');
    assert.equal(init.pageId, 'solo-canvas');
    assert.equal(init.pages.length, 1);
    assert.equal(init.widgets.length, 1);
    assert.equal(init.keypadButtons.length, 0);

    ws.send(JSON.stringify({ type: 'DELETE_CANVAS_PAGE', pageId: 'solo-canvas' }));
    const err = await nextMsg();
    assert.equal(err.type, 'ERROR');
    assert.equal(err.code, 'LAST_PAGE');
    assert.equal(app.getConfig().workspaces[0].pages.length, 1);

    // Subscribing then disconnecting cleans up DataHub state
    ws.send(JSON.stringify({ type: 'SET_VIEW', needs: ['metrics'] }));
    const frame = await nextMsg();
    assert.equal(frame.type, 'WIDGET_DATA');
    assert.equal(app.dataHub.getStatus().subscribers, 1);

    await new Promise((resolve) => {
      ws.once('close', resolve);
      ws.close();
    });
    // Give the server close handler a tick to run
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(app.dataHub.getStatus().subscribers, 0);
    assert.equal(app.dataHub.getStatus().running, false);
  } finally {
    if (ws.readyState === WebSocket.OPEN) ws.close();
    await new Promise(resolve => app.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP: widget catalog/templates endpoints, security headers, v3 export/import and service worker assets', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arya-widget-http-'));
  const configPath = path.join(tmpDir, 'profiles.json');
  const authPath = path.join(tmpDir, 'auth.json');
  const app = createServer({ configPath, authPath, silent: true });
  const server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const token = app.credentials.pairingToken;
  const base = { hostname: '127.0.0.1', port };

  try {
    // Catalog auth & shape
    let res = await makeRequest({ ...base, path: '/api/widgets/catalog', method: 'GET' });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json.code, 'ERR_UNAUTHORIZED');
    res = await makeRequest({
      ...base, path: '/api/widgets/catalog', method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json.status, 'ok');
    assert.equal(res.json.schemaVersion, 3);
    assert.ok(Array.isArray(res.json.categories) && res.json.categories.length >= 3);
    assert.equal(res.json.widgets.length, 17);
    const stat = res.json.widgets.find(w => w.type === 'stat');
    assert.deepEqual(stat.needs, ['metrics']);
    assert.ok(Array.isArray(stat.options) && stat.options.length > 0);

    // Query token & custom header also authenticate
    res = await makeRequest({ ...base, path: `/api/widgets/catalog?token=${encodeURIComponent(token)}`, method: 'GET' });
    assert.equal(res.statusCode, 200);
    res = await makeRequest({
      ...base, path: '/api/widgets/catalog', method: 'GET',
      headers: { 'X-Pairing-Token': token }
    });
    assert.equal(res.statusCode, 200);
    // HEAD empty, POST 405
    res = await makeRequest({ ...base, path: `/api/widgets/catalog?token=${encodeURIComponent(token)}`, method: 'HEAD' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.data, '');
    res = await makeRequest({ ...base, path: `/api/widgets/catalog?token=${encodeURIComponent(token)}`, method: 'POST' });
    assert.equal(res.statusCode, 405);
    // Unauthenticated POST is still 405
    res = await makeRequest({ ...base, path: '/api/widgets/catalog', method: 'POST' });
    assert.equal(res.statusCode, 405);

    // Templates auth & shape
    res = await makeRequest({ ...base, path: '/api/widgets/templates', method: 'GET' });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json.code, 'ERR_UNAUTHORIZED');
    res = await makeRequest({
      ...base, path: '/api/widgets/templates', method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json.status, 'ok');
    assert.equal(res.json.schemaVersion, 3);
    assert.deepEqual(res.json.templates.map(t => t.id).sort(), ['clock', 'daily', 'dashboard', 'deck', 'focus', 'home', 'music', 'procs', 'system']);
    for (const tpl of res.json.templates) {
      assert.equal(tpl.page.kind, 'canvas');
      assert.ok(Array.isArray(tpl.page.widgets) && tpl.page.widgets.length > 0);
    }
    res = await makeRequest({
      ...base, path: '/api/widgets/templates', method: 'HEAD',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.data, '');
    res = await makeRequest({
      ...base, path: '/api/widgets/templates', method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.statusCode, 405);

    res = await makeRequest({ ...base, path: '/widgets/clock.js', method: 'GET' });
    assert.equal(res.statusCode, 200);
    res = await makeRequest({ ...base, path: '/widget-runtime.js', method: 'GET' });
    assert.equal(res.statusCode, 200);

    // Service worker cache manifest stays in sync with real files
    const publicDir = path.join(__dirname, '..', 'public');
    const swSource = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
    assert.match(swSource, /CACHE_NAME = 'arya-dock-v7'/);
    const assetsMatch = swSource.match(/const ASSETS = \[([\s\S]*?)\];/);
    assert.ok(assetsMatch, 'sw.js must declare ASSETS');
    const assetPaths = Array.from(assetsMatch[1].matchAll(/'([^']+)'/g)).map(m => m[1]);
    assert.ok(assetPaths.includes('/widget-runtime.js'));
    assert.ok(assetPaths.includes('/widgets/button.js'));
    assert.ok(assetPaths.includes('/canvas.css'));
    for (const asset of assetPaths) {
      const diskPath = asset === '/' ? 'index.html' : asset.slice(1);
      assert.ok(fs.existsSync(path.join(publicDir, diskPath)), `service worker asset ${asset} must exist on disk`);
    }

    // Export emits schema v3 with appearance and page ids/kinds
    res = await makeRequest({
      ...base, path: '/api/config/export', method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json.schemaVersion, 3);
    assert.equal(res.json.appearance.theme, 'cockpit');
    assert.ok(Array.isArray(res.json.workspaces));
    for (const ws of res.json.workspaces) {
      for (const page of ws.pages) {
        assert.equal(typeof page.id, 'string');
        assert.ok(page.kind === 'keypad' || page.kind === 'canvas');
      }
    }
    const exportText = JSON.stringify(res.json);

    // Import of a v3 canvas config succeeds and preserves canvas pages
    const importPayload = JSON.parse(exportText);
    importPayload.workspaces[0].pages.push({
      id: 'imported-canvas',
      pageNumber: importPayload.workspaces[0].pages.length + 1,
      name: 'Imported Canvas',
      kind: 'canvas',
      enabled: true,
      home: true,
      appearance: { accent: '#22d3ee' },
      background: BACKGROUND_DEFAULTS,
      widgets: [
        { id: 'w-clock-1', type: 'clock', x: 0, y: 0, w: 6, h: 2, options: { showSeconds: true, showDate: true, showWeekday: false, use24Hour: true }, appearance: null, landscapeHidden: false }
      ]
    });
    res = await makeRequest({
      ...base, path: '/api/config/import', method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    }, JSON.stringify(importPayload));
    assert.equal(res.statusCode, 200, res.data);
    assert.equal(res.json.status, 'ok');
    const imported = app.getConfig().workspaces[0].pages.find(p => p.id === 'imported-canvas');
    assert.ok(imported, 'imported canvas page must persist');
    assert.equal(imported.kind, 'canvas');
    assert.equal(imported.widgets.length, 1);
    assert.equal(imported.widgets[0].options.showSeconds, true);
    assert.deepEqual(imported.appearance, { accent: '#22d3ee' });

    // Strict v3 import rejects overlapping widgets with 400
    const badPayload = JSON.parse(JSON.stringify(importPayload));
    const badCanvas = badPayload.workspaces[0].pages.find(p => p.id === 'imported-canvas');
    badCanvas.widgets.push({ id: 'w-label-1', type: 'label', x: 2, y: 1, w: 4, h: 1 });
    res = await makeRequest({
      ...base, path: '/api/config/import', method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    }, JSON.stringify(badPayload));
    assert.equal(res.statusCode, 400, res.data);
    assert.match(JSON.stringify(res.json), /overlap/i);
  } finally {
    await new Promise(resolve => app.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
