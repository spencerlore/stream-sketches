// node examples/measure.ts    How far off each sketch really is, over many made-up streams,
// next to the error it was designed for. This is where the table in the README comes from.
import { Bloom, CountMin, HyperLogLog } from '../src/index.ts';

const pc = (x: number) => `${(x * 100).toFixed(2)}%`.padStart(8);
const row = (name: string, ...cells: string[]) => console.log(name.padEnd(46), ...cells);

row('HyperLogLog, 200 streams each', 'designed', '   1,000', '  10,000', '  40,000', ' 100,000');
for (const p of [10, 12, 14]) {
  const rms = [1000, 10000, 40000, 100000].map(n => {
    let squares = 0;
    for (let t = 0; t < 200; t++) {
      const h = new HyperLogLog(p);
      for (let i = 0; i < n; i++) h.add(`${t}/${i}`);
      squares += (h.count() / n - 1) ** 2 / 200;
    }
    return pc(Math.sqrt(squares));
  });
  const h = new HyperLogLog(p);
  row(`  2^${p} registers, ${h.size} bytes`, pc(h.error), ...rms);
}

row('\nCount-Min, about 100,000 items,', ' bound', 'typical', '99 in 100');
for (const width of [272, 1360, 2719]) {
  const c = new CountMin(width, 5), truth = new Map<string, number>();
  for (let n = 1; n <= 12000; n++) truth.set(`/page/${n}`, Math.max(1, Math.round(10000 / n)));
  for (const [item, times] of truth) c.add(item, times);
  const over = [...truth].map(([item, times]) => c.count(item) - times).sort((a, b) => a - b);
  const at = (q: number) => `+${over[Math.floor(q * (over.length - 1))]}`.padStart(7);
  row(`  5 by ${width}, ${c.size} bytes`, `+${Math.ceil(c.error * c.total)}`.padStart(7), at(0.5), at(0.99));
}

row('\nBloom, 100,000 items in', 'designed', 'measured');
for (const rate of [0.1, 0.01, 0.001]) {
  const b = Bloom.forItems(100000, rate);
  for (let i = 0; i < 100000; i++) b.add(`old-${i}`);
  let wrong = 0;
  for (let i = 0; i < 500000; i++) if (b.has(`new-${i}`)) wrong++;
  row(`  ${b.bits} bits, ${b.hashes} hashes, ${b.size} bytes`, pc(rate), pc(wrong / 500000));
}
