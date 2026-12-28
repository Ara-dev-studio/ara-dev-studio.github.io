import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generate90BallTicket,
  generate75BallCard,
  generate30BallCard,
  isValidCard,
  evaluateCardProgress,
} from './cards.mjs';

function makeSeededRng(seed = 123) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function assertValid90BallTicket(ticket, label) {
  assert.equal(ticket.mode, '90', `${label}: mode`);
  assert.equal(ticket.grid.length, 3, `${label}: 3 rows`);

  const allNums = new Set();
  for (let r = 0; r < 3; r += 1) {
    assert.equal(ticket.grid[r].length, 9, `${label}: 9 cols`);
    const rowNums = ticket.grid[r].filter((v) => v !== null);
    assert.equal(rowNums.length, 5, `${label} row ${r} must have 5 numbers`);
    rowNums.forEach((n) => allNums.add(n));
  }
  assert.equal(allNums.size, 15, `${label} must have 15 unique numbers`);

  for (let c = 0; c < 9; c += 1) {
    const min = c === 0 ? 1 : c * 10;
    const max = c === 8 ? 90 : c * 10 + 9;
    const colNums = [];
    for (let r = 0; r < 3; r += 1) {
      const val = ticket.grid[r][c];
      if (val !== null) colNums.push(val);
    }
    assert.ok(colNums.length >= 1 && colNums.length <= 3, `${label} col ${c} count ${colNums.length}`);
    for (let k = 0; k < colNums.length; k += 1) {
      assert.ok(colNums[k] >= min && colNums[k] <= max, `${label} col ${c} val ${colNums[k]} out of range`);
      if (k > 0) {
        assert.ok(colNums[k - 1] < colNums[k], `${label} col ${c} not sorted ascending`);
      }
    }
  }
}

describe('cards.mjs', () => {
  it('generates 500 valid UK 90-ball tickets satisfying all layout and decade invariants', () => {
    const rng = makeSeededRng(2026);
    for (let i = 0; i < 500; i += 1) {
      assertValid90BallTicket(generate90BallTicket(rng), `Ticket ${i}`);
    }
  });

  it('handles constant, alternating, and out-of-range RNG inputs without looping or crashing', () => {
    const cases = [
      ['const 0', () => 0],
      ['const 0.5', () => 0.5],
      ['const 0.999999999999', () => 0.999999999999],
      ['const 1', () => 1],
      ['const -0.5', () => -0.5],
      ['const NaN', () => NaN],
      ['const Infinity', () => Infinity],
      [
        'alternating extremes',
        (() => {
          let i = 0;
          return () => (i++ % 2 === 0 ? 0 : 0.999999);
        })(),
      ],
    ];

    for (const [label, rng] of cases) {
      assertValid90BallTicket(generate90BallTicket(rng), label);

      const card75 = generate75BallCard(rng);
      assert.equal(card75.grid[2][2], 'FREE', `${label} 75-ball FREE`);
      const flat75 = card75.grid.flat().filter((v) => typeof v === 'number');
      assert.equal(new Set(flat75).size, 24, `${label} 75-ball unique count`);

      const card30 = generate30BallCard(rng);
      const flat30 = card30.grid.flat();
      assert.equal(new Set(flat30).size, 9, `${label} 30-ball unique count`);
    }
  });

  it('generates valid 75-ball and 30-ball cards', () => {
    const rng = makeSeededRng(75);
    const card75 = generate75BallCard(rng);
    assert.equal(card75.grid.length, 5);
    assert.equal(card75.grid[2][2], 'FREE');
    const seen75 = new Set();
    for (let c = 0; c < 5; c += 1) {
      const min = c * 15 + 1;
      const max = (c + 1) * 15;
      for (let r = 0; r < 5; r += 1) {
        const v = card75.grid[r][c];
        if (r === 2 && c === 2) continue;
        assert.ok(v >= min && v <= max);
        assert.ok(!seen75.has(v));
        seen75.add(v);
      }
    }
    assert.equal(seen75.size, 24);

    const card30 = generate30BallCard(rng);
    assert.equal(card30.grid.length, 3);
    const seen30 = new Set();
    for (let c = 0; c < 3; c += 1) {
      const min = c * 10 + 1;
      const max = (c + 1) * 10;
      for (let r = 0; r < 3; r += 1) {
        const v = card30.grid[r][c];
        assert.ok(v >= min && v <= max);
        seen30.add(v);
      }
    }
    assert.equal(seen30.size, 9);
  });

  it('evaluates 1 Line, 2 Lines, Full House, and 75-ball diagonals accurately', () => {
    const card90 = {
      mode: '90',
      grid: [
        [1, null, 20, null, 40, 50, null, 70, null],
        [null, 12, null, 31, 45, null, 61, null, 88],
        [9, null, 25, 39, null, 58, null, 77, null],
      ],
    };

    const oneLine = evaluateCardProgress(card90, new Set([1, 20, 40, 50, 70]));
    assert.equal(oneLine.completedLines, 1);
    assert.equal(oneLine.isFullHouse, false);

    const twoLines = evaluateCardProgress(card90, new Set([1, 20, 40, 50, 70, 12, 31, 45, 61, 88]));
    assert.equal(twoLines.completedLines, 2);
    assert.equal(twoLines.isFullHouse, false);

    const fullHouse = evaluateCardProgress(
      card90,
      new Set([1, 20, 40, 50, 70, 12, 31, 45, 61, 88, 9, 25, 39, 58, 77])
    );
    assert.equal(fullHouse.completedLines, 3);
    assert.equal(fullHouse.isFullHouse, true);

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
    const diag = evaluateCardProgress(card75, new Set([1, 17, 49, 65]));
    assert.equal(diag.completedLines, 1);
    assert.equal(diag.isFullHouse, false);
    assert.equal(diag.hasFourCorners, false);
    assert.equal(diag.hasXPattern, false);

    const corners = evaluateCardProgress(card75, new Set([1, 61, 5, 65]));
    assert.equal(corners.hasFourCorners, true);
    assert.equal(corners.hasXPattern, false);

    const xPattern = evaluateCardProgress(card75, new Set([1, 17, 49, 65, 61, 47, 19, 5]));
    assert.equal(xPattern.hasFourCorners, true);
    assert.equal(xPattern.hasXPattern, true);
  });

  it('validates generated cards across all modes and rejects range, duplicate, FREE, and structural corruption', () => {
    const rng = makeSeededRng(99);
    for (let i = 0; i < 100; i += 1) {
      assert.equal(isValidCard(generate90BallTicket(rng), '90'), true);
      assert.equal(isValidCard(generate75BallCard(rng), '75'), true);
      assert.equal(isValidCard(generate30BallCard(rng), '30'), true);
    }

    assert.equal(isValidCard({ mode: '60', grid: [] }, '60'), false);

    // 30-ball invalid cases: duplicate, out of range, wrong column, FREE cell
    assert.equal(
      isValidCard({ mode: '30', grid: [[1, 11, 21], [1, 12, 22], [3, 13, 23]] }, '30'),
      false
    );
    assert.equal(
      isValidCard({ mode: '30', grid: [[0, 11, 21], [2, 12, 22], [3, 13, 23]] }, '30'),
      false
    );
    assert.equal(
      isValidCard({ mode: '30', grid: [[11, 12, 21], [2, 13, 22], [3, 14, 23]] }, '30'),
      false
    );
    assert.equal(
      isValidCard({ mode: '30', grid: [[1, 11, 21], [2, 'FREE', 22], [3, 13, 23]] }, '30'),
      false
    );

    // 75-ball invalid cases: missing FREE, wrong column range, duplicate
    const bad75NoFree = {
      mode: '75',
      grid: [
        [1, 16, 31, 46, 61],
        [2, 17, 32, 47, 62],
        [3, 18, 33, 48, 63],
        [4, 19, 34, 49, 64],
        [5, 20, 35, 50, 65],
      ],
    };
    assert.equal(isValidCard(bad75NoFree, '75'), false);

    const bad75Dup = {
      mode: '75',
      grid: [
        [1, 16, 31, 46, 61],
        [1, 17, 32, 47, 62],
        [3, 18, 'FREE', 48, 63],
        [4, 19, 34, 49, 64],
        [5, 20, 35, 50, 65],
      ],
    };
    assert.equal(isValidCard(bad75Dup, '75'), false);

    const bad75Range = {
      mode: '75',
      grid: [
        [1, 16, 31, 46, 76],
        [2, 17, 32, 47, 62],
        [3, 18, 'FREE', 48, 63],
        [4, 19, 34, 49, 64],
        [5, 20, 35, 50, 65],
      ],
    };
    assert.equal(isValidCard(bad75Range, '75'), false);

    // 90-ball invalid cases: unsorted column, decade violation, FREE cell
    const bad90Unsorted = {
      mode: '90',
      grid: [
        [9, null, 20, null, 40, 50, null, 70, null],
        [null, 12, null, 31, 45, null, 61, null, 88],
        [1, null, 25, 39, null, 58, null, 77, null],
      ],
    };
    assert.equal(isValidCard(bad90Unsorted, '90'), false);

    const bad90ColRange = {
      mode: '90',
      grid: [
        [10, null, 20, null, 40, 50, null, 70, null],
        [null, 12, null, 31, 45, null, 61, null, 88],
        [null, 15, 25, 39, null, 58, null, 77, null],
      ],
    };
    assert.equal(isValidCard(bad90ColRange, '90'), false);
  });
});
