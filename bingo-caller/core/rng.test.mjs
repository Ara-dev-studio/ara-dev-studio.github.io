import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomIndex } from './rng.mjs';

describe('rng.mjs', () => {
  it('throws RangeError for non-positive or non-integer lengths', () => {
    for (const bad of [0, -1, 1.5, NaN, Infinity, '5', null]) {
      assert.throws(() => randomIndex(bad), RangeError);
    }
  });

  it('maps valid unit-interval RNG outputs to [0, length - 1]', () => {
    assert.equal(randomIndex(1, () => 0.999), 0);
    assert.equal(randomIndex(10, () => 0), 0);
    assert.equal(randomIndex(10, () => 0.5), 5);
    assert.equal(randomIndex(10, () => 0.999999), 9);
  });

  it('clamps out-of-range and non-finite RNG values safely', () => {
    for (const adversarial of [-5, -0.001, 1, 1.0001, 42, NaN, Infinity, -Infinity]) {
      const idx = randomIndex(9, () => adversarial);
      assert.ok(Number.isInteger(idx) && idx >= 0 && idx < 9, `Out of bounds for ${adversarial}: ${idx}`);
    }
  });
});
