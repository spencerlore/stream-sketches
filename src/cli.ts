#!/usr/bin/env node
// stream-sketches [file] [options]    Sketches the lines of a file, or of what is piped in.
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Bloom } from './bloom.ts';
import { CountMin, TopItems } from './count-min.ts';
import { HyperLogLog } from './hyperloglog.ts';
import { Sketches } from './sketches.ts';

const USAGE = `usage: stream-sketches [file] [options]      reads standard input when no file is named

  --top 10                 how many of the most frequent lines to show, up to 100
  --seen "a line"          ask whether this line has been seen (can be repeated)
  --exact                  count everything properly as well, and compare
  --save out.sk            write the sketches to a file
  --merge a.sk             add in a saved file (can be repeated); then only a named file is read
  --distinct-error 0.01    standard error of the distinct count
  --count-error 0.001      error of a line's count, as a share of all the lines
  --items 100000           how many different lines the Bloom filter is sized for
  --false-positives 0.01   how often it may be wrong about a new line once that many are in`;

const n0 = (n: number) => Math.round(n).toLocaleString('en-GB');
const pc = (x: number) => `${(x * 100).toFixed(2)}%`;
const kb = (bytes: number) => (bytes < 1024 ? `${bytes} bytes` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

async function* linesOf(file?: string) {
  const from = file === undefined ? process.stdin : createReadStream(file);
  from.setEncoding('utf8');
  let rest = '';
  for await (const chunk of from) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop()!;
    for (const line of lines) yield line.endsWith('\r') ? line.slice(0, -1) : line;
  }
  if (rest) yield rest;
}

async function main() {
  const { values: opt, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      top: { type: 'string', default: '10' }, seen: { type: 'string', multiple: true, default: [] },
      exact: { type: 'boolean', default: false }, save: { type: 'string' }, merge: { type: 'string', multiple: true, default: [] },
      'distinct-error': { type: 'string', default: '0.01' }, 'count-error': { type: 'string', default: '0.001' },
      items: { type: 'string', default: '100000' }, 'false-positives': { type: 'string', default: '0.01' },
      help: { type: 'boolean', short: 'h', default: false }
    }
  });
  if (opt.help) { console.log(USAGE); return; }
  if (positionals.length > 1) throw new Error('one file at a time: sketch each one with --save, then --merge them');
  if (opt.exact && opt.merge.length) throw new Error('--exact has to see every line, and a saved file no longer has them');
  const show = Number(opt.top);
  if (!Number.isInteger(show) || show < 0 || show > 100) throw new Error('--top has to be a whole number from 0 to 100');

  const s = new Sketches(
    HyperLogLog.forError(Number(opt['distinct-error'])),
    new TopItems(100, CountMin.forError(Number(opt['count-error']))),
    Bloom.forItems(Number(opt.items), Number(opt['false-positives'])));

  const exact = new Map<string, number>();
  if (positionals.length || !opt.merge.length) {
    for await (const line of linesOf(positionals[0])) {
      s.add(line);
      if (opt.exact) exact.set(line, (exact.get(line) ?? 0) + 1);
    }
  }
  for (const file of opt.merge) {
    try { s.merge(Sketches.fromBytes(readFileSync(file))); } catch (e) { throw new Error(`${file}: ${(e as Error).message}`); }
  }

  const { distinct, top, seen } = s, total = top.grid.total, guess = distinct.count();
  console.log(`lines      ${n0(total)}`);
  console.log(`distinct   about ${n0(guess)}, give or take ${pc(distinct.error)}`);
  if (opt.exact) console.log(`           really ${n0(exact.size)}${exact.size ? `, so ${pc(Math.abs(guess / exact.size - 1))} off` : ''}`);

  const rows = top.top(show);
  if (rows.length) {
    const wide = Math.max(8, n0(rows[0].count).length);
    console.log(`\n${'count'.padStart(wide)}  ${opt.exact ? `${'really'.padStart(wide)}  ` : ''}line`);
    for (const r of rows) console.log(`${n0(r.count).padStart(wide)}  ${opt.exact ? `${n0(exact.get(r.item) ?? 0).padStart(wide)}  ` : ''}${r.item}`);
    console.log(`counts are never low, and rarely more than ${n0(total * top.grid.error)} high`);
    if (opt.exact) {
      const real = [...exact].sort((a, b) => b[1] - a[1]).slice(0, rows.length), least = real[real.length - 1][1];
      console.log(`${rows.filter(r => exact.get(r.item)! >= least).length} of these ${rows.length} belong in the real top ${rows.length}`);
    }
  }

  if (opt.seen.length) {
    console.log();
    for (const line of opt.seen) {
      const really = opt.exact ? `, really ${exact.has(line) ? 'yes' : 'no'}` : '';
      console.log(`seen "${line}"?  ${seen.has(line) ? `probably (a new line is taken for an old one ${pc(seen.falsePositives())} of the time)` : 'no'}${really}`);
    }
  }

  console.log(`\nmemory     ${kb(s.size)}: ${kb(distinct.size)} distinct, ${kb(top.size)} counts and names, ${kb(seen.size)} seen`);
  if (opt.exact) {
    let bytes = 0;
    for (const line of exact.keys()) bytes += Buffer.byteLength(line) + 8;
    console.log(`           ${kb(bytes)} at the very least to count exactly: each different line once, and 8 bytes for its count`);
  }
  if (opt.save) { writeFileSync(opt.save, s.toBytes()); console.log(`saved      ${opt.save}`); }
}

main().catch((e: Error) => {
  console.error(`stream-sketches: ${e.message}`);
  process.exitCode = 1;
});
