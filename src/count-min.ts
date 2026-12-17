import { Reader, Writer } from './bytes.ts';
import { places } from './hash.ts';

// How many times each item came. Every row of counters counts every item, each in one cell that it
// shares with others. Sharing can only add, so the lowest of an item's cells is the closest.
export class CountMin {
  readonly width: number;
  readonly depth: number;
  readonly cells: Uint32Array;
  total = 0;

  constructor(width = 2719, depth = 5) {
    if (!(Number.isInteger(width) && Number.isInteger(depth) && width > 0 && depth > 0)) throw new RangeError('width and depth have to be whole numbers above 0');
    this.width = width;
    this.depth = depth;
    this.cells = new Uint32Array(width * depth);
  }

  // Counts come out at most `error` times the length of the stream too high, except for a
  // share of the items no bigger than `doubt`.
  static forError(error: number, doubt = 0.01) {
    if (!(error > 0 && error < 1 && doubt > 0 && doubt < 1)) throw new RangeError('error and doubt have to be between 0 and 1');
    return new CountMin(Math.ceil(Math.E / error), Math.ceil(Math.log(1 / doubt)));
  }

  get error() { return Math.E / this.width; }
  get size() { return this.cells.byteLength; }

  // The item's cell in each row.
  place(item: string) { return places(item, this.depth, this.width).map((column, row) => row * this.width + column); }

  add(item: string, times = 1) {
    if (!Number.isInteger(times) || times < 0) throw new RangeError('an item is added a whole number of times');
    this.#grow(times);
    let low = Infinity;
    for (const c of this.place(item)) low = Math.min(low, this.cells[c] += times);
    return low;
  }

  count(item: string) { return Math.min(...this.place(item).map(c => this.cells[c])); }

  merge(other: CountMin) {
    if (other.width !== this.width || other.depth !== this.depth) {
      throw new Error(`cannot merge a ${other.depth} by ${other.width} Count-Min into a ${this.depth} by ${this.width} one`);
    }
    this.#grow(other.total);
    other.cells.forEach((n, i) => { this.cells[i] += n; });
    return this;
  }

  // A counter that wrapped round would break the promise never to count low.
  #grow(by: number) {
    if (this.total + by > 0xffffffff) throw new RangeError('a Count-Min holds 4,294,967,295 items at most');
    this.total += by;
  }

  toBytes() {
    const w = new Writer('CMS1').number(this.width).number(this.depth).number(this.total);
    const cells = new DataView(new ArrayBuffer(this.size));
    this.cells.forEach((n, i) => cells.setUint32(i * 4, n, true));
    return w.bytes(new Uint8Array(cells.buffer)).done();
  }

  static fromBytes(bytes: Uint8Array) {
    const r = new Reader(bytes, 'CMS1'), width = r.number(), depth = r.number(), total = r.number();
    const raw = r.bytes(width * depth * 4), cells = new DataView(raw.buffer, raw.byteOffset);
    r.end();
    const s = new CountMin(width, depth);
    s.total = total;
    s.cells.forEach((_, i) => { s.cells[i] = cells.getUint32(i * 4, true); });
    return s;
  }
}

// A Count-Min can say how often an item came but not which items to ask about. This keeps the
// names of the `keep` that counted highest when they went past.
export class TopItems {
  readonly keep: number;
  readonly grid: CountMin;
  readonly names = new Map<string, number>();
  #floor = 0; // no name in the list had a lower count than this when it was last looked through

  constructor(keep = 100, grid = new CountMin()) {
    if (!Number.isInteger(keep) || keep < 1) throw new RangeError('keep has to be a whole number above 0');
    this.keep = keep;
    this.grid = grid;
  }

  get size() {
    let n = this.grid.size;
    for (const name of this.names.keys()) n += new TextEncoder().encode(name).length + 4;
    return n;
  }

  add(item: string, times = 1) { this.#offer(item, this.grid.add(item, times)); }

  #offer(item: string, count: number) {
    if (this.names.has(item) || this.names.size < this.keep) { this.names.set(item, count); return; }
    if (count <= this.#floor) return;
    let lowest = '', low = Infinity;
    for (const [name, n] of this.names) if (n < low) { lowest = name; low = n; }
    this.#floor = low;
    if (count > low) { this.names.delete(lowest); this.names.set(item, count); }
  }

  top(k = this.keep) {
    return [...this.names.keys()].map(item => ({ item, count: this.grid.count(item) }))
      .sort((a, b) => b.count - a.count || (a.item < b.item ? -1 : 1)).slice(0, k);
  }

  // The counters add up exactly. The names are the best of both lists, counted again.
  merge(other: TopItems) {
    this.grid.merge(other.grid);
    const all = new Set([...this.names.keys(), ...other.names.keys()]);
    this.#relist([...all]);
    return this;
  }

  #relist(names: string[]) {
    this.names.clear();
    this.#floor = 0;
    for (const name of names) this.#offer(name, this.grid.count(name));
  }

  toBytes() {
    const w = new Writer('TOP1').number(this.keep).block(this.grid.toBytes()).number(this.names.size);
    for (const name of this.names.keys()) w.block(new TextEncoder().encode(name));
    return w.done();
  }

  static fromBytes(bytes: Uint8Array) {
    const r = new Reader(bytes, 'TOP1'), s = new TopItems(r.number(), CountMin.fromBytes(r.block()));
    s.#relist(Array.from({ length: r.number() }, () => new TextDecoder().decode(r.block())));
    r.end();
    return s;
  }
}
