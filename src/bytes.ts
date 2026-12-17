// Reading and writing sketches as bytes, little end first. Every sketch starts with four letters
// saying what it is.

export class Writer {
  #parts: Uint8Array[] = [];

  constructor(tag: string) { this.bytes(new TextEncoder().encode(tag)); }

  number(n: number) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, n, true);
    return this.bytes(b);
  }
  bytes(b: Uint8Array) { this.#parts.push(b); return this; }
  block(b: Uint8Array) { return this.number(b.length).bytes(b); }

  done(): Uint8Array {
    const out = new Uint8Array(this.#parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.#parts) { out.set(p, at); at += p.length; }
    return out;
  }
}

export class Reader {
  #from: Uint8Array;
  #at = 0;

  constructor(from: Uint8Array, tag: string) {
    this.#from = from;
    if (new TextDecoder().decode(this.bytes(4)) !== tag) throw new Error(`these bytes are not a ${tag} sketch`);
  }

  number() {
    const b = this.bytes(8);
    return new DataView(b.buffer, b.byteOffset).getFloat64(0, true);
  }
  bytes(n: number) {
    if (!(n >= 0 && this.#at + n <= this.#from.length)) throw new Error('the sketch is cut short');
    return this.#from.subarray(this.#at, this.#at += n);
  }
  block() { return this.bytes(this.number()); }
  end() { if (this.#at !== this.#from.length) throw new Error('there is more here than one sketch'); }
}
