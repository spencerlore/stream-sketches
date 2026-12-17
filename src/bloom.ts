import { Reader, Writer } from './bytes.ts';
import { places } from './hash.ts';

// Has this item been seen. Every item sets a few bits. If any of an item's bits is still clear it
// was never here. If they are all set it probably was, or others set them between them.
export class Bloom {
  readonly bits: number;
  readonly hashes: number;
  readonly field: Uint8Array;

  constructor(bits = 958512, hashes = 7) {
    if (!(Number.isInteger(bits) && Number.isInteger(hashes) && bits > 0 && hashes > 0)) throw new RangeError('bits and hashes have to be whole numbers above 0');
    this.bits = bits;
    this.hashes = hashes;
    this.field = new Uint8Array(Math.ceil(bits / 8));
  }

  // Sized so that once `items` different ones are in, a new one is taken for an old one this often.
  static forItems(items: number, falsePositives = 0.01) {
    if (!(items > 0 && falsePositives > 0 && falsePositives < 1)) throw new RangeError('items has to be above 0, and the false positive rate between 0 and 1');
    const bits = Math.ceil(-items * Math.log(falsePositives) / Math.LN2 ** 2 / 8) * 8;
    return new Bloom(bits, Math.max(1, Math.round(bits / items * Math.LN2)));
  }

  get size() { return this.field.length; }

  place(item: string) { return places(item, this.hashes, this.bits); }
  isSet(bit: number) { return (this.field[bit >> 3] >> (bit & 7) & 1) === 1; }

  add(item: string) { for (const bit of this.place(item)) this.field[bit >> 3] |= 1 << (bit & 7); }
  has(item: string) { return this.place(item).every(bit => this.isSet(bit)); }

  // The share of bits that are set, and how often a new item would find all of its own among them.
  fill() {
    let set = 0;
    for (let byte of this.field) for (; byte; byte &= byte - 1) set++;
    return set / this.bits;
  }
  falsePositives() { return this.fill() ** this.hashes; }

  merge(other: Bloom) {
    if (other.bits !== this.bits || other.hashes !== this.hashes) {
      throw new Error(`cannot merge a Bloom filter of ${other.bits} bits and ${other.hashes} hashes into one of ${this.bits} and ${this.hashes}`);
    }
    other.field.forEach((byte, i) => { this.field[i] |= byte; });
    return this;
  }

  toBytes() { return new Writer('BLM1').number(this.bits).number(this.hashes).bytes(this.field).done(); }

  static fromBytes(bytes: Uint8Array) {
    const r = new Reader(bytes, 'BLM1'), s = new Bloom(r.number(), r.number());
    s.field.set(r.bytes(s.field.length));
    r.end();
    return s;
  }
}
