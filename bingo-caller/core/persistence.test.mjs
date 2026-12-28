import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  serializePlayerCard,
  deserializePlayerCard,
  resolveShortcutAction,
} from './persistence.mjs';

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
  });

  it('round-trips player card and dabbed numbers while rejecting mismatched modes or corrupt JSON', () => {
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
});
