import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkLineRatchet, checkLocalAssetLinks, MAX_SOURCE_LINES } from './check.mjs';

describe('tools/check.mjs', () => {
  it('enforces the one-way line-count ratchet and 500-line ceiling', () => {
    assert.deepEqual(checkLineRatchet({ 'a.mjs': 100 }, { 'a.mjs': 100 }), []);
    assert.deepEqual(checkLineRatchet({ 'a.mjs': 90 }, { 'a.mjs': 100 }), []);

    const grew = checkLineRatchet({ 'a.mjs': 105 }, { 'a.mjs': 100 });
    assert.equal(grew.length, 1);
    assert.match(grew[0], /grew from 100 to 105/);

    const overCeiling = checkLineRatchet({ 'b.mjs': MAX_SOURCE_LINES + 1 }, {});
    assert.equal(overCeiling.length, 1);
    assert.match(overCeiling[0], /exceeds 500-line ceiling/);
  });

  it('detects missing local HTML asset links and ignores external URLs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ara-check-test-'));
    try {
      fs.mkdirSync(path.join(tmp, 'bingo-caller'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'styles.css'), '');
      fs.writeFileSync(path.join(tmp, 'index.html'), '<link rel="stylesheet" href="styles.css?v=2"><a href="https://example.com">x</a>');
      fs.writeFileSync(path.join(tmp, 'privacy.html'), '<a href="index.html">Home</a>');
      fs.writeFileSync(path.join(tmp, 'terms.html'), '<a href="index.html">Home</a>');
      fs.writeFileSync(path.join(tmp, 'bingo-caller', 'index.html'), '<script src="missing.js"></script>');

      const errs = checkLocalAssetLinks(tmp);
      assert.equal(errs.length, 1);
      assert.match(errs[0], /broken local reference "missing\.js"/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
