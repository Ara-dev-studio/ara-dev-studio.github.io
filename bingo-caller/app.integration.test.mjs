import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { initBingoApp } from './app.js';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)));

function makeListenerRegistry() {
  const map = new Map();
  return {
    add(type, fn) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    },
    remove(type, fn) {
      const list = map.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatch(event, type) {
      for (const fn of [...(map.get(type) || [])]) fn(event);
    },
    count(type) {
      if (type) return (map.get(type) || []).length;
      let total = 0;
      for (const list of map.values()) total += list.length;
      return total;
    },
  };
}

function makeFakeAppEnvironment({ voicesMode = 'event-target', initialOnVoicesChanged = null } = {}) {
  const html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
  const htmlIds = new Set(Array.from(html.matchAll(/\sid="([^"]+)"/g), (m) => m[1]));

  const elements = new Map();
  const docListeners = makeListenerRegistry();
  const storage = new Map();

  const createEl = (tag, id = '') => {
    const classes = new Set();
    const listeners = makeListenerRegistry();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      children: [],
      className: '',
      _innerHTML: '',
      textContent: '',
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      selected: false,
      open: false,
      dataset: {},
      style: {},
      files: [],
      attributes: new Map(),
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (n, force) => (force === undefined ? (classes.has(n) ? (classes.delete(n), false) : (classes.add(n), true)) : (force ? classes.add(n) : classes.delete(n), force)),
        contains: (n) => classes.has(n),
      },
      set innerHTML(v) {
        this._innerHTML = String(v);
        if (v === '') this.children = [];
      },
      get innerHTML() {
        return this._innerHTML;
      },
      appendChild(c) {
        this.children.push(c);
        return c;
      },
      setAttribute(k, v) {
        this.attributes.set(k, String(v));
      },
      getAttribute(k) {
        return this.attributes.get(k);
      },
      addEventListener: (type, fn) => listeners.add(type, fn),
      removeEventListener: (type, fn) => listeners.remove(type, fn),
      listenerCount: (type) => listeners.count(type),
      dispatch(type, evt = {}) {
        listeners.dispatch({ preventDefault() {}, target: this, ...evt }, type);
      },
      click() {
        this.dispatch('click');
      },
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
      },
      getContext() {
        return { clearRect() {}, save() {}, translate() {}, rotate() {}, fillRect() {}, restore() {} };
      },
    };
    return el;
  };

  for (const id of htmlIds) {
    const tag = id.includes('dialog') ? 'dialog' : id.includes('select') ? 'select' : id.includes('form') ? 'form' : 'div';
    elements.set(id, createEl(tag, id));
  }

  const tabs = ['caller', 'check', 'card', 'settings'].map((tab) => {
    const btn = createEl('button');
    btn.dataset.tab = tab;
    if (tab === 'caller') btn.classList.add('active');
    return btn;
  });
  const views = ['caller', 'check', 'card', 'settings'].map((tab) => {
    const view = elements.get(`view-${tab}`);
    view.hidden = tab !== 'caller';
    return view;
  });

  const document = {
    visibilityState: 'visible',
    activeElement: { tagName: 'BODY' },
    getElementById(id) {
      assert.ok(htmlIds.has(id), `app.js referenced missing HTML id="${id}"`);
      return elements.get(id);
    },
    createElement: (tag) => createEl(tag),
    querySelectorAll(sel) {
      if (sel === '.tab-btn') return tabs;
      if (sel === '.view') return views;
      return [];
    },
    addEventListener: (type, fn) => docListeners.add(type, fn),
    removeEventListener: (type, fn) => docListeners.remove(type, fn),
    listenerCount: (type) => docListeners.count(type),
    dispatch(type, evt = {}) {
      docListeners.dispatch({ preventDefault() {}, ...evt }, type);
    },
  };

  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
  };

  const voiceListeners = makeListenerRegistry();
  const speechSynthesis =
    voicesMode === 'event-target'
      ? {
          getVoices: () => [],
          cancel() {},
          addEventListener: (type, fn) => voiceListeners.add(type, fn),
          removeEventListener: (type, fn) => voiceListeners.remove(type, fn),
          listenerCount: (type) => voiceListeners.count(type),
        }
      : {
          getVoices: () => [],
          cancel() {},
          onvoiceschanged: initialOnVoicesChanged,
        };

  const swRegistrations = [];
  let printCount = 0;

  globalThis.document = document;
  globalThis.localStorage = localStorage;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      serviceWorker: {
        register: (url) => {
          swRegistrations.push(url);
          return Promise.resolve();
        },
      },
    },
  });
  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    speechSynthesis,
    print: () => { printCount += 1; },
  };
  globalThis.requestAnimationFrame = () => {};

  const totalElementListeners = () => {
    let total = 0;
    for (const el of elements.values()) total += el.listenerCount();
    for (const tab of tabs) total += tab.listenerCount();
    return total;
  };

  return {
    el: (id) => elements.get(id),
    tabs,
    document,
    storage,
    speechSynthesis,
    voiceListenerCount: () => voiceListeners.count('voiceschanged'),
    totalElementListeners,
    swRegistrations,
    getPrintCount: () => printCount,
  };
}

function makeDeferredIndexedDb() {
  const pendingGets = [];
  let stored = null;
  return {
    pendingGets,
    open() {
      const req = { result: undefined, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        req.result = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          close() {},
          transaction() {
            const tx = {
              oncomplete: null,
              onerror: null,
              objectStore() {
                return {
                  put(val) {
                    stored = val;
                    queueMicrotask(() => tx.oncomplete?.());
                  },
                  delete() {
                    stored = null;
                    queueMicrotask(() => tx.oncomplete?.());
                  },
                  get() {
                    const getReq = { result: undefined, onsuccess: null, onerror: null };
                    pendingGets.push((value = stored) => {
                      getReq.result = value;
                      getReq.onsuccess?.();
                    });
                    return getReq;
                  },
                };
              },
            };
            return tx;
          },
        };
        req.onsuccess?.();
      });
      return req;
    },
  };
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(rootDir, rel);
      if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function launchChromeCdp(chromePath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ara-bingo-cdp-'));
  const proc = spawn(
    chromePath,
    ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error(`Timed out launching Chrome: ${buf}`)), 10000);
    proc.stderr.on('data', (chunk) => {
      buf += chunk.toString();
      const match = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${buf}`));
    });
  });

  const port = new URL(wsUrl).port;
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  assert.ok(pageTarget?.webSocketDebuggerUrl, 'expected a CDP page target');

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (msg) => {
    const data = JSON.parse(String(msg.data));
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(new Error(data.error.message));
      else resolve(data.result);
    } else if (data.method === 'Runtime.exceptionThrown') {
      errors.push(data.params.exceptionDetails?.exception?.description || data.params.exceptionDetails?.text || 'Uncaught exception');
    } else if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') {
      errors.push(data.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed');
    }
    return res.result?.value;
  };

  const close = async () => {
    try { ws.close(); } catch { /* ignore */ }
    if (proc.exitCode === null) {
      await new Promise((resolve) => {
        proc.once('exit', resolve);
        proc.kill('SIGKILL');
      });
    }
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };

  return { send, evaluate, errors, close };
}

describe('app.js integration', () => {
  const origDocument = globalThis.document;
  const origLocalStorage = globalThis.localStorage;
  const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origWindow = globalThis.window;
  const origRaf = globalThis.requestAnimationFrame;
  const origIdb = globalThis.indexedDB;
  let activeApp = null;

  afterEach(() => {
    activeApp?.destroy();
    activeApp = null;
    if (origDocument === undefined) delete globalThis.document; else globalThis.document = origDocument;
    if (origLocalStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = origLocalStorage;
    if (origNavigatorDesc) Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
    if (origWindow === undefined) delete globalThis.window; else globalThis.window = origWindow;
    if (origRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = origRaf;
    if (origIdb === undefined) delete globalThis.indexedDB; else globalThis.indexedDB = origIdb;
  });

  it('does not auto-initialize on module import even when #call-next-btn exists', async () => {
    const env = makeFakeAppEnvironment();
    const mod = await import('./app.js?side-effect-check=1');
    assert.equal(typeof mod.initBingoApp, 'function');
    assert.equal(env.swRegistrations.length, 0);
    assert.equal(env.document.listenerCount(), 0);
    assert.equal(env.totalElementListeners(), 0);
    assert.equal(env.voiceListenerCount(), 0);
  });

  it('boots cleanly, calls balls, hides stale claim banner on Undo, confirms mode switches, and prints cards', async () => {
    const env = makeFakeAppEnvironment();
    activeApp = initBingoApp();

    assert.ok(env.swRegistrations.includes('./sw.js'));
    assert.equal(env.el('stat-called').textContent, '0 / 90');

    env.el('call-next-btn').click();
    assert.equal(env.el('stat-called').textContent, '1 / 90');
    const firstBall = Number(env.el('current-ball-number').textContent);
    assert.ok(firstBall >= 1 && firstBall <= 90);

    // Verify claim succeeds, then Undo immediately hides stale claim UI (regression test)
    env.el('claim-numbers-input').value = String(firstBall);
    env.el('verify-claim-btn').click();
    assert.equal(env.el('claim-result').hidden, false);
    assert.equal(env.el('winner-form').hidden, false);

    env.el('undo-btn').click();
    assert.equal(env.el('stat-called').textContent, '0 / 90');
    assert.equal(env.el('claim-result').hidden, true);
    assert.equal(env.el('winner-form').hidden, true);

    env.document.dispatch('keydown', { code: 'Space' });
    assert.equal(env.el('stat-called').textContent, '1 / 90');
    const drawn = Number(env.el('current-ball-number').textContent);

    env.el('claim-numbers-input').value = String(drawn);
    env.el('verify-claim-btn').click();
    env.el('winner-name-input').value = 'Mum';
    env.el('winner-form').dispatch('submit');
    assert.equal(env.el('winners-count').textContent, '1');

    env.el('mode-pill').click();
    assert.equal(env.el('new-game-dialog').open, true);
    assert.equal(env.el('new-game-dialog-title').textContent, 'Switch to 75-Ball US?');
    env.el('cancel-new-game-btn').click();
    assert.equal(env.el('mode-pill').textContent, '90-Ball UK');

    env.el('mode-pill').click();
    env.el('confirm-new-game-btn').click();
    assert.equal(env.el('mode-pill').textContent, '75-Ball US');
    assert.equal(env.el('winners-count').textContent, '1');

    env.el('clear-winners-btn').click();
    assert.equal(env.el('winners-count').textContent, '0');

    env.el('print-cards-btn').click();
    assert.equal(env.getPrintCount(), 1);
    assert.equal(env.el('print-sheet').children.length, 4);
  });

  it('prevents duplicate listeners, SW re-registration, leaked voiceschanged handlers, and stale async voice-pack loads', async () => {
    const db = makeDeferredIndexedDb();
    globalThis.indexedDB = db;

    const env = makeFakeAppEnvironment();
    const first = initBingoApp();
    assert.equal(env.swRegistrations.length, 1);
    assert.equal(env.voiceListenerCount(), 1);
    const activeListeners = env.totalElementListeners();
    assert.ok(activeListeners > 0);

    // Calling initBingoApp() again replaces the previous instance cleanly without duplicating listeners
    activeApp = initBingoApp();
    assert.equal(env.swRegistrations.length, 1);
    assert.equal(env.voiceListenerCount(), 1);
    assert.equal(env.totalElementListeners(), activeListeners);
    assert.equal(env.document.listenerCount('keydown'), 1);

    // Old instance destroy() is idempotent and must not tear down the replacement instance
    first.destroy();
    assert.equal(env.totalElementListeners(), activeListeners);
    assert.equal(env.voiceListenerCount(), 1);

    env.el('call-next-btn').click();
    assert.equal(env.el('stat-called').textContent, '1 / 90');

    // Flush microtasks so both deferred IDB get() requests are queued, then destroy active instance
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(db.pendingGets.length, 2);
    const stalePack = { ep: 'bingo-caller', clips: {}, customLines: { 1: 'Stale Pack' }, clipCount: 0, lineCount: 1 };
    activeApp.destroy();
    activeApp = null;

    assert.equal(env.totalElementListeners(), 0);
    assert.equal(env.document.listenerCount(), 0);
    assert.equal(env.voiceListenerCount(), 0);

    // Resolving pending voice-pack promises after destroy() must not mutate DOM
    db.pendingGets[0](stalePack);
    db.pendingGets[1](stalePack);
    await new Promise((r) => setTimeout(r, 10));
    assert.doesNotMatch(env.el('voice-pack-status').textContent, /1 custom line/);

    // Same-instance race: importing a newer pack supersedes an in-flight initial load
    db.pendingGets.length = 0;
    activeApp = initBingoApp();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(db.pendingGets.length, 1);
    const packJson = JSON.stringify({
      ep: 'bingo-caller',
      scriptLines: [{ key: 'ball-7', text: 'Fresh Pack' }],
    });
    env.el('voice-pack-file').files = [{ text: async () => packJson }];
    env.el('voice-pack-file').dispatch('change');
    await new Promise((r) => setTimeout(r, 15));
    assert.match(env.el('voice-pack-status').textContent, /1 custom line/);
    db.pendingGets[0]({ ep: 'bingo-caller', clips: {}, customLines: { 1: 'Old', 2: 'Old2' }, clipCount: 0, lineCount: 2 });
    await new Promise((r) => setTimeout(r, 10));
    assert.match(env.el('voice-pack-status').textContent, /1 custom line/);
  });

  it('restores prior onvoiceschanged handler when addEventListener is unavailable and prevents stale wake-lock release hiding replacement badge', async () => {
    const priorHandler = () => {};
    const env = makeFakeAppEnvironment({ voicesMode: 'property', initialOnVoicesChanged: priorHandler });

    const releaseWaiters = [];
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        serviceWorker: { register: () => Promise.resolve() },
        wakeLock: {
          async request() {
            return {
              released: false,
              addEventListener() {},
              release() {
                return new Promise((resolve) => releaseWaiters.push(resolve));
              },
            };
          },
        },
      },
    });

    const first = initBingoApp();
    assert.notEqual(env.speechSynthesis.onvoiceschanged, priorHandler);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.el('wake-badge').hidden, false);

    // Replace instance; old sentinel release finishes late and must not hide replacement badge
    activeApp = initBingoApp();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.el('wake-badge').hidden, false);
    releaseWaiters.forEach((fn) => fn());
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.el('wake-badge').hidden, false);

    activeApp.destroy();
    activeApp = null;
    first.destroy();
    assert.equal(env.speechSynthesis.onvoiceschanged, priorHandler);
  });

  it('persists My Card dabs across app restarts and imports Voice Studio packs', async () => {
    const env = makeFakeAppEnvironment();
    activeApp = initBingoApp();

    const table = env.el('player-card-wrap').children[0];
    const firstRow = table.children[0].children[0];
    const firstNumBtn = firstRow.children.map((td) => td.children[0]).find((b) => !b.disabled);
    assert.ok(firstNumBtn);
    firstNumBtn.click();
    assert.match(env.el('card-progress-text').textContent, /^1\/15 dabbed/);

    activeApp.destroy();
    activeApp = initBingoApp();
    assert.match(env.el('card-progress-text').textContent, /^1\/15 dabbed/);
    assert.equal(env.swRegistrations.length, 1);

    const packJson = JSON.stringify({
      ep: 'bingo-caller',
      scriptLines: [{ key: 'ball-1', text: 'Custom Family Call 1' }],
    });
    env.el('voice-pack-file').files = [{ text: async () => packJson }];
    env.el('voice-pack-file').dispatch('change');
    await new Promise((r) => setTimeout(r, 15));
    assert.match(env.el('voice-pack-status').textContent, /1 custom line/);

    env.el('clear-voice-pack-btn').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(env.el('clear-voice-pack-btn').hidden, true);
  });
});

describe('real browser DOM smoke test', () => {
  it('runs index.html in headless Chrome with dialog, bubbling, single-init, re-init, and Undo checks', async (t) => {
    const chromePath = findChromeBinary();
    if (!chromePath) {
      t.skip('No Chrome/Chromium binary available for real DOM smoke test');
      return;
    }

    const { server, url } = await startStaticServer(APP_DIR);
    let cdp = null;
    try {
      cdp = await launchChromeCdp(chromePath);
      await cdp.send('Page.enable');
      await cdp.send('Runtime.enable');
      await cdp.send('Page.navigate', { url: `${url}/index.html` });

      await cdp.evaluate(`(async () => {
        const start = Date.now();
        while (!document.getElementById('stat-called') || document.getElementById('master-board').children.length === 0) {
          if (Date.now() - start > 5000) throw new Error('App did not initialize in time');
          await new Promise((r) => setTimeout(r, 25));
        }
      })()`);

      const result = await cdp.evaluate(`(async () => {
        let swRegisterCalls = 0;
        if (navigator.serviceWorker) {
          const origRegister = navigator.serviceWorker.register.bind(navigator.serviceWorker);
          navigator.serviceWorker.register = (...args) => { swRegisterCalls += 1; return origRegister(...args); };
        }

        // Importing a separate module query must NOT auto-init a second instance
        await import('./app.js?side-effect-check=1');

        const callBtn = document.getElementById('call-next-btn');
        callBtn.click();
        const afterFirstClick = document.getElementById('stat-called').textContent;
        const firstBall = document.getElementById('current-ball-number').textContent;

        // Re-importing the active module and calling initBingoApp() must replace, not stack listeners
        const mod = await import('./app.js');
        const reinit = mod.initBingoApp();
        // Clicking a nested child inside #call-next-btn must bubble up and trigger a single draw
        const nestedLabel = document.createElement('span');
        callBtn.appendChild(nestedLabel);
        nestedLabel.click();
        nestedLabel.remove();
        const afterReinitClick = document.getElementById('stat-called').textContent;
        const secondBall = document.getElementById('current-ball-number').textContent;

        // Verify tab switching and Undo hiding stale claim banner in real DOM
        document.querySelector('[data-tab="check"]').click();
        const checkHidden = document.getElementById('view-check').hidden;
        document.getElementById('claim-numbers-input').value = secondBall;
        document.getElementById('verify-claim-btn').click();
        const claimShown = !document.getElementById('claim-result').hidden && !document.getElementById('winner-form').hidden;
        document.getElementById('undo-btn').click();
        const claimHiddenAfterUndo = document.getElementById('claim-result').hidden && document.getElementById('winner-form').hidden;

        // Verify real <dialog> showModal(), cancel event, and confirm switch
        const dialog = document.getElementById('new-game-dialog');
        document.getElementById('mode-pill').click();
        const dialogOpened = dialog.open === true && dialog.matches(':modal');
        dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
        dialog.close();
        const stayed90 = document.getElementById('mode-pill').textContent;
        const settingResetTo90 = document.getElementById('setting-mode').value === '90';
        document.getElementById('mode-pill').click();
        document.getElementById('confirm-new-game-btn').click();
        const switchedTo75 = document.getElementById('mode-pill').textContent;

        // Verify destroy() stops button handlers cleanly
        reinit.destroy();
        callBtn.click();
        const afterDestroyClick = document.getElementById('stat-called').textContent;

        return {
          swRegisterCalls,
          afterFirstClick,
          firstBall,
          afterReinitClick,
          checkHidden,
          claimShown,
          claimHiddenAfterUndo,
          dialogOpened,
          stayed90,
          settingResetTo90,
          switchedTo75,
          afterDestroyClick,
        };
      })()`);

      assert.equal(result.afterFirstClick, '1 / 90');
      assert.equal(result.afterReinitClick, '2 / 90');
      assert.equal(result.swRegisterCalls, 0);
      assert.equal(result.checkHidden, false);
      assert.equal(result.claimShown, true);
      assert.equal(result.claimHiddenAfterUndo, true);
      assert.equal(result.dialogOpened, true);
      assert.equal(result.stayed90, '90-Ball UK');
      assert.equal(result.settingResetTo90, true);
      assert.equal(result.switchedTo75, '75-Ball US');
      assert.equal(result.afterDestroyClick, '0 / 75');
      assert.deepEqual(cdp.errors, []);
    } finally {
      await cdp?.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
