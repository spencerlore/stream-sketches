# stream-sketches

Three questions about a stream that is too long to keep: how many different things were in it,
which came most often, and have I seen this one before. Counting properly means holding on to
every different item. A sketch holds a fixed amount of memory however long the stream gets, and
gives an answer that is off by an amount you pick beforehand.

There are three here, HyperLogLog, Count-Min and a Bloom filter, each in its own small file, plus
a command that runs all three over the lines of a file. TypeScript, no dependencies.

## Use it

Not on npm. Clone it, then:

```
npm install
npm run build
npm link
```

Make up some page views and sketch them. `--exact` counts everything properly as well, to compare:

```
$ node examples/make-events.ts 500000 > events.txt
$ stream-sketches events.txt --exact --seen /docs/1 --seen /docs/nowhere
lines      500,000
distinct   about 46,600, give or take 0.81%
           really 46,167, so 0.94% off

   count    really  line
  43,207    43,180  /docs/1
  21,553    21,525  /blog/2
  14,401    14,373  /shop/3
  10,816    10,734  /help/4
   8,835     8,799  /photos/5
   7,300     7,258  /recipes/6
   6,237     6,180  /docs/7
   5,426     5,393  /blog/8
   4,828     4,785  /shop/9
   4,383     4,351  /help/10
counts are never low, and rarely more than 500 high
10 of these 10 belong in the real top 10

seen "/docs/1"?  probably (a new line is taken for an old one 0.02% of the time), really yes
seen "/docs/nowhere"?  no, really no

memory     187.4 KB: 16.0 KB distinct, 54.4 KB counts and names, 117.0 KB seen
           883.3 KB at the very least to count exactly: each different line once, and 8 bytes for its count
```

With no file named it reads what is piped in. `stream-sketches --help` lists the options for how
much error you will take.

Sketches of the same shape add up. Sketch each day, or each partition, on its own and merge the
files later:

```
$ stream-sketches monday.txt --save monday.sk
$ stream-sketches tuesday.txt --save tuesday.sk
$ stream-sketches --merge monday.sk --merge tuesday.sk
```

I cut the file above in two and merged the halves, and the output was the same to the byte as
reading it whole.

From code:

```ts
import { HyperLogLog, TopItems, CountMin, Bloom } from 'stream-sketches';

const visitors = HyperLogLog.forError(0.01);   // 1% standard error: 16 KB
const pages = new TopItems(100, CountMin.forError(0.001));
const seen = Bloom.forItems(100000, 0.01);     // 1% false positives at 100,000 items

visitors.add('ada');  visitors.count();
pages.add('/docs/1'); pages.top(10);           // [{ item, count }, ...]
seen.add('evt-1');    seen.has('evt-2');       // false means never, true means probably
```

All of them have `merge(other)`, `toBytes()` and `fromBytes(bytes)`.

## How they work

**HyperLogLog** counts different items. Hash each one and look at how many zeros the hash starts
with. A run of ten zeros turns up about once in a thousand hashes, so if the longest run you have
seen is ten, you have seen something like a thousand different items. One such guess is terrible, so
the first few bits of the hash pick one of `m` registers, each register keeps its own longest run,
and the answer is worked out from all of them. Seeing an item again never changes anything.
The standard error is `1.04 / sqrt(m)`.

**Count-Min** counts how often each item came. It is a few rows of counters, and each item adds one
to a single counter in every row. Items share counters, so any one of them may be too high, but
never too low. The lowest of an item's counters is the answer. With `w` counters in a row and `d`
rows, it is at most `e / w` times the length of the stream too high, except for one item in `e^d`.
It cannot list items, so `TopItems` keeps the names of the 100 that counted highest as they went past.

**Bloom filter** remembers what it has seen. Each item sets `k` bits out of `m`. If any of an item's
bits is clear, it was never added. If all are set it probably was, or other items happened to set
them. After `n` items that happens for about `(1 - e^(-kn/m))^k` of new ones. It comes to 9.6 bits
an item for 1%, however long the items are.

The hash is MurmurHash3, the x86 128-bit version, written out in `src/hash.ts`. It works in
32-bit pieces, so it needs no big integers. HyperLogLog uses the first 64 bits. With only 32,
enough different items share a hash to spoil the count once there are hundreds of millions of
them. The other two take one hash, step along it to get as many places as they need, and mix each
step again. I left that second mix out at first, and with a narrow Count-Min a page that came once
could share all its counters with the top page and be listed beside it.

The HyperLogLog paper switches between two formulas when the stream is short. I built that first
and it came out about 2.4% high around the switch, which is three times the error the 16 KB size
promises. It now uses Otmar Ertl's estimator, a single sum with no switch.

## Measured

`node examples/measure.ts` prints these. HyperLogLog, typical (root mean square) error over 200
streams at each length:

| Registers | Bytes  | Designed | 1,000 | 10,000 | 40,000 | 100,000 |
| --------- | ------ | -------- | ----- | ------ | ------ | ------- |
| 1,024     | 1,024  | 3.25%    | 2.55% | 3.16%  | 3.32%  | 3.23%   |
| 4,096     | 4,096  | 1.63%    | 1.14% | 1.47%  | 1.53%  | 1.62%   |
| 16,384    | 16,384 | 0.81%    | 0.53% | 0.57%  | 0.72%  | 0.79%   |

Count-Min with five rows, about 100,000 page views of 12,000 pages, and how much too high the counts are:

| Width | Bytes  | Bound | Half the pages | 99 in 100 |
| ----- | ------ | ----- | -------------- | --------- |
| 272   | 5,440  | 995   | up to 120      | up to 240 |
| 1,360 | 27,200 | 199   | up to 13       | up to 34  |
| 2,719 | 54,380 | 100   | up to 4        | up to 15  |

Bloom filter with 100,000 items in, asked about 500,000 others:

| Bytes   | Hashes | Designed | Measured |
| ------- | ------ | -------- | -------- |
| 59,907  | 3      | 10%      | 10.01%   |
| 119,814 | 7      | 1%       | 0.99%    |
| 179,720 | 10     | 0.1%     | 0.10%    |

## Limits

- Nothing can be taken back out. There is no remove in any of them.
- Count-Min's error is a share of the whole stream. It is good for the common items and useless for
  the rare ones. In the first run above, half the pages visited once are counted at 42 or more.
- Merged counters are exact, but the list of names may not be. An item that just missed the list in
  every part is missing from the merged one too.
- A Bloom filter given many more items than it was sized for ends up saying "probably" to everything.
- A Count-Min stops with an error at 4,294,967,295 items, because its counters are 32 bits.
- HyperLogLog spends a byte on a register that needs six bits, and there is no smaller form for
  short streams.
- The hash is not a secret one. Someone who knows it can pick items that collide on purpose.
- The `.sk` files are this tool's own format. No other sketch library reads them.
- The tests and examples run on the TypeScript directly, which needs Node 22.18 or newer.
