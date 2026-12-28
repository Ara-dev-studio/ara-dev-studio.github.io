/**
 * Settings sanitization, player-card persistence, and keyboard shortcut resolution.
 */

export const DEFAULT_SETTINGS = Object.freeze({
  voiceEnabled: true,
  soundEnabled: true,
  wakeLockEnabled: true,
  useVoicePack: true,
  voiceURI: '',
  voiceRate: 0.98,
  autoPaceSec: 6,
});

function toBool(val, fallback) {
  return typeof val === 'boolean' ? val : fallback;
}

function clampFinite(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Validates and clamps persisted settings from localStorage.
 * @param {unknown} raw
 */
export function sanitizeSettings(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = /** @type {Record<string, unknown>} */ (raw);
  return {
    voiceEnabled: toBool(obj.voiceEnabled, DEFAULT_SETTINGS.voiceEnabled),
    soundEnabled: toBool(obj.soundEnabled, DEFAULT_SETTINGS.soundEnabled),
    wakeLockEnabled: toBool(obj.wakeLockEnabled, DEFAULT_SETTINGS.wakeLockEnabled),
    useVoicePack: toBool(obj.useVoicePack, DEFAULT_SETTINGS.useVoicePack),
    voiceURI: typeof obj.voiceURI === 'string' ? obj.voiceURI : DEFAULT_SETTINGS.voiceURI,
    voiceRate: clampFinite(obj.voiceRate, 0.65, 1.4, DEFAULT_SETTINGS.voiceRate),
    autoPaceSec: Math.round(clampFinite(obj.autoPaceSec, 2, 60, DEFAULT_SETTINGS.autoPaceSec)),
  };
}

/**
 * Serializes a player's active card and dabbed numbers.
 * @param {{ mode: string, grid: Array<Array<number|string|null>> }} card
 * @param {Set<number>} dabbedSet
 */
export function serializePlayerCard(card, dabbedSet) {
  return JSON.stringify({
    mode: card.mode,
    grid: card.grid,
    dabbed: Array.from(dabbedSet).filter((n) => Number.isInteger(n)),
  });
}

/**
 * Restores a persisted player card and dabbedSet if valid and matching `expectedMode`.
 * @param {string | null | undefined} json
 * @param {string} expectedMode
 */
export function deserializePlayerCard(json, expectedMode) {
  if (!json || typeof json !== 'string') return null;
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.mode !== expectedMode) return null;
    const expectedRows = expectedMode === '90' ? 3 : expectedMode === '75' ? 5 : 3;
    const expectedCols = expectedMode === '90' ? 9 : expectedMode === '75' ? 5 : 3;
    if (!Array.isArray(parsed.grid) || parsed.grid.length !== expectedRows) return null;

    const validNumbers = new Set();
    for (const row of parsed.grid) {
      if (!Array.isArray(row) || row.length !== expectedCols) return null;
      for (const cell of row) {
        if (cell === null || cell === 'FREE') continue;
        if (typeof cell !== 'number' || !Number.isInteger(cell)) return null;
        validNumbers.add(cell);
      }
    }

    const dabbed = Array.isArray(parsed.dabbed)
      ? parsed.dabbed.filter((n) => Number.isInteger(n) && validNumbers.has(n))
      : [];

    return {
      card: { mode: parsed.mode, grid: parsed.grid },
      dabbedSet: new Set(dabbed),
    };
  } catch {
    return null;
  }
}

import { createGame, serializeState, deserializeState } from './game.mjs';
import { generateCardForMode } from './cards.mjs';

export const STORAGE_KEY = 'ara-bingo-caller-v1';
export const SETTINGS_KEY = 'ara-bingo-settings-v1';
export const CARD_KEY = 'ara-bingo-card-v1';

export function loadSettingsFromStorage() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? sanitizeSettings(JSON.parse(raw)) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettingsToStorage(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadGameFromStorage() {
  try {
    return deserializeState(localStorage.getItem(STORAGE_KEY)) || createGame({ mode: '90' });
  } catch {
    return createGame({ mode: '90' });
  }
}

export function saveGameToStorage(state) {
  try {
    localStorage.setItem(STORAGE_KEY, serializeState(state));
  } catch {
    // Ignore storage quota errors.
  }
}

export function loadCardFromStorage(mode) {
  try {
    const restored = deserializePlayerCard(localStorage.getItem(CARD_KEY), mode);
    if (restored) return restored;
  } catch {
    // Ignore corrupt storage.
  }
  return { card: generateCardForMode(mode), dabbedSet: new Set() };
}

export function saveCardToStorage(card, dabbedSet) {
  try {
    localStorage.setItem(CARD_KEY, serializePlayerCard(card, dabbedSet));
  } catch {
    // Ignore storage quota errors.
  }
}

const TEXT_INPUT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);

/**
 * Resolves a global keydown event into a caller action or `null`.
 * @param {{ code?: string, key?: string, metaKey?: boolean, ctrlKey?: boolean, altKey?: boolean, repeat?: boolean, dialogOpen?: boolean, callerViewHidden?: boolean, activeTagName?: string }} evt
 * @returns {'call-next' | 'repeat' | 'undo' | null}
 */
export function resolveShortcutAction({
  code = '',
  key = '',
  metaKey = false,
  ctrlKey = false,
  altKey = false,
  repeat = false,
  dialogOpen = false,
  callerViewHidden = false,
  activeTagName = '',
} = {}) {
  if (metaKey || ctrlKey || altKey || repeat || dialogOpen || callerViewHidden) {
    return null;
  }
  const tag = String(activeTagName || '').toUpperCase();
  if (TEXT_INPUT_TAGS.has(tag)) return null;

  if (code === 'Space' || code === 'Enter') {
    if (INTERACTIVE_TAGS.has(tag)) return null;
    return 'call-next';
  }
  if (key === 'r' || key === 'R') return 'repeat';
  if (key === 'z' || key === 'Z') return 'undo';
  return null;
}
