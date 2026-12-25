'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('Service Worker: install, activate, and fetch caching/fallback lifecycle', async () => {
  const swPath = path.join(__dirname, '..', 'public', 'sw.js');
  const code = fs.readFileSync(swPath, 'utf8');

  const listeners = new Map();
  const cachedEntries = new Map();
  const deletedCaches = [];
  let skippedWaiting = false;
  let claimed = false;

  const cachesMock = {
    async open(name) {
      if (!cachedEntries.has(name)) cachedEntries.set(name, new Map());
      const store = cachedEntries.get(name);
      return {
        async addAll(assets) {
          for (const a of assets) store.set(a, { status: 200, url: a });
        },
        async put(req, res) {
          const key = typeof req === 'string' ? req : req.url;
          store.set(key, res);
        }
      };
    },
    async keys() {
      return ['arya-dock-v6', 'arya-dock-v7'];
    },
    async delete(key) {
      deletedCaches.push(key);
      return true;
    },
    async match(req) {
      const key = typeof req === 'string' ? req : req.url;
      for (const store of cachedEntries.values()) {
        if (store.has(key)) return store.get(key);
        try {
          const pathname = new URL(key).pathname;
          if (store.has(pathname)) return store.get(pathname);
        } catch (_) {}
      }
      return undefined;
    }
  };

  let fetchImpl = async () => ({
    status: 200,
    clone() { return { status: 200, cloned: true }; }
  });

  const sandbox = {
    URL,
    Promise,
    caches: cachesMock,
    fetch: (req) => fetchImpl(req),
    self: {
      addEventListener(type, fn) { listeners.set(type, fn); },
      skipWaiting() { skippedWaiting = true; return Promise.resolve(); },
      clients: { claim() { claimed = true; return Promise.resolve(); } }
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: swPath });

  // 1. install
  let installPromise;
  listeners.get('install')({ waitUntil(p) { installPromise = p; } });
  await installPromise;
  assert.equal(skippedWaiting, true);
  assert.ok(cachedEntries.get('arya-dock-v7').has('/index.html'));

  // 2. activate
  let activatePromise;
  listeners.get('activate')({ waitUntil(p) { activatePromise = p; } });
  await activatePromise;
  assert.equal(claimed, true);
  assert.deepEqual(deletedCaches, ['arya-dock-v6']);

  // 3. fetch: non-GET ignored
  let responded = null;
  listeners.get('fetch')({ request: { method: 'POST', url: 'http://localhost/' }, respondWith(p) { responded = p; } });
  assert.equal(responded, null);

  // 4. fetch: /api/, /ws, /health ignored
  for (const p of ['/api/apps', '/ws', '/health']) {
    responded = null;
    listeners.get('fetch')({ request: { method: 'GET', url: `http://localhost${p}` }, respondWith(r) { responded = r; } });
    assert.equal(responded, null);
  }

  // 5. fetch: 200 without auth params caches response
  listeners.get('fetch')({ request: { method: 'GET', url: 'http://localhost/style.css' }, respondWith(r) { responded = r; } });
  const cssRes = await responded;
  assert.equal(cssRes.status, 200);
  assert.ok(cachedEntries.get('arya-dock-v7').has('http://localhost/style.css'));

  // 6. fetch: token param does not cache
  listeners.get('fetch')({ request: { method: 'GET', url: 'http://localhost/?token=secret' }, respondWith(r) { responded = r; } });
  await responded;
  assert.equal(cachedEntries.get('arya-dock-v7').has('http://localhost/?token=secret'), false);

  // 7. fetch: network failure falls back to cache or /index.html for navigate
  fetchImpl = async () => { throw new Error('offline'); };
  listeners.get('fetch')({ request: { method: 'GET', url: 'http://localhost/style.css', mode: 'no-cors' }, respondWith(r) { responded = r; } });
  const fallbackCss = await responded;
  assert.equal(fallbackCss.status, 200);

  listeners.get('fetch')({ request: { method: 'GET', url: 'http://localhost/unknown-route', mode: 'navigate' }, respondWith(r) { responded = r; } });
  const navFallback = await responded;
  assert.equal(navFallback.url, '/index.html');
});
