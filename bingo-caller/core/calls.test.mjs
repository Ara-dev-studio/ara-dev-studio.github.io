import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODES,
  UK_CALLS,
  getLetterFor75,
  formatBallLabel,
  getBallCallout,
  formatSpokenCall,
} from './calls.mjs';

describe('calls.mjs', () => {
  it('defines all 90 traditional UK calls as non-empty strings', () => {
    for (let n = 1; n <= 90; n += 1) {
      assert.equal(typeof UK_CALLS[n], 'string', `Missing UK call for ${n}`);
      assert.ok(UK_CALLS[n].trim().length > 0, `Empty UK call for ${n}`);
    }
    assert.equal(UK_CALLS[1], "Kelly's Eye");
    assert.equal(UK_CALLS[88], 'Two Fat Ladies');
    assert.equal(UK_CALLS[90], 'Top of the Shop');
  });

  it('maps 75-ball boundaries to B-I-N-G-O letters', () => {
    assert.equal(getLetterFor75(1), 'B');
    assert.equal(getLetterFor75(15), 'B');
    assert.equal(getLetterFor75(16), 'I');
    assert.equal(getLetterFor75(30), 'I');
    assert.equal(getLetterFor75(31), 'N');
    assert.equal(getLetterFor75(45), 'N');
    assert.equal(getLetterFor75(46), 'G');
    assert.equal(getLetterFor75(60), 'G');
    assert.equal(getLetterFor75(61), 'O');
    assert.equal(getLetterFor75(75), 'O');
    assert.throws(() => getLetterFor75(0), RangeError);
    assert.throws(() => getLetterFor75(76), RangeError);
  });

  it('formats ball labels and callouts per mode', () => {
    assert.equal(formatBallLabel(88, '90'), '88');
    assert.equal(formatBallLabel(52, '75'), 'G-52');
    assert.equal(formatBallLabel(12, '30'), '12');

    assert.equal(getBallCallout(11, '90'), 'Legs Eleven');
    assert.equal(getBallCallout(52, '75'), 'Under G');
    assert.equal(getBallCallout(12, '30'), 'Speed Ball 12');
  });

  it('formats spoken calls across modes and styles', () => {
    assert.equal(formatSpokenCall(88, '90', 'classic'), 'Two Fat Ladies, number 88');
    assert.equal(formatSpokenCall(88, '90', 'short'), 'Number 88');
    assert.equal(formatSpokenCall(88, '90', 'digits'), '8 and 8, 88');
    assert.equal(formatSpokenCall(7, '90', 'digits'), 'On its own, number 7');

    assert.equal(formatSpokenCall(52, '75', 'classic'), 'G, 52');
    assert.equal(formatSpokenCall(52, '75', 'digits'), 'G, 52, 5 and 2');
    assert.equal(formatSpokenCall(19, '30', 'short'), 'Number 19');
    assert.equal(formatSpokenCall(19, '30', 'digits'), '1 and 9, 19');

    assert.ok(MODES['90'].stages.includes('Full House'));
    assert.ok(MODES['75'].stages.includes('Four Corners'));
    assert.deepEqual(MODES['30'].stages, ['Full House']);
  });
});
