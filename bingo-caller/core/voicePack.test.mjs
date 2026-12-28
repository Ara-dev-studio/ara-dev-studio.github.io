import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseBallKey, parseStudioTakesPack, buildClipDataUrl } from './voicePack.mjs';

describe('voicePack.mjs', () => {
  it('parses ball keys 1..90 and rejects invalid keys', () => {
    assert.equal(parseBallKey('ball-1'), 1);
    assert.equal(parseBallKey('ball-90'), 90);
    assert.equal(parseBallKey('42'), 42);
    assert.equal(parseBallKey('BALL-7'), 7);

    assert.equal(parseBallKey('open'), null);
    assert.equal(parseBallKey('ball-0'), null);
    assert.equal(parseBallKey('ball-91'), null);
    assert.equal(parseBallKey(''), null);
  });

  it('parses ARA Voice Studio takes JSON and builds clip data URLs', () => {
    const raw = JSON.stringify({
      kind: 'quick-takes',
      ep: 'bingo-caller',
      recorded: '2026-12-28T09:00:00.000Z',
      mime: 'audio/webm',
      takes: {
        'ball-1': { audio: 'QUJDREVGR0hJSg==', text: "Grandad's lucky number 1" },
        '88': { audio: 'MTIzNDU2Nzg5MA==', mime: 'audio/mp4', text: 'Two Fat Ladies, 88!' },
        open: { audio: 'IGNORED_NON_BALL' },
      },
    });

    const pack = parseStudioTakesPack(raw);
    assert.equal(pack.ep, 'bingo-caller');
    assert.equal(pack.clipCount, 2);
    assert.equal(pack.lineCount, 2);
    assert.equal(pack.customLines[1], "Grandad's lucky number 1");
    assert.equal(pack.customLines[88], 'Two Fat Ladies, 88!');
    assert.equal(buildClipDataUrl(pack.clips[1]), 'data:audio/webm;base64,QUJDREVGR0hJSg==');
    assert.equal(buildClipDataUrl(pack.clips[88]), 'data:audio/mp4;base64,MTIzNDU2Nzg5MA==');
  });

  it('rejects invalid JSON or empty takes', () => {
    assert.throws(() => parseStudioTakesPack('not json'), /Invalid JSON/);
    assert.throws(() => parseStudioTakesPack('{"takes":{}}'), /No bingo number recordings/);
  });
});
