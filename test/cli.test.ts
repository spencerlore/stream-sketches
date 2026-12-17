import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = join(import.meta.dirname, '../src/cli.ts');
const run = (args: string[], input = '') => {
  const r = spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' });
  return { out: r.stdout, err: r.stderr, code: r.status };
};

test('reads what is piped in, with either line ending and no last one', () => {
  const r = run(['--exact', '--seen', 'b', '--seen', 'z'], 'a\nb\r\na\nc');
  assert.equal(r.code, 0);
  assert.match(r.out, /^lines      4$/m);
  assert.match(r.out, /really 3, so 0\.\d\d% off/);
  assert.match(r.out, /^ +2 +2  a$/m);
  assert.match(r.out, /seen "b"\?  probably .*, really yes/);
  assert.match(r.out, /seen "z"\?  no, really no/);
});

test('two files sketched apart and merged say the same as one read whole', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sketch-'));
  try {
    const at = (name: string) => join(dir, name), lines = Array.from({ length: 900 }, (_, i) => `n${i % 37 * (i % 5)}`);
    writeFileSync(at('a.txt'), lines.slice(0, 400).join('\n') + '\n');
    writeFileSync(at('b.txt'), lines.slice(400).join('\n') + '\n');
    run([at('a.txt'), '--save', at('a.sk')]);
    run([at('b.txt'), '--save', at('b.sk')]);
    const merged = run(['--merge', at('a.sk'), '--merge', at('b.sk')]);
    assert.equal(merged.err, '');
    assert.equal(merged.out, run([], lines.join('\n')).out);

    run([at('b.txt'), '--count-error', '0.01', '--save', at('c.sk')]);
    const odd = run(['--merge', at('a.sk'), '--merge', at('c.sk')]);
    assert.equal(odd.code, 1);
    assert.match(odd.err, /c\.sk: cannot merge/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('nothing in, nothing wrong', () => {
  const r = run(['--exact']);
  assert.equal(r.code, 0);
  assert.match(r.out, /about 0/);
});

test('mistakes are said plainly, with exit code 1', () => {
  for (const args of [['no-such-file.txt'], ['--top', 'x'], ['--exact', '--merge', 'a.sk'], ['a', 'b'], ['--distinct-error', '0.0001'], ['--what']]) {
    const r = run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, /^stream-sketches: /);
  }
});
