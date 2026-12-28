import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SW_PATH = path.join(APP_DIR, 'sw.js');
const SW_SOURCE = fs.readFileSync(SW_PATH, 'utf8');
const ORIGIN = 'https://ara-dev-studio.github.io';
const SW_URL = `${ORIGIN}/bingo-caller/sw.js`;

function makeResponse(body, { status = 200, type = 'basic', redirected = false } = {}) {
  const resp = {
    body,
    status,
    ok: status >= 200 && status < 300,
    type,
    redirected,
    clone() {
      return makeResponse(body, { status, type, redirected });
    },
    async text() {
      return body;
    },
  };
  return resp;
}

function createSwHarness({ initialCaches = {}, fetchImpl } = {}) {
  const listeners = new Map();
  const stores = new Map();
  const addedAssets = [];
  const fetchCalls = [];
  const lifecycle = { skipWaiting: false, clientsClaim: false };

  const normalizeKey = (req) => new URL(typeof req === 'string' ? req : req.url, SW_URL).href;

  for (const [name, entries] of Object.entries(initialCaches)) {
    const map = new Map();
    for (const [k, v] of Object.entries(entries)) {
      map.set(normalizeKey(k), v);
    }
    stores.set(name, map);
  }

  const getStore = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };

  const makeCacheObj = (name) => ({
    async addAll(list) {
      addedAssets.push(...list);
      const map = getStore(name);
      for (const item of list) {
        map.set(normalizeKey(item), makeResponse(`cached:${item}`));
      }
    },
    async put(req, resp) {
      getStore(name).set(normalizeKey(req), resp);
    },
    async match(req) {
      return getStore(name).get(normalizeKey(req));
    },
  });

  const caches = {
    async open(name) {
      return makeCacheObj(name);
    },
    async keys() {
      return Array.from(stores.keys());
    },
    async delete(name) {
      return stores.delete(name);
    },
    async match(req) {
      const key = normalizeKey(req);
      for (const map of stores.values()) {
        if (map.has(key)) return map.get(key);
      }
      return undefined;
    },
  };

  const self = {
    location: new URL(SW_URL),
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    async skipWaiting() {
      lifecycle.skipWaiting = true;
    },
    clients: {
      async claim() {
        lifecycle.clientsClaim = true;
      },
    },
  };

  const fetch = async (input, init) => {
    fetchCalls.push({ input, init });
    if (!fetchImpl) throw new TypeError('offline');
    return fetchImpl(input, init);
  };

  vm.runInNewContext(SW_SOURCE, { self, caches, fetch, URL, Response, Promise }, { filename: SW_PATH });

  async function dispatchLifecycle(type) {
    const waitPromises = [];
    const handler = listeners.get(type);
    assert.ok(handler, `expected ${type} listener`);
    handler({ waitUntil: (p) => waitPromises.push(p) });
    await Promise.all(waitPromises);
  }

  async function dispatchFetch(request) {
    const waitPromises = [];
    let responded = false;
    let responsePromise = null;
    const handler = listeners.get('fetch');
    assert.ok(handler, 'expected fetch listener');
    handler({
      request,
      respondWith(p) {
        responded = true;
        responsePromise = Promise.resolve(p);
      },
      waitUntil(p) {
        waitPromises.push(Promise.resolve(p));
      },
    });
    const response = responded ? await responsePromise : undefined;
    await Promise.all(waitPromises);
    return { responded, response };
  }

  return { stores, addedAssets, fetchCalls, lifecycle, normalizeKey, dispatchLifecycle, dispatchFetch };
}

function collectRuntimeFiles(dir, relBase = '.') {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const relPath = `${relBase}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...collectRuntimeFiles(fullPath, relPath));
    } else if (
      /\.(html|js|mjs|css|svg|webmanifest)$/i.test(entry.name) &&
      relPath !== './sw.js' &&
      !entry.name.endsWith('.test.mjs')
    ) {
      results.push(relPath);
    }
  }
  return results.sort();
}

describe('sw.js', () => {
  it('pre-caches every runtime asset including ./core/rng.mjs and cleans up stale caches on activate', async () => {
    const harness = createSwHarness({
      initialCaches: {
        'ara-bingo-caller-v1': { './index.html': makeResponse('old-v1') },
        'ara-bingo-caller-v2': { './index.html': makeResponse('old-v2') },
      },
    });

    await harness.dispatchLifecycle('install');
    await harness.dispatchLifecycle('activate');

    assert.equal(harness.lifecycle.skipWaiting, true);
    assert.equal(harness.lifecycle.clientsClaim, true);
    assert.ok(harness.addedAssets.includes('./core/rng.mjs'));

    const runtimeFiles = collectRuntimeFiles(APP_DIR);
    for (const file of runtimeFiles) {
      assert.ok(harness.addedAssets.includes(file), `missing runtime asset from ASSETS: ${file}`);
    }

    assert.deepEqual(Array.from(harness.stores.keys()), ['ara-bingo-caller-v3']);
  });

  it('ignores cross-origin GET, non-GET, and malformed URL requests', async () => {
    const harness = createSwHarness({
      fetchImpl: async () => makeResponse('unexpected'),
    });

    const crossOrigin = await harness.dispatchFetch({
      method: 'GET',
      url: 'https://cdn.example.com/lib.js',
      mode: 'cors',
    });
    const postReq = await harness.dispatchFetch({
      method: 'POST',
      url: `${ORIGIN}/bingo-caller/submit`,
      mode: 'cors',
    });
    const malformed = await harness.dispatchFetch({
      method: 'GET',
      url: 'not a valid url',
      mode: 'cors',
    });

    assert.equal(crossOrigin.responded, false);
    assert.equal(postReq.responded, false);
    assert.equal(malformed.responded, false);
    assert.equal(harness.fetchCalls.length, 0);
  });

  it('uses network-first with no-cache for subresource modules and refuses to cache non-basic, redirected, or error responses', async () => {
    const harness = createSwHarness({
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url.endsWith('/core/audio.mjs')) return makeResponse('fresh-audio');
        if (url.endsWith('/core/redirected.mjs')) return makeResponse('redir', { redirected: true });
        if (url.endsWith('/core/cors.mjs')) return makeResponse('cors', { type: 'cors' });
        if (url.endsWith('/core/opaque.mjs')) return makeResponse('opaque', { type: 'opaque' });
        if (url.endsWith('/core/missing.mjs')) return makeResponse('not-found', { status: 404 });
        if (url.endsWith('/core/error.mjs')) return makeResponse('server-error', { status: 500 });
        return makeResponse('nav-html');
      },
    });

    const navReq = { method: 'GET', url: `${ORIGIN}/bingo-caller/`, mode: 'navigate' };
    const navRes = await harness.dispatchFetch(navReq);
    assert.equal(navRes.responded, true);
    assert.equal(await navRes.response.text(), 'nav-html');
    assert.equal(harness.fetchCalls[0].input, navReq);
    assert.equal(harness.fetchCalls[0].init, undefined);

    const audioRes = await harness.dispatchFetch({
      method: 'GET',
      url: `${ORIGIN}/bingo-caller/core/audio.mjs`,
      mode: 'cors',
    });
    assert.equal(await audioRes.response.text(), 'fresh-audio');
    assert.equal(harness.fetchCalls[1].input, `${ORIGIN}/bingo-caller/core/audio.mjs`);
    assert.equal(harness.fetchCalls[1].init?.cache, 'no-cache');

    const v3 = harness.stores.get('ara-bingo-caller-v3');
    assert.ok(v3.has(`${ORIGIN}/bingo-caller/core/audio.mjs`));

    for (const suffix of ['redirected.mjs', 'cors.mjs', 'opaque.mjs', 'missing.mjs', 'error.mjs']) {
      await harness.dispatchFetch({
        method: 'GET',
        url: `${ORIGIN}/bingo-caller/core/${suffix}`,
        mode: 'cors',
      });
      assert.equal(v3.has(`${ORIGIN}/bingo-caller/core/${suffix}`), false, `should not cache ${suffix}`);
    }
  });

  it('falls back to index.html only for offline navigation requests and returns Response.error() for missing assets', async () => {
    const harness = createSwHarness({
      initialCaches: {
        'ara-bingo-caller-v3': {
          './index.html': makeResponse('shell-html'),
          './core/rng.mjs': makeResponse('cached-rng'),
        },
      },
    });

    // Cached module still works offline
    const cachedRng = await harness.dispatchFetch({
      method: 'GET',
      url: `${ORIGIN}/bingo-caller/core/rng.mjs`,
      mode: 'cors',
    });
    assert.equal(await cachedRng.response.text(), 'cached-rng');

    // Navigation miss falls back to cached ./index.html
    const navMiss = await harness.dispatchFetch({
      method: 'GET',
      url: `${ORIGIN}/bingo-caller/?mode=75`,
      mode: 'navigate',
    });
    assert.equal(await navMiss.response.text(), 'shell-html');

    // Uncached non-navigation shell/code/style/dir/static misses return Response.error(), never HTML
    for (const req of [
      { method: 'GET', url: `${ORIGIN}/bingo-caller/missing.mjs`, mode: 'cors' },
      { method: 'GET', url: `${ORIGIN}/bingo-caller/missing.css`, mode: 'no-cors' },
      { method: 'GET', url: `${ORIGIN}/bingo-caller/sub/`, mode: 'cors' },
      { method: 'GET', url: `${ORIGIN}/bingo-caller/missing.png`, mode: 'no-cors' },
    ]) {
      const res = await harness.dispatchFetch(req);
      assert.equal(res.responded, true);
      assert.equal(res.response.type, 'error', `expected Response.error() for ${req.url}`);
    }

    // Offline navigation with no shell cached returns Response.error()
    const emptyHarness = createSwHarness();
    const emptyNav = await emptyHarness.dispatchFetch({
      method: 'GET',
      url: `${ORIGIN}/bingo-caller/`,
      mode: 'navigate',
    });
    assert.equal(emptyNav.response.type, 'error');
  });

  it('uses stale-while-revalidate for cached static assets and survives offline revalidation', async () => {
    const onlineHarness = createSwHarness({
      initialCaches: {
        'ara-bingo-caller-v3': { './icon.svg': makeResponse('cached-icon') },
      },
      fetchImpl: async () => makeResponse('updated-icon'),
    });

    const onlineRes = await onlineHarness.dispatchFetch({
      method: 'GET',
      url: `${ORIGIN}/bingo-caller/icon.svg`,
      mode: 'no-cors',
    });
    assert.equal(await onlineRes.response.text(), 'cached-icon');
    assert.equal(
      await onlineHarness.stores.get('ara-bingo-caller-v3').get(`${ORIGIN}/bingo-caller/icon.svg`).text(),
      'updated-icon'
    );

    const offlineHarness = createSwHarness({
      initialCaches: {
        'ara-bingo-caller-v3': { './icon.svg': makeResponse('cached-icon') },
      },
    });
    const offlineRes = await offlineHarness.dispatchFetch({
      method: 'GET',
      url: `${ORIGIN}/bingo-caller/icon.svg`,
      mode: 'no-cors',
    });
    assert.equal(await offlineRes.response.text(), 'cached-icon');
  });
});