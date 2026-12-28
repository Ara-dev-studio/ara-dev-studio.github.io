/**
 * Pure bingo card/ticket generators and progress evaluator for 90-ball, 75-ball, and 30-ball.
 */

import { randomIndex } from './rng.mjs';

function shuffle(arr, rng = Math.random) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1, rng);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sampleSorted(min, max, count, rng = Math.random) {
  const pool = [];
  for (let n = min; n <= max; n += 1) {
    pool.push(n);
  }
  return shuffle(pool, rng).slice(0, count).sort((a, b) => a - b);
}

/**
 * Generates an authentic UK 90-ball 3x9 ticket:
 * - 3 rows x 9 columns (`null` for blanks)
 * - Exactly 5 numbers per row (15 total)
 * - 1..3 numbers per column in decade ranges (1-9, 10-19, ..., 80-90)
 * - Column values sorted ascending top-to-bottom
 * @param {() => number} [rng]
 */
export function generate90BallTicket(rng = Math.random) {
  const colCounts = new Array(9).fill(1);
  for (let extra = 0; extra < 6; extra += 1) {
    const eligible = [];
    for (let c = 0; c < 9; c += 1) {
      if (colCounts[c] < 3) eligible.push(c);
    }
    const c = eligible[randomIndex(eligible.length, rng)];
    colCounts[c] += 1;
  }

  const grid = [
    new Array(9).fill(null),
    new Array(9).fill(null),
    new Array(9).fill(null),
  ];
  const rowCounts = [0, 0, 0];
  const colRows = Array.from({ length: 9 }, () => []);

  // Place 3-number columns first (all 3 rows).
  for (let c = 0; c < 9; c += 1) {
    if (colCounts[c] === 3) {
      colRows[c] = [0, 1, 2];
      rowCounts[0] += 1;
      rowCounts[1] += 1;
      rowCounts[2] += 1;
    }
  }

  // Place 2-number columns into the two rows with lowest counts.
  // Keeping max(rowCounts) - min(rowCounts) <= 1 guarantees every row stays <= 4
  // before 1-number columns are placed (since 2*n3 + n2 = 6 implies sum <= 12).
  for (let c = 0; c < 9; c += 1) {
    if (colCounts[c] === 2) {
      const order = shuffle([0, 1, 2], rng).sort((a, b) => rowCounts[a] - rowCounts[b]);
      const chosen = [order[0], order[1]].sort((a, b) => a - b);
      colRows[c] = chosen;
      rowCounts[chosen[0]] += 1;
      rowCounts[chosen[1]] += 1;
    }
  }

  // Place 1-number columns into rows still needing numbers (< 5).
  for (let c = 0; c < 9; c += 1) {
    if (colCounts[c] === 1) {
      const candidates = shuffle([0, 1, 2], rng).filter((r) => rowCounts[r] < 5);
      candidates.sort((a, b) => rowCounts[a] - rowCounts[b]);
      const chosen = candidates[0];
      if (chosen === undefined) {
        throw new Error(`Unable to place 90-ball column ${c}: all rows already have 5 numbers`);
      }
      colRows[c] = [chosen];
      rowCounts[chosen] += 1;
    }
  }

  // Populate sorted numbers per column.
  for (let c = 0; c < 9; c += 1) {
    const min = c === 0 ? 1 : c * 10;
    const max = c === 8 ? 90 : c * 10 + 9;
    const nums = sampleSorted(min, max, colCounts[c], rng);
    const rows = colRows[c];
    for (let i = 0; i < rows.length; i += 1) {
      grid[rows[i]][c] = nums[i];
    }
  }

  return { mode: '90', grid };
}

/**
 * Generates an authentic US 75-ball 5x5 card with a center FREE square.
 * @param {() => number} [rng]
 */
export function generate75BallCard(rng = Math.random) {
  const columns = [];
  for (let c = 0; c < 5; c += 1) {
    const min = c * 15 + 1;
    const max = (c + 1) * 15;
    const pool = [];
    for (let n = min; n <= max; n += 1) pool.push(n);
    columns.push(shuffle(pool, rng).slice(0, 5));
  }

  const grid = Array.from({ length: 5 }, (_, r) =>
    Array.from({ length: 5 }, (_, c) => (r === 2 && c === 2 ? 'FREE' : columns[c][r]))
  );

  return { mode: '75', grid };
}

/**
 * Generates a 30-ball speed bingo 3x3 card (1-10, 11-20, 21-30).
 * @param {() => number} [rng]
 */
export function generate30BallCard(rng = Math.random) {
  const columns = [
    shuffle(Array.from({ length: 10 }, (_, i) => i + 1), rng).slice(0, 3),
    shuffle(Array.from({ length: 10 }, (_, i) => i + 11), rng).slice(0, 3),
    shuffle(Array.from({ length: 10 }, (_, i) => i + 21), rng).slice(0, 3),
  ];

  const grid = Array.from({ length: 3 }, (_, r) =>
    Array.from({ length: 3 }, (_, c) => columns[c][r])
  );

  return { mode: '30', grid };
}

/**
 * Returns the inclusive numeric range `[min, max]` for a column index in the given mode.
 * @param {'90'|'75'|'30'} mode
 * @param {number} col
 * @returns {[number, number]}
 */
export function getColumnRange(mode, col) {
  if (mode === '90') {
    return [col === 0 ? 1 : col * 10, col === 8 ? 90 : col * 10 + 9];
  }
  if (mode === '75') {
    return [col * 15 + 1, (col + 1) * 15];
  }
  return [col * 10 + 1, (col + 1) * 10];
}

/**
 * Validates that a card matches all structural, range, and uniqueness invariants for `expectedMode`.
 * @param {unknown} card
 * @param {string} expectedMode
 * @returns {boolean}
 */
export function isValidCard(card, expectedMode) {
  if (expectedMode !== '90' && expectedMode !== '75' && expectedMode !== '30') return false;
  if (!card || typeof card !== 'object') return false;
  const { mode, grid } = /** @type {{ mode?: unknown, grid?: unknown }} */ (card);
  if (mode !== expectedMode) return false;

  const expectedRows = expectedMode === '75' ? 5 : 3;
  const expectedCols = expectedMode === '90' ? 9 : expectedMode === '75' ? 5 : 3;
  if (!Array.isArray(grid) || grid.length !== expectedRows) return false;

  const seen = new Set();
  for (let r = 0; r < expectedRows; r += 1) {
    const row = grid[r];
    if (!Array.isArray(row) || row.length !== expectedCols) return false;

    let rowCount = 0;
    for (let c = 0; c < expectedCols; c += 1) {
      const cell = row[c];
      if (expectedMode === '90') {
        if (cell === null) continue;
        if (typeof cell !== 'number' || !Number.isInteger(cell)) return false;
        const [min, max] = getColumnRange('90', c);
        if (cell < min || cell > max || seen.has(cell)) return false;
        seen.add(cell);
        rowCount += 1;
      } else if (expectedMode === '75') {
        if (r === 2 && c === 2) {
          if (cell !== 'FREE') return false;
          continue;
        }
        if (typeof cell !== 'number' || !Number.isInteger(cell)) return false;
        const [min, max] = getColumnRange('75', c);
        if (cell < min || cell > max || seen.has(cell)) return false;
        seen.add(cell);
      } else {
        if (typeof cell !== 'number' || !Number.isInteger(cell)) return false;
        const [min, max] = getColumnRange('30', c);
        if (cell < min || cell > max || seen.has(cell)) return false;
        seen.add(cell);
      }
    }

    if (expectedMode === '90' && rowCount !== 5) return false;
  }

  if (expectedMode === '90') {
    if (seen.size !== 15) return false;
    for (let c = 0; c < 9; c += 1) {
      let colCount = 0;
      let prev = -Infinity;
      for (let r = 0; r < 3; r += 1) {
        const val = grid[r][c];
        if (val !== null) {
          if (val <= prev) return false;
          prev = val;
          colCount += 1;
        }
      }
      if (colCount < 1 || colCount > 3) return false;
    }
    return true;
  }

  const expectedUnique = expectedMode === '75' ? 24 : 9;
  return seen.size === expectedUnique;
}

/**
 * Generates a card for the given mode.
 * @param {'90'|'75'|'30'} mode
 * @param {() => number} [rng]
 */
export function generateCardForMode(mode = '90', rng = Math.random) {
  if (mode === '75') return generate75BallCard(rng);
  if (mode === '30') return generate30BallCard(rng);
  return generate90BallTicket(rng);
}

/**
 * Evaluates how many lines and whether Full House is achieved for a dabbed set.
 * @param {{ mode: '90'|'75'|'30', grid: Array<Array<number|string|null>> }} card
 * @param {Set<number>} dabbedSet
 */
export function evaluateCardProgress(card, dabbedSet) {
  const { mode, grid } = card;
  const isMarked = (val) => val === 'FREE' || (typeof val === 'number' && dabbedSet.has(val));

  let dabbedCount = 0;
  let totalNumbers = 0;

  for (const row of grid) {
    for (const cell of row) {
      if (typeof cell === 'number') {
        totalNumbers += 1;
        if (dabbedSet.has(cell)) dabbedCount += 1;
      }
    }
  }

  let completedLines = 0;
  const totalLines = mode === '90' ? 3 : mode === '75' ? 12 : 8;

  // Check horizontal rows.
  for (const row of grid) {
    const cells = row.filter((c) => c !== null);
    if (cells.length > 0 && cells.every(isMarked)) {
      completedLines += 1;
    }
  }

  if (mode === '75' || mode === '30') {
    const size = grid.length;
    // Columns
    for (let c = 0; c < size; c += 1) {
      let all = true;
      for (let r = 0; r < size; r += 1) {
        if (!isMarked(grid[r][c])) {
          all = false;
          break;
        }
      }
      if (all) completedLines += 1;
    }
    // Main diagonal
    let diag1 = true;
    let diag2 = true;
    for (let i = 0; i < size; i += 1) {
      if (!isMarked(grid[i][i])) diag1 = false;
      if (!isMarked(grid[i][size - 1 - i])) diag2 = false;
    }
    if (diag1) completedLines += 1;
    if (diag2) completedLines += 1;
  }

  let hasFourCorners = false;
  let hasXPattern = false;
  if (mode === '75' && grid.length === 5) {
    hasFourCorners =
      isMarked(grid[0][0]) &&
      isMarked(grid[0][4]) &&
      isMarked(grid[4][0]) &&
      isMarked(grid[4][4]);
    let d1 = true;
    let d2 = true;
    for (let i = 0; i < 5; i += 1) {
      if (!isMarked(grid[i][i])) d1 = false;
      if (!isMarked(grid[i][4 - i])) d2 = false;
    }
    hasXPattern = d1 && d2;
  }

  return {
    mode,
    completedLines,
    totalLines,
    isFullHouse: totalNumbers > 0 && dabbedCount === totalNumbers,
    hasFourCorners,
    hasXPattern,
    dabbedCount,
    totalNumbers,
  };
}
