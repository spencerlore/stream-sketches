import { Bloom } from './bloom.ts';
import { Reader, Writer } from './bytes.ts';
import { TopItems } from './count-min.ts';
import { HyperLogLog } from './hyperloglog.ts';

// One of each, fed together and kept in one file.
export class Sketches {
  readonly distinct: HyperLogLog;
  readonly top: TopItems;
  readonly seen: Bloom;

  constructor(distinct: HyperLogLog, top: TopItems, seen: Bloom) {
    this.distinct = distinct;
    this.top = top;
    this.seen = seen;
  }

  get size() { return this.distinct.size + this.top.size + this.seen.size; }

  add(item: string) {
    this.distinct.add(item);
    this.top.add(item);
    this.seen.add(item);
  }

  merge(other: Sketches) {
    this.distinct.merge(other.distinct);
    this.top.merge(other.top);
    this.seen.merge(other.seen);
    return this;
  }

  toBytes() {
    return new Writer('SKS1').block(this.distinct.toBytes()).block(this.top.toBytes()).block(this.seen.toBytes()).done();
  }

  static fromBytes(bytes: Uint8Array) {
    const r = new Reader(bytes, 'SKS1');
    const s = new Sketches(HyperLogLog.fromBytes(r.block()), TopItems.fromBytes(r.block()), Bloom.fromBytes(r.block()));
    r.end();
    return s;
  }
}
