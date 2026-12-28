import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openNewGameDialog, updateWakeLock, createWakeLockController } from './render.mjs';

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
});
