'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { getArt, artworkNames } = require('../bot-art');
assert.deepEqual([...artworkNames].sort(), ['catalog','numbers','stars','verify','welcome']);
const hashes = new Set();
for (const name of artworkNames) {
  const png = getArt(name);
  assert.ok(Buffer.isBuffer(png) && png.length > 5000, name + ' artwork must be a non-empty PNG');
  assert.deepEqual([...png.subarray(0,8)], [137,80,78,71,13,10,26,10], name + ' must have PNG signature');
  assert.equal(png.readUInt32BE(16), 960, name + ' width');
  assert.equal(png.readUInt32BE(20), 540, name + ' height');
  hashes.add(crypto.createHash('sha256').update(png).digest('hex'));
  assert.equal(getArt(name), png, name + ' should be cached');
}
assert.equal(hashes.size, artworkNames.length, 'each Veygram category must have distinct artwork');
assert.throws(() => getArt('unknown'), /Unknown Veygram artwork/);
console.log('Veygram first-party PNG artwork smoke test passed.');
