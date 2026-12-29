import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  STORAGE_KEY,
  CARD_KEY,
  sanitizeSettings,
  serializePlayerCard,
  deserializePlayerCard,
  resolveShortcutAction,
  loadSettingsFromStorage,
  saveSettingsToStorage,
  loadGameFromStorage,
  saveGameToStorage,
  loadCardFromStorage,
  saveCardToStorage,
} from './persistence.mjs';
import { createGame } from './game.mjs';

describe('persistence.mjs', () => {
  it('sanitizes settings with type checks and range clamping', () => {
    assert.deepEqual(sanitizeSettings(null), DEFAULT_SETTINGS);
    const cleaned = sanitizeSettings({
      voiceEnabled: 'yes',
      soundEnabled: false,
      wakeLockEnabled: 1,
      useVoicePack: false,
      voiceURI: 123,
      voiceRate: 99,
      autoPaceSec: 0,
    });
    assert.equal(cleaned.voiceEnabled, true);
    assert.equal(cleaned.soundEnabled, false);
    assert.equal(cleaned.wakeLockEnabled, true);
    assert.equal(cleaned.useVoicePack, false);
    assert.equal(cleaned.voiceURI, '');
    assert.equal(cleaned.voiceRate, 1.4);
    assert.equal(cleaned.autoPaceSec, 2);

    const nullish = sanitizeSettings({ voiceRate: null, autoPaceSec: '' });
    assert.equal(nullish.voiceRate, DEFAULT_SETTINGS.voiceRate);
    assert.equal(nullish.autoPaceSec, DEFAULT_SETTINGS.autoPaceSec);
  });

  it('round-trips player card and dabbed numbers while rejecting mismatched, duplicate, or out-of-range cards', () => {
    const card = {
      mode: '30',
      grid: [
        [1, 11, 21],
        [2, 12, 22],
        [3, 13, 23],
      ],
    };
    const json = serializePlayerCard(card, new Set([1, 22, 999]));
    const restored = deserializePlayerCard(json, '30');
    assert.ok(restored);
    assert.deepEqual(restored.card, card);
    assert.deepEqual(Array.from(restored.dabbedSet), [1, 22]);

    assert.equal(deserializePlayerCard(json, '90'), null);
    assert.equal(deserializePlayerCard('{bad', '30'), null);
    assert.equal(
      deserializePlayerCard(
        JSON.stringify({ mode: '30', grid: [[1, 11, 21], [1, 12, 22], [3, 13, 23]], dabbed: [1] }),
        '30'
      ),
      null
    );
    assert.equal(
      deserializePlayerCard(
        JSON.stringify({ mode: '30', grid: [[0, 11, 21], [2, 12, 22], [3, 13, 31]], dabbed: [] }),
        '30'
      ),
      null
    );
    assert.equal(
      deserializePlayerCard(
        JSON.stringify({ mode: '30', grid: [[15, 11, 21], [2, 12, 22], [3, 13, 23]], dabbed: [] }),
        '30'
      ),
      null
    );
    assert.equal(
      deserializePlayerCard(
        JSON.stringify({ mode: '30', grid: [[1, 11, 21], [2, 'FREE', 22], [3, 13, 23]], dabbed: [] }),
        '30'
      ),
      null
    );
    assert.equal(deserializePlayerCard(JSON.stringify({ mode: '60', grid: [] }), '60'), null);
  });

  it('resolves keyboard shortcuts safely without hijacking modifiers, dialogs, or focused buttons', () => {
    assert.equal(resolveShortcutAction({ code: 'Space', activeTagName: 'BODY' }), 'call-next');
    assert.equal(resolveShortcutAction({ code: 'Enter', activeTagName: 'DIV' }), 'call-next');
    assert.equal(resolveShortcutAction({ code: 'Space', activeTagName: 'BUTTON' }), null);
    assert.equal(resolveShortcutAction({ code: 'Enter', activeTagName: 'A' }), null);

    assert.equal(resolveShortcutAction({ key: 'r', activeTagName: 'BODY' }), 'repeat');
    assert.equal(resolveShortcutAction({ key: 'z', activeTagName: 'BODY' }), 'undo');
    assert.equal(resolveShortcutAction({ key: 'r', metaKey: true }), null);
    assert.equal(resolveShortcutAction({ key: 'z', ctrlKey: true }), null);
    assert.equal(resolveShortcutAction({ key: 'r', callerViewHidden: true }), null);
    assert.equal(resolveShortcutAction({ code: 'Space', dialogOpen: true }), null);
    assert.equal(resolveShortcutAction({ key: 'z', activeTagName: 'INPUT' }), null);
  });

  describe('localStorage wrappers', () => {
    const origStorage = globalThis.localStorage;

    afterEach(() => {
      if (origStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = origStorage;
    });

    it('loads defaults on corrupt JSON and persists valid settings, game, and card', () => {
      const store = new Map();
      globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
      };

      store.set(SETTINGS_KEY, '{corrupt');
      store.set(STORAGE_KEY, '{corrupt');
      store.set(CARD_KEY, '{corrupt');
      assert.deepEqual(loadSettingsFromStorage(), DEFAULT_SETTINGS);
      assert.equal(loadGameFromStorage().mode, '90');
      assert.equal(loadCardFromStorage('90').card.mode, '90');

      const custom = { ...DEFAULT_SETTINGS, voiceRate: 1.2 };
      saveSettingsToStorage(custom);
      assert.equal(loadSettingsFromStorage().voiceRate, 1.2);

      const game = createGame({ mode: '75' });
      saveGameToStorage(game);
      assert.equal(loadGameFromStorage().mode, '75');

      const loadedCard = loadCardFromStorage('75');
      const num = loadedCard.card.grid[0][0];
      loadedCard.dabbedSet.add(num);
      saveCardToStorage(loadedCard.card, loadedCard.dabbedSet);
      assert.equal(loadCardFromStorage('75').dabbedSet.has(num), true);
    });

    it('swallows storage quota errors on save', () => {
      globalThis.localStorage = {
        getItem: () => null,
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      };
      assert.doesNotThrow(() => saveSettingsToStorage(DEFAULT_SETTINGS));
      assert.doesNotThrow(() => saveGameToStorage(createGame()));
      assert.doesNotThrow(() => saveCardToStorage({ mode: '30', grid: [[1, 11, 21], [2, 12, 22], [3, 13, 23]] }, new Set()));
    });
  });
});
