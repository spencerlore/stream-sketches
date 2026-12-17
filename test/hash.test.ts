import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hash, places } from '../src/hash.ts';

const hex = (h: readonly number[]) => h.map(n => n.toString(16).padStart(8, '0')).join(' ');

// SMHasher's own check for an implementation: hash 0 bytes, 1 byte, 2 bytes ... 255 bytes with a
// different seed each time, hash all the answers together, and compare with the published number.
test('gives the number SMHasher publishes for MurmurHash3 x86 128', () => {
  const key = Uint8Array.from({ length: 256 }, (_, i) => i);
  const all = new DataView(new ArrayBuffer(256 * 16));
  for (let n = 0; n < 256; n++) {
    hash(key.subarray(0, n), 256 - n).forEach((word, i) => all.setUint32(n * 16 + i * 4, word, true));
  }
  const last = new DataView(new ArrayBuffer(4));
  last.setUint32(0, hash(new Uint8Array(all.buffer))[0], true);
  assert.equal(last.getUint32(0, true), 0xb3ece62a);
});

test('single hashes', () => {
  assert.equal(hex(hash('')), '00000000 00000000 00000000 00000000');
  assert.equal(hex(hash('The quick brown fox jumps over the lazy dog')), '2f1583c3 ecee2c67 5d7bf66c e5e91d2c');
});

test('text is hashed as its UTF-8 bytes, whatever was hashed before it', () => {
  for (const text of ['a', 'café', 'λόγος', '🦉🦉🦉', 'x'.repeat(5000), 'abc']) {
    assert.deepEqual(hash(text), hash(new TextEncoder().encode(text)));
  }
});

test('places are in range and differ between rows, for short items too', () => {
  let alike = 0;
  for (let i = 0; i < 2000; i++) {
    const p = places(String(i), 4, 1000);
    assert.ok(p.every(x => x >= 0 && x < 1000));
    if (new Set(p).size === 1) alike++;
  }
  assert.ok(alike < 10, `${alike} items landed in the same column in every row`);
});

test('two items that share a place in some rows do not share them all', () => {
  let both = 0, all = 0;
  const first = places('first', 4, 64);
  for (let i = 0; i < 50000; i++) {
    const p = places(`other-${i}`, 4, 64), same = p.filter((x, row) => x === first[row]).length;
    if (same >= 2) both++;
    if (same === 4) all++;
  }
  // six pairs of rows, each shared by one item in 64 * 64
  assert.ok(both > 40 && both < 110, `${both}`);
  assert.ok(all <= 1, `${all}`);
});
