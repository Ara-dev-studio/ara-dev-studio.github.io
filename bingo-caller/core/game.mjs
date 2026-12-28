/**
 * Pure bingo game state machine: draw, undo, claim verification, winners, persistence.
 */

import { MODES, CALL_STYLES } from './calls.mjs';
import { randomIndex } from './rng.mjs';

function buildRange(min, max) {
  const out = [];
  for (let i = min; i <= max; i += 1) {
    out.push(i);
  }
  return out;
}

/**
 * Creates a fresh bingo game state.
 * @param {{ mode?: '90'|'75'|'30', callStyle?: 'classic'|'short'|'digits', stage?: string }} [opts]
 */
export function createGame({ mode = '90', callStyle = 'classic', stage } = {}) {
  const modeConfig = MODES[mode] || MODES['90'];
  const validStyle = Object.hasOwn(CALL_STYLES, callStyle) ? callStyle : 'classic';
  const defaultStage = modeConfig.stages.includes(stage) ? stage : modeConfig.stages[0];

  return {
    version: 1,
    mode: modeConfig.id,
    callStyle: validStyle,
    stage: defaultStage,
    called: [],
    remaining: buildRange(modeConfig.min, modeConfig.max),
    winners: [],
    startedAt: null,
    updatedAt: null,
  };
}

/**
 * Draws the next random ball from `remaining` without mutating `state`.
 * @param {ReturnType<typeof createGame>} state
 * @param {() => number} [rng]
 * @param {number} [now]
 */
export function drawNextBall(state, rng = Math.random, now = Date.now()) {
  if (!state.remaining.length) {
    return { state, ball: null };
  }
  const idx = randomIndex(state.remaining.length, rng);
  const ball = state.remaining[idx];
  const remaining = state.remaining.slice(0, idx).concat(state.remaining.slice(idx + 1));
  const called = state.called.concat(ball);

  return {
    ball,
    state: {
      ...state,
      called,
      remaining,
      startedAt: state.startedAt ?? now,
      updatedAt: now,
    },
  };
}

/**
 * Undoes the most recently called ball, returning it to `remaining` in sorted order.
 * @param {ReturnType<typeof createGame>} state
 * @param {number} [now]
 */
export function undoLastBall(state, now = Date.now()) {
  if (!state.called.length) {
    return { state, undone: null };
  }
  const undone = state.called[state.called.length - 1];
  const called = state.called.slice(0, -1);
  const remaining = state.remaining.concat(undone).sort((a, b) => a - b);

  return {
    undone,
    state: {
      ...state,
      called,
      remaining,
      updatedAt: now,
    },
  };
}

/**
 * Parses space/comma/newline-separated numbers from user input.
 * @param {string} rawText
 * @returns {{ numbers: number[], invalidTokens: string[] }}
 */
export function parseClaimNumbers(rawText) {
  const tokens = String(rawText || '')
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);

  const numbers = [];
  const invalidTokens = [];

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      numbers.push(Number(token));
    } else {
      invalidTokens.push(token);
    }
  }

  return { numbers, invalidTokens };
}

/**
 * Verifies a player's claimed numbers against `state.called`.
 * @param {ReturnType<typeof createGame>} state
 * @param {string | number[]} rawInput
 */
export function verifyClaim(state, rawInput) {
  const modeConfig = MODES[state.mode] || MODES['90'];
  let numbers = [];
  let invalidTokens = [];

  if (Array.isArray(rawInput)) {
    numbers = rawInput.filter((n) => Number.isInteger(n));
  } else {
    const parsed = parseClaimNumbers(rawInput);
    numbers = parsed.numbers;
    invalidTokens = parsed.invalidTokens;
  }

  const uniqueNumbers = Array.from(new Set(numbers));
  const calledSet = new Set(state.called);
  const matched = [];
  const missing = [];
  const outOfRange = [];

  for (const n of uniqueNumbers) {
    if (n < modeConfig.min || n > modeConfig.max) {
      outOfRange.push(n);
    } else if (calledSet.has(n)) {
      matched.push(n);
    } else {
      missing.push(n);
    }
  }

  const valid =
    uniqueNumbers.length > 0 &&
    invalidTokens.length === 0 &&
    outOfRange.length === 0 &&
    missing.length === 0;

  return {
    valid,
    uniqueNumbers,
    matched,
    missing,
    outOfRange,
    invalidTokens,
  };
}

/**
 * Appends a verified winner to the session winners list.
 * @param {ReturnType<typeof createGame>} state
 * @param {{ player: string, prize?: string, numbers?: number[] }} entry
 * @param {number} [now]
 */
export function recordWinner(state, { player, prize, numbers = [] }, now = Date.now()) {
  const cleanPlayer = String(player || '').trim() || 'Family Winner';
  const cleanPrize = String(prize || '').trim() || state.stage;

  const winner = {
    id: `${now}-${state.winners.length + 1}`,
    player: cleanPlayer,
    prize: cleanPrize,
    numbers: numbers.slice(),
    calledCount: state.called.length,
    mode: state.mode,
    timestamp: now,
  };

  return {
    ...state,
    winners: [winner, ...state.winners],
    updatedAt: now,
  };
}

export function setStage(state, stage) {
  const modeConfig = MODES[state.mode] || MODES['90'];
  if (!modeConfig.stages.includes(stage)) return state;
  return { ...state, stage };
}

export function setCallStyle(state, callStyle) {
  if (!Object.hasOwn(CALL_STYLES, callStyle)) return state;
  return { ...state, callStyle };
}

/**
 * Resets the board for a new game or mode switch while explicitly preserving session winners by default.
 * @param {ReturnType<typeof createGame>} state
 * @param {'90'|'75'|'30'} [nextMode]
 * @param {{ preserveWinners?: boolean }} [opts]
 */
export function resetGameState(state, nextMode = state.mode, { preserveWinners = true } = {}) {
  const next = createGame({ mode: nextMode, callStyle: state.callStyle });
  return {
    ...next,
    winners: preserveWinners && Array.isArray(state.winners) ? state.winners.slice() : [],
  };
}

export function serializeState(state) {
  return JSON.stringify(state);
}

/**
 * Restores persisted game state, returning `null` if invalid or corrupt.
 * @param {string | null | undefined} json
 */
export function deserializeState(json) {
  if (!json || typeof json !== 'string') return null;
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return null;
    const modeConfig = MODES[parsed.mode];
    if (!modeConfig) return null;
    if (!Array.isArray(parsed.called) || !Array.isArray(parsed.remaining)) return null;

    const allSet = new Set([...parsed.called, ...parsed.remaining]);
    const expectedCount = modeConfig.max - modeConfig.min + 1;
    if (allSet.size !== expectedCount) return null;
    if (parsed.called.length + parsed.remaining.length !== expectedCount) return null;

    for (const n of allSet) {
      if (!Number.isInteger(n) || n < modeConfig.min || n > modeConfig.max) return null;
    }

    const sanitizeWinners = (rawWinners) => {
      if (!Array.isArray(rawWinners)) return [];
      return rawWinners
        .filter((w) => w && typeof w === 'object' && typeof w.player === 'string')
        .map((w, idx) => ({
          id: typeof w.id === 'string' && w.id ? w.id : `restored-${idx}`,
          player: w.player.trim() || 'Family Winner',
          prize: typeof w.prize === 'string' && w.prize.trim() ? w.prize.trim() : modeConfig.stages[0],
          numbers: Array.isArray(w.numbers) ? w.numbers.filter((n) => Number.isInteger(n)) : [],
          calledCount: Number.isFinite(Number(w.calledCount)) ? Number(w.calledCount) : 0,
          mode: typeof w.mode === 'string' && MODES[w.mode] ? w.mode : modeConfig.id,
          timestamp: Number.isFinite(Number(w.timestamp)) ? Number(w.timestamp) : 0,
        }));
    };

    return {
      version: 1,
      mode: modeConfig.id,
      callStyle: Object.hasOwn(CALL_STYLES, parsed.callStyle) ? parsed.callStyle : 'classic',
      stage: modeConfig.stages.includes(parsed.stage) ? parsed.stage : modeConfig.stages[0],
      called: parsed.called.slice(),
      remaining: parsed.remaining.slice(),
      winners: sanitizeWinners(parsed.winners),
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : null,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : null,
    };
  } catch {
    return null;
  }
}
