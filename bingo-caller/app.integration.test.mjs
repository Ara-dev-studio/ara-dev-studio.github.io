import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initBingoApp } from './app.js';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)));

function makeFakeAppEnvironment() {
  const html = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
  const htmlIds = new Set(Array.from(html.matchAll(/\sid="([^"]+)"/g), (m) => m[1]));

  const elements = new Map();
  const docListeners = new Map();
  const storage = new Map();

  const createEl = (tag, id = '') => {
    const classes = new Set();
    const listeners = new Map();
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
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, evt = {}) {
        const event = { preventDefault() {}, target: this, ...evt };
        for (const fn of [...(listeners.get(type) || [])]) fn(event);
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
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatch(type, evt = {}) {
      const event = { preventDefault() {}, ...evt };
      for (const fn of [...(docListeners.get(type) || [])]) fn(event);
    },
  };

  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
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
    print: () => { printCount += 1; },
  };
  globalThis.requestAnimationFrame = () => {};

  return {
    el: (id) => elements.get(id),
    tabs,
    document,
    storage,
    swRegistrations,
    getPrintCount: () => printCount,
  };
}

describe('app.js integration', () => {
  const origDocument = globalThis.document;
  const origLocalStorage = globalThis.localStorage;
  const origNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origWindow = globalThis.window;
  const origRaf = globalThis.requestAnimationFrame;
  let activeApp = null;

  afterEach(() => {
    activeApp?.destroy();
    activeApp = null;
    if (origDocument === undefined) delete globalThis.document; else globalThis.document = origDocument;
    if (origLocalStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = origLocalStorage;
    if (origNavigatorDesc) Object.defineProperty(globalThis, 'navigator', origNavigatorDesc);
    if (origWindow === undefined) delete globalThis.window; else globalThis.window = origWindow;
    if (origRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = origRaf;
  });

  it('boots cleanly, calls balls, hides stale claim banner on Undo, confirms mode switches, and prints cards', async () => {
    const env = makeFakeAppEnvironment();
    activeApp = initBingoApp();

    assert.ok(env.swRegistrations.includes('./sw.js'));
    assert.equal(env.el('stat-called').textContent, '0 / 90');

    // Draw a ball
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

    // Draw again via Space shortcut, record winner, then confirm mode switch preserves winners
    env.document.dispatch('keydown', { code: 'Space' });
    assert.equal(env.el('stat-called').textContent, '1 / 90');
    const drawn = Number(env.el('current-ball-number').textContent);

    env.el('claim-numbers-input').value = String(drawn);
    env.el('verify-claim-btn').click();
    env.el('winner-name-input').value = 'Mum';
    env.el('winner-form').dispatch('submit');
    assert.equal(env.el('winners-count').textContent, '1');

    // Mode pill opens confirmation dialog mid-game; Cancel keeps 90-Ball, Confirm switches to 75-Ball
    env.el('mode-pill').click();
    assert.equal(env.el('new-game-dialog').open, true);
    assert.equal(env.el('new-game-dialog-title').textContent, 'Switch to 75-Ball US?');
    env.el('cancel-new-game-btn').click();
    assert.equal(env.el('mode-pill').textContent, '90-Ball UK');

    env.el('mode-pill').click();
    env.el('confirm-new-game-btn').click();
    assert.equal(env.el('mode-pill').textContent, '75-Ball US');
    assert.equal(env.el('winners-count').textContent, '1');

    // Clear winners works
    env.el('clear-winners-btn').click();
    assert.equal(env.el('winners-count').textContent, '0');

    // Print 4 cards triggers window.print() and renders 4 cards
    env.el('print-cards-btn').click();
    assert.equal(env.getPrintCount(), 1);
    assert.equal(env.el('print-sheet').children.length, 4);
  });

  it('persists My Card dabs across app restarts and imports Voice Studio packs', async () => {
    const env = makeFakeAppEnvironment();
    activeApp = initBingoApp();

    // Dab the first numeric cell on My Card
    const table = env.el('player-card-wrap').children[0];
    const firstRow = table.children[0].children[0];
    const firstNumBtn = firstRow.children.map((td) => td.children[0]).find((b) => !b.disabled);
    assert.ok(firstNumBtn);
    firstNumBtn.click();
    assert.match(env.el('card-progress-text').textContent, /^1\/15 dabbed/);

    // Restart app and confirm dabbed count persisted
    activeApp.destroy();
    activeApp = initBingoApp();
    assert.match(env.el('card-progress-text').textContent, /^1\/15 dabbed/);

    // Import a Voice Studio pack via file input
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
