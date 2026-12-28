/**
 * ARA Voice Studio pack parser & IndexedDB persistence for custom bingo voice clips and lines.
 */

const DB_NAME = 'ara-bingo-voice-packs';
const STORE_NAME = 'packs';
const ACTIVE_KEY = 'active';

/**
 * Parses a Voice Studio take key ("ball-88" or "88") into an integer 1..90, or null.
 * @param {string} key
 * @returns {number | null}
 */
export function parseBallKey(key) {
  const clean = String(key ?? '').trim().toLowerCase();
  const match = clean.match(/^(?:ball-)?(\d{1,2})$/);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isInteger(num) || num < 1 || num > 90) return null;
  return num;
}

/**
 * Builds a playable data URL from a stored clip entry.
 * @param {{ audio: string, mime?: string }} clip
 * @returns {string}
 */
export function buildClipDataUrl(clip) {
  if (!clip || typeof clip.audio !== 'string' || !clip.audio) return '';
  if (clip.audio.startsWith('data:')) return clip.audio;
  const mime = typeof clip.mime === 'string' && clip.mime.trim() ? clip.mime.trim() : 'audio/webm';
  return `data:${mime};base64,${clip.audio}`;
}

/**
 * Parses an exported ARA Voice Studio `bingo-caller-takes.json` file.
 * @param {string} jsonString
 */
export function parseStudioTakesPack(jsonString) {
  let parsed;
  try {
    parsed = JSON.parse(String(jsonString ?? ''));
  } catch {
    throw new Error('Invalid JSON file. Export bingo-caller-takes.json from ARA Voice Studio.');
  }

  const hasTakes = parsed && typeof parsed === 'object' && parsed.takes && typeof parsed.takes === 'object';
  const scriptArr = Array.isArray(parsed?.scriptLines)
    ? parsed.scriptLines
    : Array.isArray(parsed?.lines)
      ? parsed.lines
      : null;

  if (!parsed || typeof parsed !== 'object' || (!hasTakes && !scriptArr)) {
    throw new Error('Missing "takes" or "scriptLines". Expected an ARA Voice Studio JSON file.');
  }

  const defaultMime = typeof parsed.mime === 'string' && parsed.mime.trim() ? parsed.mime.trim() : 'audio/webm';
  const clips = {};
  const customLines = {};

  if (hasTakes) {
    for (const [key, entry] of Object.entries(parsed.takes)) {
      const num = parseBallKey(key);
      if (num === null || !entry || typeof entry !== 'object') continue;

      if (typeof entry.audio === 'string' && entry.audio.trim().length >= 8) {
        clips[num] = {
          audio: entry.audio.trim(),
          mime: typeof entry.mime === 'string' && entry.mime.trim() ? entry.mime.trim() : defaultMime,
        };
      }

      const lineText = typeof entry.text === 'string' ? entry.text.trim() : '';
      if (lineText) {
        customLines[num] = lineText;
      }
    }
  }

  if (scriptArr) {
    for (const item of scriptArr) {
      if (!item || typeof item !== 'object') continue;
      const num = parseBallKey(item.key);
      const lineText = typeof item.text === 'string' ? item.text.trim() : '';
      if (num !== null && lineText) {
        customLines[num] = lineText;
      }
    }
  }

  const clipCount = Object.keys(clips).length;
  const lineCount = Object.keys(customLines).length;
  if (clipCount === 0 && lineCount === 0) {
    throw new Error('No bingo number recordings (ball-1..ball-90) found in this file.');
  }

  return {
    ep: typeof parsed.ep === 'string' ? parsed.ep : 'bingo-caller',
    recordedAt: typeof parsed.recorded === 'string' ? parsed.recorded : new Date().toISOString(),
    clips,
    customLines,
    clipCount,
    lineCount,
  };
}

function openPackDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveVoicePackToDb(pack) {
  const db = await openPackDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(pack, ACTIVE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadVoicePackFromDb() {
  const db = await openPackDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
      req.onsuccess = () => {
        db.close();
        const res = req.result;
        if (res && typeof res === 'object' && res.clips && res.customLines) {
          resolve(res);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearVoicePackFromDb() {
  const db = await openPackDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}
