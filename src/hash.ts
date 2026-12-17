// MurmurHash3, the x86 128-bit variant: four 32-bit lanes, so it needs nothing wider than
// Math.imul. One pass gives every sketch the bits it wants. Not for anything secret.

export type Hash = [number, number, number, number];

const C1 = 0x239b961b, C2 = 0xab0e9789, C3 = 0x38b34ae5, C4 = 0xa1e38b93;

const rotl = (x: number, r: number) => (x << r) | (x >>> (32 - r));
const scramble = (k: number, a: number, r: number, b: number) => Math.imul(rotl(Math.imul(k, a), r), b);

function finish(h: number) {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

const encoder = new TextEncoder();
let room = new Uint8Array(1024), view = new DataView(room.buffer);

export function hash(item: string | Uint8Array, seed = 0): Hash {
  // UTF-8 is at most three bytes for each UTF-16 unit. The extra block is for padding.
  const most = item.length * 3 + 16;
  if (most > room.length) { room = new Uint8Array(most * 2); view = new DataView(room.buffer); }
  let size = item.length;
  if (typeof item === 'string') size = encoder.encodeInto(item, room).written;
  else room.set(item);

  let h1 = seed, h2 = seed, h3 = seed, h4 = seed, i = 0;
  for (; i + 16 <= size; i += 16) {
    h1 ^= scramble(view.getUint32(i, true), C1, 15, C2);
    h1 = (Math.imul(rotl(h1, 19) + h2, 5) + 0x561ccd1b) | 0;
    h2 ^= scramble(view.getUint32(i + 4, true), C2, 16, C3);
    h2 = (Math.imul(rotl(h2, 17) + h3, 5) + 0x0bcaa747) | 0;
    h3 ^= scramble(view.getUint32(i + 8, true), C3, 17, C4);
    h3 = (Math.imul(rotl(h3, 15) + h4, 5) + 0x96cd1c35) | 0;
    h4 ^= scramble(view.getUint32(i + 12, true), C4, 18, C1);
    h4 = (Math.imul(rotl(h4, 13) + h1, 5) + 0x32ac3b17) | 0;
  }
  // The reference code picks up the last few bytes one at a time. Padding them with zeros comes
  // to the same, since a zero scrambles to zero.
  if (i < size) {
    room.fill(0, size, i + 16);
    h1 ^= scramble(view.getUint32(i, true), C1, 15, C2);
    h2 ^= scramble(view.getUint32(i + 4, true), C2, 16, C3);
    h3 ^= scramble(view.getUint32(i + 8, true), C3, 17, C4);
    h4 ^= scramble(view.getUint32(i + 12, true), C4, 18, C1);
  }

  h1 ^= size; h2 ^= size; h3 ^= size; h4 ^= size;
  h1 += h2 + h3 + h4; h2 += h1; h3 += h1; h4 += h1;
  h1 = finish(h1); h2 = finish(h2); h3 = finish(h3); h4 = finish(h4);
  h1 += h2 + h3 + h4; h2 += h1; h3 += h1; h4 += h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

// `n` places under `size` for an item, all from one hash: step along it, h1, h1 + h2, h1 + 2*h2 and
// so on, and mix each step again. Without the second mix, two items that met in two rows of a
// Count-Min would meet in all of them. It uses lanes 1 and 2 because an item of four bytes or
// fewer leaves 2, 3 and 4 all the same.
export function places(item: string, n: number, size: number): number[] {
  const [h1, h2] = hash(item), out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = (finish(h1 + i * h2) >>> 0) % size;
  return out;
}
