const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockElement(tagName = 'div') {
  const classes = new Set();
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const styleProps = new Map();

  const style = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'setProperty') return (k, v) => styleProps.set(k, String(v));
      if (prop === 'removeProperty') return (k) => styleProps.delete(k);
      if (prop === 'getPropertyValue') return (k) => styleProps.get(k) || '';
      return styleProps.get(prop) || '';
    },
    set(_target, prop, value) {
      styleProps.set(prop, String(value));
      return true;
    }
  });

  let text = '';
  let html = '';

  const el = {
    tagName: String(tagName).toUpperCase(),
    children,
    style,
    dataset: {},
    value: '',
    checked: false,
    disabled: false,
    type: '',
    placeholder: '',
    src: '',
    alt: '',
    title: '',
    href: '',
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
    click() {
      el.dispatchEvent({ type: 'click' });
    },
    querySelector(selector) {
      if (!selector) return null;
      const cls = selector.startsWith('.') ? selector.slice(1) : null;
      for (const child of children) {
        if (cls && child.classList.contains(cls)) return child;
        if (!cls && child.tagName.toLowerCase() === selector.toLowerCase()) return child;
        const found = child.querySelector(selector);
        if (found) return found;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const cls = selector.startsWith('.') ? selector.slice(1) : null;
      const walk = (node) => {
        for (const child of node.children) {
          if ((cls && child.classList.contains(cls)) || (!cls && child.tagName.toLowerCase() === selector.toLowerCase())) {
            out.push(child);
          }
          walk(child);
        }
      };
      walk(el);
      return out;
    },
    focus() {},
    blur() {},
    getBoundingClientRect() { return { width: 200, height: 120, top: 0, left: 0 }; }
  };

  return el;
}

function createBrowserEnv() {
  const storageMap = new Map();
  const intervals = new Set();
  const timeouts = new Set();

  const document = {
    createElement: (tag) => createMockElement(tag),
    createElementNS: (_ns, tag) => createMockElement(tag),
    createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt || '') })
  };

  const localStorage = {
    getItem: (k) => (storageMap.has(String(k)) ? storageMap.get(String(k)) : null),
    setItem: (k, v) => storageMap.set(String(k), String(v)),
    removeItem: (k) => storageMap.delete(String(k))
  };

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
    Intl,
    Error,
    Promise,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    document,
    localStorage,
    setInterval: (fn, ms) => {
      const id = setInterval(fn, ms);
      intervals.add(id);
      return id;
    },
    clearInterval: (id) => {
      intervals.delete(id);
      clearInterval(id);
    },
    setTimeout: (fn, ms) => {
      const id = setTimeout(fn, ms);
      timeouts.add(id);
      return id;
    },
    clearTimeout: (id) => {
      timeouts.delete(id);
      clearTimeout(id);
    },
    AudioContext: function MockAudioContext() {
      return {
        currentTime: 0,
        destination: {},
        createOscillator: () => ({
          type: 'sine',
          frequency: { setValueAtTime() {} },
          connect() {},
          start() {},
          stop() {}
        }),
        createGain: () => ({
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {}
        })
      };
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const loadScript = (relPath) => {
    const absPath = path.join(__dirname, '..', relPath);
    const code = fs.readFileSync(absPath, 'utf8');
    vm.runInContext(code, sandbox, { filename: absPath });
  };

  return {
    sandbox,
    loadScript,
    cleanup: () => {
      for (const id of intervals) clearInterval(id);
      for (const id of timeouts) clearTimeout(id);
      intervals.clear();
      timeouts.clear();
    }
  };
}

test('Public widgets & runtime: register, mount all 17 widgets, handleData, interactions, and destroy', () => {
  const env = createBrowserEnv();
  try {
    env.loadScript('public/widget-api.js');
    env.loadScript('public/widget-runtime.js');

    const widgetFiles = fs.readdirSync(path.join(__dirname, '..', 'public', 'widgets'))
      .filter(f => f.endsWith('.js'))
      .sort((a, b) => a.localeCompare(b));

    for (const file of widgetFiles) {
      env.loadScript(path.join('public', 'widgets', file));
    }

    const A = env.sandbox.AryaDock;
    assert.ok(A && A.widgets && A.runtime);
    const registered = A.widgets.list();
    assert.ok(registered.length >= 17, `Expected >= 17 widgets, got ${registered.length}`);

    // Verify widget-api validation errors
    assert.throws(() => A.widgets.register('', { mount() {} }));
    assert.throws(() => A.widgets.register('bad', {}));
    assert.equal(A.widgets.has('clock'), true);
    assert.equal(A.widgets.get('nonexistent'), null);
    assert.deepEqual(Array.from(A.widgets.needs(null)), []);

    const sentFrames = [];
    const pressedButtons = [];
    const container = env.sandbox.document.createElement('div');

    // Exercise resolveAppearance and computePlacement helpers directly
    const resolvedApp = A.runtime.resolveAppearance(
      { accent: '#111111', radius: 10 },
      { background: '#222222', tileOpacity: 0.8 },
      { accent: '#333333' }
    );
    assert.equal(resolvedApp.accent, '#333333');
    assert.equal(resolvedApp.radius, 10);
    assert.ok(A.runtime.computePlacement({ cols: 6, rows: 4 }, { x: 0, y: 0, w: 2, h: 1 }));
    assert.equal(A.runtime.computePlacement(null, { x: 0, y: 0, w: 1, h: 1 }).w, 2);

    const page = {
      id: 'test-canvas',
      name: 'Test Canvas',
      kind: 'canvas',
      grid: { cols: 6, rows: 10 },
      appearance: {
        background: '#111827',
        gap: 10,
        padding: 8,
        accent: '#38bdf8',
        radius: 12,
        tileOpacity: 0.9
      },
      widgets: [
        { id: 'w-clock', type: 'clock', x: 0, y: 0, w: 2, h: 1, options: { showSeconds: true, showDate: true, showWeekday: true, use24Hour: false } },
        { id: 'w-stat-cpu', type: 'stat', x: 2, y: 0, w: 1, h: 1, options: { metric: 'cpu' } },
        { id: 'w-stat-mem', type: 'stat', x: 3, y: 0, w: 1, h: 1, options: { metric: 'memory' } },
        { id: 'w-stat-disk', type: 'stat', x: 4, y: 0, w: 1, h: 1, options: { metric: 'disk' } },
        { id: 'w-stat-net', type: 'stat', x: 5, y: 0, w: 1, h: 1, options: { metric: 'net' } },
        { id: 'w-stat-load', type: 'stat', x: 0, y: 1, w: 1, h: 1, options: { metric: 'load' } },
        { id: 'w-stat-uptime', type: 'stat', x: 1, y: 1, w: 1, h: 1, options: { metric: 'uptime' } },
        { id: 'w-stat-host', type: 'stat', x: 2, y: 1, w: 1, h: 1, options: { metric: 'host' } },
        { id: 'w-stat-cores', type: 'stat', x: 3, y: 1, w: 1, h: 1, options: { metric: 'cores' } },
        { id: 'w-gauge', type: 'gauge', x: 4, y: 1, w: 1, h: 1, options: { metric: 'cpu', label: 'CPU' } },
        { id: 'w-chart', type: 'chart', x: 5, y: 1, w: 2, h: 1, options: { metric: 'cpu', points: 10 } },
        { id: 'w-meters', type: 'meters', x: 0, y: 2, w: 2, h: 2, options: { maxDisks: 2 } },
        { id: 'w-topprocs', type: 'topprocs', x: 2, y: 2, w: 2, h: 2, options: { sort: 'mem', limit: 3 } },
        { id: 'w-procs', type: 'processes', x: 4, y: 2, w: 2, h: 2, options: { sort: 'cpu', limit: 4 } },
        { id: 'w-countdown', type: 'countdown', x: 0, y: 4, w: 2, h: 1, options: { minutes: 5, label: 'Focus' } },
        { id: 'w-counter', type: 'counter', x: 2, y: 4, w: 1, h: 1, options: { label: 'Reps', step: 2, initial: 1 } },
        { id: 'w-checklist', type: 'checklist', x: 3, y: 4, w: 2, h: 2, options: { title: 'Tasks', items: 'One\nTwo' } },
        { id: 'w-progress', type: 'progress', x: 5, y: 4, w: 1, h: 1, options: { value: 45, max: 100, label: 'Build' } },
        { id: 'w-media', type: 'media', x: 0, y: 5, w: 2, h: 1, options: {} },
        { id: 'w-button', type: 'button', x: 2, y: 5, w: 1, h: 1, options: { buttonId: 0 } },
        { id: 'w-shortcuts', type: 'shortcut-grid', x: 3, y: 5, w: 2, h: 1, options: { limit: 4 } },
        { id: 'w-note', type: 'note', x: 5, y: 5, w: 1, h: 1, options: { title: 'Scratch', placeholder: 'Type...' } },
        { id: 'w-label', type: 'label', x: 0, y: 6, w: 2, h: 1, options: { text: 'HEADER', align: 'center' } },
        { id: 'w-image', type: 'image', x: 2, y: 6, w: 2, h: 1, options: { url: '/icon-192.png', alt: 'Logo', fit: 'contain' } },
        { id: 'w-unknown', type: 'does-not-exist', x: 4, y: 6, w: 1, h: 1, options: {} }
      ]
    };

    const controller = A.runtime.mountCanvas(container, page, {
      workspaceId: 'developer',
      allButtons: [{ id: 0, label: 'Run Tests', sublabel: 'npm test', icon: '🧪', color: '#0066b1' }],
      keypadButtons: [{ id: 0, label: 'Run Tests', sublabel: 'npm test', icon: '🧪', color: '#0066b1' }],
      send: (frame) => sentFrames.push(frame),
      pressButton: (id) => pressedButtons.push(id),
      globalAppearance: { accent: '#0ea5e9', radius: 14 },
      catalog: {
        stat: { options: [{ key: 'metric', default: 'cpu' }] }
      }
    });

    assert.ok(controller);
    assert.ok(sentFrames.some(f => f.type === 'SET_VIEW'));

    // Push realistic DataHub frames
    A.runtime.handleData({
      channel: 'metrics',
      data: {
        cpuPct: 42.5,
        memory: { usedPct: 61.2, usedBytes: 8 * 1024 ** 3, totalBytes: 16 * 1024 ** 3 },
        disks: [
          { mount: 'C:', usedPct: 50, usedBytes: 100 * 1024 ** 3, totalBytes: 200 * 1024 ** 3 },
          { mount: 'D:', usedPct: 80, usedBytes: 400 * 1024 ** 3, totalBytes: 500 * 1024 ** 3 }
        ],
        network: { rxBytesPerSec: 12000, txBytesPerSec: 3400 },
        loadAvg: [1.2, 0.9, 0.7],
        uptimeSec: 93700,
        hostname: 'arya-host',
        cpuCores: 8
      }
    });

    A.runtime.handleData({
      channel: 'processes',
      data: {
        available: true,
        processes: [
          { pid: 101, name: 'node', cpuPct: 12.4, memPct: 3.2 },
          { pid: 202, name: 'dockerd', cpuPct: 5.1, memPct: 8.7 }
        ],
        list: [
          { pid: 101, name: 'node', cpuPct: 12.4, memPct: 3.2 },
          { pid: 202, name: 'dockerd', cpuPct: 5.1, memPct: 8.7 }
        ]
      }
    });

    A.runtime.handleData({
      channel: 'processes',
      data: { available: false, reason: 'Disabled in test' }
    });

    A.runtime.handleData({
      channel: 'media',
      data: { title: 'Synthwave', artist: 'FM', playing: true }
    });

    assert.ok(A.runtime.latest('metrics'));
    assert.equal(A.runtime.latest('missing'), null);

    // Exercise interactive click handlers inside mounted widgets
    for (const btn of container.querySelectorAll('button')) {
      btn.click();
    }
    for (const inp of container.querySelectorAll('input')) {
      inp.value = 'New item';
      inp.checked = true;
      inp.dispatchEvent({ type: 'change' });
      inp.dispatchEvent({ type: 'keydown', key: 'Enter' });
    }
    for (const ta of container.querySelectorAll('textarea')) {
      ta.value = 'Updated note';
      ta.dispatchEvent({ type: 'input' });
    }

    // Exercise clearView & resetSubscriptions & destroy
    A.runtime.clearView((f) => sentFrames.push(f));
    A.runtime.resetSubscriptions();
    controller.destroy();
    assert.equal(container.children.length, 0);
  } finally {
    env.cleanup();
  }
});
