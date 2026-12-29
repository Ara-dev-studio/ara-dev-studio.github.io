import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  launchConfetti,
  renderMasterBoard,
  buildCardTable,
  renderWinnersList,
  renderStageSelectors,
  renderCallerStage,
  renderVoicePackStatus,
  renderSettingsPanel,
  populateVoiceOptions,
  renderClaimResult,
  renderPrintSheet,
  renderPlayerCardPanel,
  openNewGameDialog,
  updateWakeLock,
  createWakeLockController,
  setAutoUiState,
} from './render.mjs';

function makeFakeDoc() {
  const makeEl = (tag) => {
    const classes = new Set();
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      children: [],
      className: '',
      textContent: '',
      _innerHTML: '',
      value: '',
      title: '',
      disabled: false,
      hidden: false,
      selected: false,
      checked: false,
      style: {},
      attributes: new Map(),
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        contains: (n) => classes.has(n),
      },
      set innerHTML(val) {
        this._innerHTML = String(val);
        if (val === '') this.children = [];
      },
      get innerHTML() {
        return this._innerHTML;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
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
      click() {
        for (const fn of listeners.get('click') || []) fn({ target: this });
      },
    };
    return el;
  };
  return { createElement: makeEl };
}

function makeSentinel({ released = false } = {}) {
  const listeners = new Map();
  const s = {
    released,
    releaseCalls: 0,
    listenerAdds: 0,
    addEventListener(type, fn) {
      s.listenerAdds += 1;
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    emitRelease() {
      s.released = true;
      const list = listeners.get('release') || [];
      listeners.delete('release');
      for (const fn of list) fn();
    },
    async release() {
      s.releaseCalls += 1;
      s.emitRelease();
    },
  };
  return s;
}

describe('render.mjs', () => {
  it('explains winner preservation and Clear button consistently for same-mode and mode-switch dialogs', () => {
    const titleEl = { textContent: '' };
    const msgEl = { textContent: '' };
    let shown = 0;
    const dialog = {
      showModal() {
        shown += 1;
      },
    };

    openNewGameDialog({ dialog, titleEl, msgEl, targetMode: '90', currentMode: '90' });
    assert.equal(shown, 1);
    assert.equal(titleEl.textContent, 'Start a New Bingo Game?');
    assert.match(msgEl.textContent, /Session winners stay saved/);
    assert.match(msgEl.textContent, /Clear in Check & Winners/);

    openNewGameDialog({ dialog, titleEl, msgEl, targetMode: '75', currentMode: '90' });
    assert.equal(shown, 2);
    assert.equal(titleEl.textContent, 'Switch to 75-Ball US?');
    assert.match(msgEl.textContent, /mode badge/);
    assert.match(msgEl.textContent, /Clear in Check & Winners/);
  });

  it('attaches release cleanup listener, avoids duplicates, and re-acquires after external release', async () => {
    const badge = { hidden: true };
    const issued = [];
    const releasedEvents = [];
    const nav = {
      wakeLock: {
        async request() {
          const s = makeSentinel();
          issued.push(s);
          return s;
        },
      },
    };
    const doc = { visibilityState: 'visible' };

    const first = await updateWakeLock({
      enabled: true,
      badge,
      currentSentinel: null,
      nav,
      doc,
      onRelease: (s) => releasedEvents.push(s),
    });
    assert.equal(first, issued[0]);
    assert.equal(badge.hidden, false);
    assert.equal(first.listenerAdds, 1);

    // Reusing an active sentinel does not attach a second listener
    const reused = await updateWakeLock({
      enabled: true,
      badge,
      currentSentinel: first,
      nav,
      doc,
      onRelease: (s) => releasedEvents.push(s),
    });
    assert.equal(reused, first);
    assert.equal(first.listenerAdds, 1);

    // External release clears badge and triggers onRelease callback
    first.emitRelease();
    assert.equal(badge.hidden, true);
    assert.deepEqual(releasedEvents, [first]);

    // Passing a released sentinel acquires a fresh one instead of reusing the dead sentinel
    const second = await updateWakeLock({
      enabled: true,
      badge,
      currentSentinel: first,
      nav,
      doc,
      onRelease: (s) => releasedEvents.push(s),
    });
    assert.equal(second, issued[1]);
    assert.notEqual(second, first);
    assert.equal(badge.hidden, false);

    // Returning false from onRelease keeps badge visible when a stale sentinel finishes releasing
    const third = await updateWakeLock({
      enabled: true,
      badge,
      currentSentinel: null,
      nav,
      doc,
      onRelease: () => false,
    });
    assert.equal(badge.hidden, false);
    third.emitRelease();
    assert.equal(badge.hidden, false);
  });

  it('handles already-released sentinels, missing wakeLock API, and disabled toggles safely', async () => {
    const badge = { hidden: false };
    const dead = makeSentinel({ released: true });
    const released = [];
    const resDead = await updateWakeLock({
      enabled: true,
      badge,
      currentSentinel: null,
      nav: { wakeLock: { async request() { return dead; } } },
      doc: { visibilityState: 'visible' },
      onRelease: (s) => released.push(s),
    });
    assert.equal(resDead, null);
    assert.equal(badge.hidden, true);
    assert.deepEqual(released, [dead]);

    badge.hidden = false;
    const resMissing = await updateWakeLock({
      enabled: true,
      badge,
      currentSentinel: null,
      nav: {},
      doc: { visibilityState: 'visible' },
    });
    assert.equal(resMissing, null);
    assert.equal(badge.hidden, true);
  });

  it('createWakeLockController prevents stale async acquisitions from leaking or overriding state', async () => {
    const badge = { hidden: true };
    let resolveFirst;
    let callCount = 0;
    const firstSentinel = makeSentinel();
    const nav = {
      wakeLock: {
        request() {
          callCount += 1;
          if (callCount === 1) {
            return new Promise((resolve) => {
              resolveFirst = resolve;
            });
          }
          return Promise.resolve(makeSentinel());
        },
      },
    };
    const doc = { visibilityState: 'visible' };
    const ctrl = createWakeLockController({ badge, nav, doc });

    const pendingEnable = ctrl.sync(true);
    await ctrl.sync(false);
    resolveFirst(firstSentinel);
    await pendingEnable;

    assert.equal(firstSentinel.releaseCalls, 1);
    assert.equal(ctrl.getSentinel(), null);
    assert.equal(badge.hidden, true);

    const active = await ctrl.sync(true);
    assert.ok(active);
    assert.equal(badge.hidden, false);
    active.emitRelease();
    assert.equal(ctrl.getSentinel(), null);
    assert.equal(badge.hidden, true);
  });

  describe('DOM renderers', () => {
    const origDocument = globalThis.document;
    const origWindow = globalThis.window;
    const origRaf = globalThis.requestAnimationFrame;

    afterEach(() => {
      if (origDocument === undefined) delete globalThis.document;
      else globalThis.document = origDocument;
      if (origWindow === undefined) delete globalThis.window;
      else globalThis.window = origWindow;
      if (origRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = origRaf;
    });

    it('escapes HTML and renders winners, claim results, and voice pack status safely', () => {
      const doc = makeFakeDoc();
      globalThis.document = doc;

      assert.equal(escapeHtml('<script>"x"&y</script>'), '&lt;script&gt;&quot;x&quot;&amp;y&lt;/script&gt;');

      const countEl = doc.createElement('span');
      const listEl = doc.createElement('ul');
      const clearBtn = doc.createElement('button');
      renderWinnersList({ countEl, listEl, clearBtn, winners: [] });
      assert.equal(countEl.textContent, '0');
      assert.equal(clearBtn.hidden, true);
      assert.equal(listEl.children.length, 1);

      renderWinnersList({
        countEl,
        listEl,
        clearBtn,
        winners: [{ player: '<Mum>', prize: '1 Line', calledCount: 15, timestamp: 1700000000000, mode: '90' }],
      });
      assert.equal(countEl.textContent, '1');
      assert.equal(clearBtn.hidden, false);
      assert.ok(listEl.children[0].innerHTML.includes('&lt;Mum&gt;'));

      const box = doc.createElement('div');
      const winnerForm = doc.createElement('form');
      assert.deepEqual(
        renderClaimResult({ box, winnerForm, res: { valid: true, matched: [1, 2], uniqueNumbers: [1, 2] } }),
        [1, 2]
      );
      assert.equal(winnerForm.hidden, false);
      assert.equal(box.className, 'claim-result valid');

      assert.deepEqual(
        renderClaimResult({
          box,
          winnerForm,
          res: { valid: false, uniqueNumbers: [], matched: [], missing: [9], outOfRange: [], invalidTokens: ['<x>'] },
        }),
        []
      );
      assert.equal(winnerForm.hidden, true);
      assert.ok(box.innerHTML.includes('&lt;x&gt;'));

      const statusEl = doc.createElement('p');
      const clearPackBtn = doc.createElement('button');
      const toggleEl = doc.createElement('input');
      renderVoicePackStatus({ statusEl, clearBtn: clearPackBtn, toggleEl, voicePack: { clipCount: 3, lineCount: 90 }, useVoicePack: true });
      assert.equal(clearPackBtn.hidden, false);
      assert.match(statusEl.textContent, /3 recorded voice clip/);
      renderVoicePackStatus({ statusEl, clearBtn: clearPackBtn, toggleEl, voicePack: null, useVoicePack: false });
      assert.equal(clearPackBtn.hidden, true);
      assert.equal(toggleEl.checked, false);
    });

    it('renders Master Board (90 & 75), Caller Stage, and customLines click hints', () => {
      const doc = makeFakeDoc();
      globalThis.document = doc;

      const board = doc.createElement('div');
      const hintEl = doc.createElement('span');
      renderMasterBoard({
        board,
        hintEl,
        state: { mode: '75', called: [1, 61] },
        customLines: { 61: 'Custom O-61' },
      });
      assert.equal(board.className, 'master-board mode-75');
      assert.equal(board.children.length, 80);
      const cell61 = board.children.find((c) => c.textContent === '61');
      assert.ok(cell61.classList.contains('latest'));
      cell61.click();
      assert.match(hintEl.textContent, /Custom O-61 \(Called\)/);

      const map = new Map([
        ['mode-pill', doc.createElement('button')],
        ['stat-called', doc.createElement('strong')],
        ['stat-remaining', doc.createElement('strong')],
        ['call-next-btn', doc.createElement('button')],
        ['undo-btn', doc.createElement('button')],
        ['repeat-btn', doc.createElement('button')],
        ['current-ball', doc.createElement('div')],
        ['current-ball-letter', doc.createElement('span')],
        ['current-ball-number', doc.createElement('span')],
        ['current-callout', doc.createElement('p')],
        ['recent-balls', doc.createElement('div')],
      ]);
      const el = (id) => map.get(id);
      renderCallerStage({ el, state: { mode: '75', called: [5, 61], remaining: [2] }, animateBall: false, customLines: { 61: 'Custom O-61' } });
      assert.equal(el('current-ball-letter').textContent, 'O');
      assert.equal(el('current-ball-number').textContent, '61');
      assert.equal(el('current-callout').textContent, 'Custom O-61');
      assert.equal(el('recent-balls').children.length, 1);
    });

    it('renders cards, print sheet, settings, stage selectors, auto UI, and confetti', () => {
      const doc = makeFakeDoc();
      globalThis.document = doc;
      globalThis.window = { innerWidth: 800, innerHeight: 600 };
      let rafCalls = 0;
      globalThis.requestAnimationFrame = (cb) => {
        if (++rafCalls <= 2 && typeof cb === 'function') cb();
      };

      const card75 = {
        mode: '75',
        grid: [
          [1, 16, 31, 46, 61],
          [2, 17, 32, 47, 62],
          [3, 18, 'FREE', 48, 63],
          [4, 19, 34, 49, 64],
          [5, 20, 35, 50, 65],
        ],
      };
      const wrap = doc.createElement('div');
      const progressEl = doc.createElement('p');
      const toggled = [];
      renderPlayerCardPanel({
        wrap,
        progressEl,
        playerCard: card75,
        dabbedSet: new Set([1, 61, 5, 65]),
        onToggle: (v) => toggled.push(v),
      });
      assert.match(progressEl.textContent, /Four Corners/);
      const firstBtn = wrap.children[0].children[1].children[0].children[0].children[0];
      firstBtn.click();
      assert.deepEqual(toggled, [1]);

      const sheet = doc.createElement('section');
      renderPrintSheet({ sheet, mode: '30' });
      assert.equal(sheet.children.length, 4);

      const stageSel = doc.createElement('select');
      const prizeSel = doc.createElement('select');
      renderStageSelectors({ stageSel, prizeSel, state: { mode: '90', stage: '2 Lines' } });
      assert.equal(stageSel.children.length, 3);
      assert.equal(stageSel.children[1].selected, true);

      const voiceSel = doc.createElement('select');
      populateVoiceOptions({ sel: voiceSel, voices: [{ voiceURI: 'v1', name: 'Daniel', lang: 'en-GB' }], selectedURI: 'v1' });
      assert.equal(voiceSel.children.length, 2);
      assert.equal(voiceSel.children[1].selected, true);

      const autoBtn = doc.createElement('button');
      const progressWrap = doc.createElement('div');
      const progressBar = doc.createElement('div');
      setAutoUiState({ btn: autoBtn, progressWrap, progressBar, running: true, pct: 50 });
      assert.equal(autoBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(progressWrap.hidden, false);
      assert.equal(progressBar.style.width, '50%');

      const settingsMap = new Map([
        ['setting-mode', doc.createElement('select')],
        ['setting-call-style', doc.createElement('select')],
        ['setting-voice-enabled', doc.createElement('input')],
        ['setting-sound-enabled', doc.createElement('input')],
        ['setting-wake-lock', doc.createElement('input')],
        ['setting-voice-rate', doc.createElement('input')],
        ['auto-pace-select', doc.createElement('select')],
        ['voice-toggle-btn', doc.createElement('button')],
        ['sound-toggle-btn', doc.createElement('button')],
        ['voice-pack-status', doc.createElement('p')],
        ['clear-voice-pack-btn', doc.createElement('button')],
        ['setting-use-voice-pack', doc.createElement('input')],
      ]);
      renderSettingsPanel({
        el: (id) => settingsMap.get(id),
        state: { mode: '90', callStyle: 'classic' },
        settings: { voiceEnabled: true, soundEnabled: false, wakeLockEnabled: true, voiceRate: 1, autoPaceSec: 6, useVoicePack: true },
        voicePack: null,
      });
      assert.equal(settingsMap.get('sound-toggle-btn').getAttribute('aria-pressed'), 'false');

      let cleared = 0;
      const canvas = {
        getContext: () => ({
          clearRect: () => { cleared += 1; },
          save() {},
          translate() {},
          rotate() {},
          fillRect() {},
          restore() {},
        }),
      };
      launchConfetti(canvas);
      assert.equal(cleared, 2);
    });
  });
});
