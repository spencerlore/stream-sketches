// node examples/make-events.ts [lines] [seed]    Made-up page views, one address to a line.
// A few pages get most of the visits and most pages get a few: page number n is picked about
// 1/n as often as the first.
const lines = Number(process.argv[2] ?? 100000), PAGES = 60000;
let s = Number(process.argv[3] ?? 1) >>> 0;

const random = () => { // mulberry32
  s = (s + 0x6d2b79f5) >>> 0;
  let t = Math.imul(s ^ (s >>> 15), s | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const upTo: number[] = [];
let sum = 0;
for (let n = 1; n <= PAGES; n++) upTo.push(sum += 1 / n);

const parts = ['docs', 'blog', 'shop', 'help', 'photos', 'recipes'];
let out = '';
for (let i = 0; i < lines; i++) {
  const r = random() * sum;
  let lo = 0, hi = PAGES - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (upTo[mid] < r) lo = mid + 1; else hi = mid; }
  out += `/${parts[lo % parts.length]}/${lo + 1}\n`;
  if (out.length > 65536) { process.stdout.write(out); out = ''; }
}
process.stdout.write(out);
