import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bloom, CountMin, HyperLogLog, Sketches, TopItems } from '../src/index.ts';

function randomFrom(seed: number) { // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A skewed stream: squaring and more pushes the picks towards the low numbers.
function stream(seed: number, length: number, kinds: number) {
  const r = randomFrom(seed);
  return Array.from({ length }, () => `k${Math.floor(r() ** 4 * kinds)}`);
}
const tally = (items: string[]) => {
  const m = new Map<string, number>();
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
  return m;
};
const small = () => new Sketches(new HyperLogLog(8), new TopItems(20, new CountMin(200, 4)), new Bloom(4000, 5));
const fill = <S extends { add(item: string): void }>(s: S, items: string[]) => { for (const i of items) s.add(i); return s; };

test('HyperLogLog: distinct counts are within four standard errors, from nothing to 300,000', () => {
  for (const p of [8, 12, 14]) {
    for (const n of [0, 1, 2, 10, 100, 1000, 5000, 20000, 70000, 300000]) {
      const h = new HyperLogLog(p);
      for (let i = 0; i < n; i++) h.add(`user-${i}`);
      const off = Math.abs(h.count() - n);
      assert.ok(off <= 4 * h.error * n, `p ${p}: ${h.count()} for ${n}`);
    }
  }
});

// 640 is 2.5 times the registers, where the estimator in the first paper changes over and runs high.
test('HyperLogLog: over many streams the error is the one it promises, and leans neither way', () => {
  for (const n of [20, 50, 256, 640, 800, 3000]) {
    let squares = 0, lean = 0;
    for (let t = 0; t < 400; t++) {
      const h = new HyperLogLog(8);
      for (let i = 0; i < n; i++) h.add(`${t}/${i}`);
      const off = h.count() / n - 1;
      squares += off ** 2 / 400;
      lean += off / 400;
    }
    assert.ok(Math.sqrt(squares) < 1.15 * new HyperLogLog(8).error, `${Math.sqrt(squares)} at ${n}`);
    assert.ok(Math.abs(lean) < 0.012, `${lean} at ${n}`);
  }
});

test('HyperLogLog: short streams are close to exact', () => {
  const h = new HyperLogLog(14);
  assert.equal(h.count(), 0);
  for (let i = 1; i <= 20; i++) { h.add(`v${i}`); assert.equal(Math.round(h.count()), i); }
});

test('HyperLogLog: adding an item again changes nothing', () => {
  const items = stream(3, 5000, 900);
  assert.deepEqual(fill(new HyperLogLog(10), items), fill(new HyperLogLog(10), [...new Set(items)]));
});

test('HyperLogLog: a run of zeros carries on into the second word of the hash', () => {
  const h = new HyperLogLog(18);
  let longest = 0;
  for (let i = 0; i < 200000; i++) longest = Math.max(longest, h.place(String(i)).rank);
  assert.ok(longest > 14, `${longest}`); // 18 bits of register leave only 14 in the first word
});

test('Count-Min: never low, and rarely higher than the bound', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const items = stream(seed, 20000, 5000), truth = tally(items), c = CountMin.forError(0.01, 0.01);
    fill(c, items);
    let over = 0;
    for (const [item, n] of truth) {
      const guess = c.count(item);
      assert.ok(guess >= n, `${item}: ${guess} is under ${n}`);
      if (guess > n + 0.01 * items.length) over++;
    }
    assert.ok(over <= 0.01 * truth.size, `${over} of ${truth.size} over the bound`);
  }
});

test('Count-Min: refuses to count past what its counters hold', () => {
  const c = new CountMin(10, 2);
  c.add('a', 0xffffffff);
  assert.throws(() => c.add('a'), /4,294,967,295/);
  assert.equal(c.count('a'), 0xffffffff);
  assert.throws(() => c.add('a', -1), RangeError);
});

test('TopItems: finds the real top of a skewed stream', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const items = stream(seed, 30000, 8000), real = [...tally(items)].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const tenth = real[9][1], truth = tally(items);
    const got = fill(new TopItems(50, new CountMin(2000, 5)), items).top(10);
    assert.equal(got.length, 10);
    for (const { item, count } of got) assert.ok(truth.get(item)! >= tenth - 0.002 * items.length, `${item} ${count}`);
    assert.equal(got[0].item, real[0][0]);
  }
});

test('Bloom: never forgets an item, and is wrong about new ones as often as designed', () => {
  for (const [items, rate] of [[200, 0.1], [5000, 0.01], [20000, 0.001]]) {
    const b = Bloom.forItems(items, rate);
    for (let i = 0; i < items; i++) b.add(String(i));
    for (let i = 0; i < items; i++) assert.ok(b.has(String(i)));
    let wrong = 0;
    for (let i = 0; i < 100000; i++) if (b.has(String(1e6 + i))) wrong++;
    assert.ok(wrong / 100000 < rate * 1.5 && wrong / 100000 > rate / 2, `${wrong / 100000} for ${rate}`);
    assert.ok(Math.abs(b.falsePositives() / rate - 1) < 0.25, `${b.falsePositives()} for ${rate}`);
  }
  assert.equal(new Bloom().has('anything'), false);
});

test('a stream cut in parts and merged is the sketch of the whole', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const r = randomFrom(seed + 500), items = stream(seed, 3000, 800);
    const parts = Array.from({ length: 1 + Math.floor(r() * 5) }, small), whole = fill(small(), items);
    for (const i of items) parts[Math.floor(r() * parts.length)].add(i);
    const merged = parts.slice(1).reduce((a, b) => a.merge(b), parts[0]);
    assert.deepEqual(merged.distinct, whole.distinct);
    assert.deepEqual(merged.top.grid, whole.top.grid);
    assert.deepEqual(merged.seen, whole.seen);
    assert.deepEqual(merged.top.top(5), whole.top.top(5));
  }
});

test('bytes and back, and it carries on from there', () => {
  const items = stream(9, 4000, 1500), s = fill(small(), items.slice(0, 2000));
  s.add('naïve λ 🦉');
  const back = Sketches.fromBytes(s.toBytes());
  assert.deepEqual(back.toBytes(), s.toBytes());
  fill(s, items.slice(2000)); fill(back, items.slice(2000));
  assert.deepEqual(back.distinct, s.distinct);
  assert.deepEqual(back.seen, s.seen);
  assert.deepEqual(back.top.top(10), s.top.top(10));
});

test('bytes that are not a sketch, or not all of one, are refused', () => {
  const bytes = fill(small(), ['a', 'b']).toBytes();
  assert.throws(() => HyperLogLog.fromBytes(new Bloom(80, 2).toBytes()), /not a HLL1/);
  assert.throws(() => Sketches.fromBytes(new Uint8Array(2)), /cut short/);
  assert.throws(() => Sketches.fromBytes(bytes.subarray(0, bytes.length - 1)), /cut short/);
  assert.throws(() => Sketches.fromBytes(Uint8Array.from([...bytes, 0])), /more here/);
});

test('different shapes do not merge', () => {
  assert.throws(() => new HyperLogLog(10).merge(new HyperLogLog(11)), /cannot merge/);
  assert.throws(() => new CountMin(100, 4).merge(new CountMin(100, 5)), /cannot merge/);
  assert.throws(() => new CountMin(100, 4).merge(new CountMin(101, 4)), /cannot merge/);
  assert.throws(() => new Bloom(800, 4).merge(new Bloom(800, 5)), /cannot merge/);
});

test('sizes follow from the error asked for', () => {
  assert.equal(HyperLogLog.forError(0.01).p, 14);
  assert.equal(HyperLogLog.forError(0.05).p, 9);
  assert.ok(HyperLogLog.forError(0.05).error <= 0.05);
  const c = CountMin.forError(0.001, 0.01);
  assert.deepEqual([c.width, c.depth], [2719, 5]);
  const b = Bloom.forItems(100000, 0.01);
  assert.deepEqual([b.bits, b.hashes], [958512, 7]);
  for (const bad of [0, -1, NaN, 0.001]) assert.throws(() => HyperLogLog.forError(bad), RangeError);
  for (const bad of [0, 1, NaN]) assert.throws(() => CountMin.forError(bad), RangeError);
  assert.throws(() => Bloom.forItems(0), RangeError);
});
