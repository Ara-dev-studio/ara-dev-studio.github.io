/**
 * Bounded RNG index helper shared by pure core modules.
 */

/**
 * Returns an integer index in `[0, length - 1]` for any RNG return value.
 * Clamps out-of-range and non-finite outputs so callers never hang or read out of bounds.
 * @param {number} length
 * @param {() => number} [rng]
 * @returns {number}
 */
export function randomIndex(length, rng = Math.random) {
  if (!Number.isInteger(length) || length <= 0) {
    throw new RangeError(`Expected positive integer length, got ${length}`);
  }
  const raw = Number(rng());
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  if (raw >= 1) return length - 1;
  return Math.min(length - 1, Math.floor(raw * length));
}
