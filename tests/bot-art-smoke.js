'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getArt, artworkNames } = require('../bot-art');
const { getProductArt, getCoverArt } = require('../bot-product-art');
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
const jpgHashes = new Set();
for (const name of ['welcome','catalog','numbers','stars','verify','rules','promo']) {
  const encoded = fs.readFileSync(path.join(__dirname, '..', 'bot-art-assets', name + '.jpg.b64'), 'utf8').trim();
  const jpg = Buffer.from(encoded, 'base64');
  assert.ok(jpg.length > 4000, name + ' JPG artwork must be non-empty');
  assert.equal(jpg[0], 0xff, name + ' JPG start marker');
  assert.equal(jpg[1], 0xd8, name + ' JPG signature');
  assert.ok(jpg.includes(Buffer.from([0xff, 0xd9])), name + ' JPG end marker');
  jpgHashes.add(crypto.createHash('sha256').update(jpg).digest('hex'));
}
assert.equal(jpgHashes.size, 5, 'each Veygram section must have its own artwork');
async function verifyProductArt() {
  const cases = [
    ['anonymous_number','NUMBER_4'], ['anonymous_number','NUMBER_7'],
    ['profile_decoration','FAKE'], ['profile_decoration','SKAM'],
    ['profile_decoration','CHECK'], ['stars','STARS_1000']
  ];
  const hashes = new Set();
  for (const [type, code] of cases) {
    const png = await getProductArt(type, code);
    assert.ok(Buffer.isBuffer(png) && png.length > 10000, code + ' must render a high-resolution PNG');
    assert.deepEqual([...png.subarray(0,8)], [137,80,78,71,13,10,26,10], code + ' PNG signature');
    assert.equal(png.readUInt32BE(16), 1920, code + ' width');
    assert.equal(png.readUInt32BE(20), 1080, code + ' height');
    hashes.add(crypto.createHash('sha256').update(png).digest('hex'));
    assert.equal(await getProductArt(type, code), png, code + ' should use cached artwork');
  }
  assert.equal(hashes.size, cases.length, 'each product must have distinct artwork');
  const numberCover = await getCoverArt('numbers');
  assert.ok(numberCover.length > 10000, 'number category cover must render both 4- and 7-digit options');
  const coverNames=['welcome','catalog','numbers','stars','verify','rules','promo'];
  const coverHashes=new Set();
  for(const name of coverNames){const cover=await getCoverArt(name);coverHashes.add(crypto.createHash('sha256').update(cover).digest('hex'));}
  assert.equal(coverHashes.size,coverNames.length,'welcome, store, categories, rules and promo must all have unique cover art');
  assert.notDeepEqual(await getCoverArt('verify'),await getProductArt('profile_decoration','CHECK'),'verification category cover must differ from the checkmark product art');

  await assert.rejects(() => getProductArt('unknown','bad'), /Unknown Veygram product artwork/);
}
verifyProductArt().then(() => console.log('Veygram first-party PNG/JPG and vector product artwork smoke tests passed.'))
  .catch(error => { console.error(error); process.exitCode = 1; });
