'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockNode(tag = 'div', id = '') {
  const classes = new Set();
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const styleProps = new Map();

  const style = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'setProperty') return (k, v) => styleProps.set(String(k), String(v));
      if (prop === 'removeProperty') return (k) => styleProps.delete(String(k));
      if (prop === 'getPropertyValue') return (k) => styleProps.get(String(k)) || '';
      return styleProps.get(String(prop)) || '';
    },
    set(_t, prop, value) {
      styleProps.set(String(prop), String(value));
      return true;
    }
  });

  let text = '';
  let html = '';

  const el = {
    id,
    tagName: String(tag).toUpperCase(),
    children,
    style,
    dataset: {},
    value: '',
    checked: false,
    disabled: false,
    scrollLeft: 0,
    scrollWidth: 300,
    clientWidth: 300,
    offsetWidth: 300,
    offsetHeight: 200,
    parentNode: null,
    classList: {
      add: (...names) => names.forEach(n => classes.add(n)),
      remove: (...names) => names.forEach(n => classes.delete(n)),
      contains: (n) => classes.has(n),
      toggle: (n, force) => {
        if (force === undefined) {
          if (classes.has(n)) classes.delete(n); else classes.add(n);
        } else if (force) classes.add(n); else classes.delete(n);
      }
    },
    get className() { return Array.from(classes).join(' '); },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    get textContent() { return text; },
    set textContent(val) {
      text = val === null || val === undefined ? '' : String(val);
      if (text === '') children.length = 0;
    },
    get innerHTML() { return html; },
    set innerHTML(val) {
      html = String(val || '');
      if (html === '') children.length = 0;
    },
    appendChild(child) {
      if (child && typeof child === 'object') {
        child.parentNode = el;
        children.push(child);
      }
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx !== -1) {
        children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    replaceChildren(...next) {
      children.length = 0;
      next.forEach(c => el.appendChild(c));
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    removeAttribute(k) { attrs.delete(String(k)); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx !== -1) arr.splice(idx, 1);
    },
    dispatchEvent(event) {
      const evt = event || { type: 'click', target: el, currentTarget: el, preventDefault() {}, stopPropagation() {} };
      evt.target = evt.target || el;
      evt.currentTarget = el;
      evt.preventDefault = evt.preventDefault || (() => {});
      evt.stopPropagation = evt.stopPropagation || (() => {});
      const arr = listeners.get(evt.type) || [];
      for (const fn of arr) fn(evt);
      return true;
    },
    click() { el.dispatchEvent({ type: 'click' }); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    scrollTo() {},
    scrollIntoView() {},
    focus() {},
    blur() {},
    select() {},
    getBoundingClientRect() { return { width: 300, height: 200, top: 0, left: 0, right: 300, bottom: 200 }; }
  };

  return el;
}

test('Client controller (public/app.js): initialization, WebSocket state sync, navigation, and operator/editor UI', async () => {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const storage = new Map();
  const sentMessages = [];
  const sockets = [];
  const intervals = new Set();
  const timeouts = new Set();

  const body = createMockNode('body', 'body');
  const documentElement = createMockNode('html', 'html');

  const document = {
    title: 'Arya Dock',
    body,
    documentElement,
    hidden: false,
    getElementById(id) {
      if (!byId.has(id)) byId.set(id, createMockNode('div', id));
      return byId.get(id);
    },
    createElement: (tag) => createMockNode(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t || '') }),
    querySelector: (sel) => {
      if (sel && sel.startsWith('#')) return document.getElementById(sel.slice(1));
      return null;
    },
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener() {}
  };

  class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      sockets.push(this);
    }
    send(payload) {
      sentMessages.push(JSON.parse(payload));
    }
    close() {
      this.readyState = 3;
    }
  }
  MockWebSocket.OPEN = 1;
  MockWebSocket.CLOSED = 3;

  const sandbox = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    Promise,
    RegExp,
    Error,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    document,
    location: {
      search: '?token=abc123_XYZ',
      pathname: '/',
      hash: '',
      protocol: 'http:',
      host: 'localhost:3333',
      hostname: 'localhost'
    },
    history: {
      replaceState() {}
    },
    localStorage: {
      getItem: (k) => (storage.has(String(k)) ? storage.get(String(k)) : null),
      setItem: (k, v) => storage.set(String(k), String(v)),
      removeItem: (k) => storage.delete(String(k))
    },
    navigator: {
      vibrate: () => true,
      serviceWorker: {
        register: () => Promise.resolve({})
      }
    },
    WebSocket: MockWebSocket,
    fetch: async (url) => {
      if (String(url).includes('/api/apps')) {
        return {
          ok: true,
          json: async () => [{ id: 'vscode', name: 'VS Code', command: 'code', category: 'Development', icon: '💻' }]
        };
      }
      if (String(url).includes('/api/presets/catalog')) {
        return { ok: true, json: async () => ({ presets: [{ id: 'git', name: 'Git Status', command: 'git status', category: 'dev', icon: '🌿' }] }) };
      }
      if (String(url).includes('/api/directories')) {
        return { ok: true, json: async () => ['E:\\arya-dock'] };
      }
      if (String(url).includes('/api/presets/detect')) {
        return { ok: true, json: async () => ({ tools: [], starters: [] }) };
      }
      return { ok: true, json: async () => ({}) };
    },
    requestAnimationFrame: (fn) => { fn(); return 1; },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); intervals.add(id); return id; },
    clearInterval: (id) => { intervals.delete(id); clearInterval(id); },
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timeouts.add(id); return id; },
    clearTimeout: (id) => { timeouts.delete(id); clearTimeout(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener() {},
    prompt: () => null,
    confirm: () => true,
    alert: () => {}
  };
  sandbox.window = sandbox;
  sandbox.window.location = sandbox.location;
  sandbox.window.history = sandbox.history;
  sandbox.globalThis = sandbox;

  vm.createContext(sandbox);
  const appPath = path.join(__dirname, '..', 'public', 'app.js');
  const code = fs.readFileSync(appPath, 'utf8');

  try {
    vm.runInContext(code, sandbox, { filename: appPath });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(storage.get('arya_pairing_token'), 'abc123_XYZ');
    assert.ok(sockets.length >= 1);

    const ws = sockets[0];
    if (typeof ws.onopen === 'function') ws.onopen();

    // Send INIT frame with workspaces + keypad + buttons
    if (typeof ws.onmessage === 'function') {
      ws.onmessage({
        data: JSON.stringify({
          type: 'INIT',
          role: 'editor',
          canEdit: true,
          workspaceId: 'developer',
          activeWorkspaceId: 'developer',
          workspaceName: 'Developer',
          pageIndex: 0,
          totalPages: 2,
          buttons: [
            { id: 0, label: 'Build', sublabel: 'npm test', icon: '🔨', color: '#0066b1', actionType: 'shell', command: 'npm test' },
            { id: 1, label: 'Tools', sublabel: 'Folder', icon: '📁', color: '#1c69d4', actionType: 'folder', folderId: 'f-tools' }
          ],
          navigation: {
            workspaceId: 'developer',
            pageIndex: 0,
            mode: 'manual',
            pinned: false,
            folderStack: []
          },
          workspaces: [
            {
              id: 'developer',
              name: 'Developer',
              icon: '💻',
              segregateByCategory: false,
              pages: [
                { id: 'page-1', name: 'Page 1', kind: 'keypad', buttons: [{ id: 0, label: 'Build', sublabel: 'npm test', icon: '🔨', color: '#0066b1', actionType: 'shell', command: 'npm test' }] },
                { id: 'page-2', name: 'Page 2', kind: 'keypad', buttons: [] }
              ]
            },
            {
              id: 'media',
              name: 'Media',
              icon: '🎵',
              pages: [{ id: 'page-1', name: 'Page 1', kind: 'keypad', buttons: [] }]
            }
          ]
        })
      });

      ws.onmessage({
        data: JSON.stringify({
          type: 'NAV_CHANGE',
          role: 'editor',
          canEdit: true,
          workspaceId: 'media',
          pageIndex: 0,
          totalPages: 1,
          buttons: [],
          navigation: { workspaceId: 'media', pageIndex: 0, mode: 'manual', pinned: true, folderStack: [] }
        })
      });

      ws.onmessage({
        data: JSON.stringify({ type: 'BUTTON_ACK', buttonId: 0 })
      });

      ws.onmessage({
        data: JSON.stringify({ type: 'ERROR', message: 'Test error notice' })
      });

      // AI agent approval overlay lifecycle (highRisk requires 2-tap)
      ws.onmessage({
        data: JSON.stringify({
          type: 'APPROVAL_REQUEST',
          request: {
            id: 'req-ui-1',
            agent: 'Antigravity',
            title: 'Deploy migration',
            command: 'npx prisma migrate deploy',
            description: 'Apply schema changes',
            risk: 'high',
            alwaysPattern: 'Bash(npx prisma*)',
            custom: true
          }
        })
      });
      assert.equal(byId.get('aiApprovalOverlay').classList.contains('hidden'), false);
      assert.equal(byId.get('approvalTitle').textContent, 'Deploy migration');
      assert.equal(byId.get('approvalCommand').textContent, 'npx prisma migrate deploy');

      // First tap arms high-risk approve
      byId.get('btnApprovalApprove').click();
      assert.equal(sentMessages.some(m => m.type === 'APPROVAL_DECISION' && m.id === 'req-ui-1'), false);
      // Second tap sends decision
      byId.get('btnApprovalApprove').click();
      assert.ok(sentMessages.some(m => m.type === 'APPROVAL_DECISION' && m.id === 'req-ui-1' && m.decision === 'approve'));
      assert.equal(byId.get('aiApprovalOverlay').classList.contains('hidden'), true);

      // Multi-option request + AGENTS_STATUS + Agent Approvals modal
      ws.onmessage({
        data: JSON.stringify({
          type: 'AGENTS_STATUS',
          agents: [{ id: 'claude', name: 'Claude Code', connected: true, canConfigure: true, detail: 'Installed' }]
        })
      });
      ws.onmessage({
        data: JSON.stringify({
          type: 'APPROVAL_REQUEST',
          request: {
            id: 'req-ui-2',
            agent: 'Claude Code',
            title: 'Run tests',
            risk: 'low',
            options: [
              { value: 'allow_once', label: 'Allow Once', style: 'primary' },
              { value: 'deny', label: 'Deny', style: 'danger' }
            ]
          }
        })
      });
      const optBtns = byId.get('approvalOptions').children;
      assert.equal(optBtns.length, 2);
      optBtns[0].click();
      assert.ok(sentMessages.some(m => m.type === 'APPROVAL_DECISION' && m.id === 'req-ui-2' && m.decision === 'answer' && m.value === 'allow_once'));

      byId.get('btnOpenApprovals').click();
      assert.equal(byId.get('agentApprovalsModal').classList.contains('hidden'), false);
      byId.get('btnApprovalsModalClose').click();
      assert.equal(byId.get('agentApprovalsModal').classList.contains('hidden'), true);

      ws.onmessage({
        data: JSON.stringify({ type: 'APPROVAL_RESOLVED', id: 'req-ui-2', status: 'answered', value: 'allow_once' })
      });
      assert.equal(byId.get('aiApprovalOverlay').classList.contains('hidden'), true);
    }

    // Exercise key UI button handlers
    for (const id of ['btnToggleEdit', 'btnOpenDrawer', 'btnDrawerClose', 'btnPinWorkspace', 'btnPagePrev', 'btnPageNext']) {
      const btn = byId.get(id);
      if (btn) btn.click();
    }
  } finally {
    for (const id of intervals) clearInterval(id);
    for (const id of timeouts) clearTimeout(id);
  }
});
