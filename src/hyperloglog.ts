import { Reader, Writer } from './bytes.ts';
import { hash } from './hash.ts';

// How many different items. The first `p` bits of an item's hash pick a register, and the register
// keeps the longest run of zeros seen at the start of the bits after them.
export class HyperLogLog {
  readonly p: number;
  readonly registers: Uint8Array;

  constructor(p = 14) {
    if (!Number.isInteger(p) || p < 4 || p > 18) throw new RangeError('p has to be a whole number from 4 to 18');
    this.p = p;
    this.registers = new Uint8Array(2 ** p);
  }

  static forError(error: number) {
    const p = Math.max(4, Math.ceil(2 * Math.log2(1.04 / error)));
    if (!(p <= 18)) throw new RangeError('the distinct count can be held to 0.00204 at best');
    return new HyperLogLog(p);
  }

  // The standard error: about two answers in three are this close or closer.
  get error() { return 1.04 / Math.sqrt(this.registers.length); }
  get size() { return this.registers.length; }

  place(item: string) {
    const [h1, h2] = hash(item), rest = (h1 << this.p) >>> 0;
    const run = rest ? Math.clz32(rest) : 32 - this.p + Math.clz32(h2);
    return { register: h1 >>> (32 - this.p), rank: run + 1 };
  }

  add(item: string) {
    const { register, rank } = this.place(item);
    if (rank > this.registers[register]) this.registers[register] = rank;
  }

  // Ertl's estimator. The one in the first paper counts the empty registers while the stream is
  // short, then changes to another sum, and comes out over 2% high around the change. This is a
  // single sum at every length, with the empty registers given the weight they should have.
  count() {
    const m = this.registers.length, having = new Array<number>(66 - this.p).fill(0);
    for (const r of this.registers) having[r]++;
    let sum = 0;
    for (let rank = having.length - 1; rank > 0; rank--) sum = (sum + having[rank]) / 2;
    return m * m / (2 * Math.LN2 * (sum + m * weightOfEmpty(having[0] / m)));
  }

  merge(other: HyperLogLog) {
    if (other.p !== this.p) throw new Error(`cannot merge a HyperLogLog of 2^${other.p} registers into one of 2^${this.p}`);
    other.registers.forEach((r, i) => { if (r > this.registers[i]) this.registers[i] = r; });
    return this;
  }

  toBytes() { return new Writer('HLL1').number(this.p).bytes(this.registers).done(); }

  static fromBytes(bytes: Uint8Array) {
    const r = new Reader(bytes, 'HLL1'), s = new HyperLogLog(r.number());
    s.registers.set(r.bytes(s.registers.length));
    r.end();
    return s;
  }
}

// x + x^2 + 2x^4 + 4x^8 + ... until it stops moving. All empty weighs so much the count is 0.
function weightOfEmpty(x: number) {
  if (x === 1) return Infinity;
  let sum = x, before = -1;
  for (let y = 1; sum !== before; y *= 2) { before = sum; x *= x; sum += x * y; }
  return sum;
}
