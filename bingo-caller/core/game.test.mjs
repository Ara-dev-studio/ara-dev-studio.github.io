import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame,
  drawNextBall,
  undoLastBall,
  verifyClaim,
  recordWinner,
  setStage,
  setCallStyle,
  resetGameState,
  serializeState,
  deserializeState,
} from './game.mjs';

function makeSeededRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('game.mjs', () => {
  it('draws all balls uniquely without exhausting early across 90, 75, and 30 modes', () => {
    for (const [mode, total] of [
      ['90', 90],
      ['75', 75],
      ['30', 30],
    ]) {
      const rng = makeSeededRng(100 + total);
      let state = createGame({ mode });
      const seen = new Set();

      for (let i = 0; i < total; i += 1) {
        const res = drawNextBall(state, rng, 1000 + i);
        assert.ok(res.ball !== null, `Expected ball at step ${i}`);
        assert.ok(!seen.has(res.ball), `Duplicate ball ${res.ball}`);
        seen.add(res.ball);
        state = res.state;
      }

      assert.equal(seen.size, total);
      assert.equal(state.called.length, total);
      assert.equal(state.remaining.length, 0);

      const empty = drawNextBall(state, rng);
      assert.equal(empty.ball, null);
      assert.equal(empty.state, state);
    }
  });

  it('undoes the last ball and restores sorted remaining', () => {
    const rng = makeSeededRng(7);
    let state = createGame({ mode: '90' });
    const first = drawNextBall(state, rng, 10);
    state = first.state;
    const second = drawNextBall(state, rng, 20);
    state = second.state;

    assert.equal(state.called.length, 2);
    const undone = undoLastBall(state, 30);
    assert.equal(undone.undone, second.ball);
    assert.deepEqual(undone.state.called, [first.ball]);
    assert.equal(undone.state.remaining.length, 89);
    assert.ok(undone.state.remaining.includes(second.ball));
    for (let i = 1; i < undone.state.remaining.length; i += 1) {
      assert.ok(undone.state.remaining[i - 1] < undone.state.remaining[i]);
    }
  });

  it('verifies valid, missing, out-of-range, and empty claims', () => {
    let state = createGame({ mode: '90' });
    state = {
      ...state,
      called: [7, 22, 45, 88],
      remaining: state.remaining.filter((n) => ![7, 22, 45, 88].includes(n)),
    };

    const ok = verifyClaim(state, '7, 22 88');
    assert.equal(ok.valid, true);
    assert.deepEqual(ok.matched, [7, 22, 88]);
    assert.deepEqual(ok.missing, []);

    const bogey = verifyClaim(state, '7, 22, 99, 13');
    assert.equal(bogey.valid, false);
    assert.deepEqual(bogey.matched, [7, 22]);
    assert.deepEqual(bogey.missing, [13]);
    assert.deepEqual(bogey.outOfRange, [99]);

    const empty = verifyClaim(state, '   ');
    assert.equal(empty.valid, false);

    const badToken = verifyClaim(state, '7, abc');
    assert.equal(badToken.valid, false);
    assert.deepEqual(badToken.invalidTokens, ['abc']);
  });

  it('records winners and round-trips state serialization safely', () => {
    const rng = makeSeededRng(12);
    let state = createGame({ mode: '75', callStyle: 'short' });
    state = drawNextBall(state, rng, 500).state;
    state = setStage(state, 'Four Corners');
    state = setCallStyle(state, 'digits');
    state = recordWinner(state, { player: 'Mum', prize: 'Four Corners', numbers: state.called }, 999);

    assert.equal(state.winners.length, 1);
    assert.equal(state.winners[0].player, 'Mum');
    assert.equal(state.winners[0].calledCount, 1);

    const raw = serializeState(state);
    const restored = deserializeState(raw);
    assert.deepEqual(restored, state);

    assert.equal(deserializeState('not json'), null);
    assert.equal(deserializeState('{"mode":"999"}'), null);
    assert.equal(deserializeState('{"mode":"30","called":[1],"remaining":[1]}'), null);

    // Sanitizes malformed winner entries without crashing
    const withBadWinner = JSON.parse(raw);
    withBadWinner.winners = [null, { player: 'Dad', prize: 'Full House', calledCount: 12, timestamp: 1000 }, { bad: true }];
    const sanitized = deserializeState(JSON.stringify(withBadWinner));
    assert.equal(sanitized?.winners.length, 1);
    assert.equal(sanitized?.winners[0].player, 'Dad');
  });

  it('clamps out-of-range and non-finite RNG values in drawNextBall', () => {
    const base = createGame({ mode: '30' });
    const neg = drawNextBall(base, () => -0.5, 100);
    assert.equal(neg.ball, 1);
    assert.equal(neg.state.called.length, 1);
    assert.equal(neg.state.remaining.length, 29);

    const nan = drawNextBall(base, () => NaN, 101);
    assert.equal(nan.ball, 1);
    assert.equal(nan.state.called.length, 1);
    assert.equal(nan.state.remaining.length, 29);

    const high = drawNextBall(base, () => 1, 102);
    assert.equal(high.ball, 30);
    assert.equal(high.state.called.length, 1);
    assert.equal(high.state.remaining.length, 29);
  });

  it('resets board cleanly while preserving session winners by default across same-mode and mode switches', () => {
    let state = createGame({ mode: '90', callStyle: 'digits' });
    state = drawNextBall(state, () => 0, 10).state;
    state = recordWinner(state, { player: 'Mum', prize: '1 Line', numbers: state.called }, 20);

    const sameMode = resetGameState(state);
    assert.equal(sameMode.mode, '90');
    assert.equal(sameMode.callStyle, 'digits');
    assert.equal(sameMode.called.length, 0);
    assert.equal(sameMode.remaining.length, 90);
    assert.deepEqual(sameMode.winners, state.winners);
    assert.notEqual(sameMode.winners, state.winners);

    const switchedMode = resetGameState(state, '75');
    assert.equal(switchedMode.mode, '75');
    assert.equal(switchedMode.callStyle, 'digits');
    assert.equal(switchedMode.called.length, 0);
    assert.equal(switchedMode.remaining.length, 75);
    assert.deepEqual(switchedMode.winners, state.winners);
    assert.equal(switchedMode.winners[0].mode, '90');

    const cleared = resetGameState(state, '90', { preserveWinners: false });
    assert.deepEqual(cleared.winners, []);
  });
});
