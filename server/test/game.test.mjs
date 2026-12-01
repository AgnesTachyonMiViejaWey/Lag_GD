import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as g from '../src/game.js';
import data from '../src/pools.json' with { type: 'json' };

test('las reglas coinciden con el juego (app.js)', async () => {
  const app = await readFile(new URL('../../app.js', import.meta.url), 'utf8');
  const table = [...app.matchAll(/\{ max: (\w+),\s+chance: ([\d.]+),\s+dup: (\d+) \}/g)].map(m => [Number(m[1]), +m[2], +m[3]]);
  assert.deepEqual(table, g.RARITIES.map(r => [r.max, r.chance, r.dup]));
  const num = n => +new RegExp(`const ${n} = (\\d+)`).exec(app)[1];
  assert.deepEqual([num('PITY'), num('PER_PACK'), num('HOLO_CHANCE')], [g.PITY, g.PER_PACK, g.HOLO_CHANCE]);
});

test('RNG del servidor: 2 millones de cartas, pity, garantía y HOLO', () => {
  const count = Array(7).fill(0), holo = Array(7).fill(0);
  let player = { pity: 0, lastHit: '' }, gap = 0, maxGap = 0, noEpic = 0, repeat = 0, previous = '';
  for (let i = 0; i < 40000; i++) {
    const r = g.rollCards(data.pools, g.draws(200), 10, player);
    player = r;
    if (!r.cards.some(c => c.r >= 2)) noEpic++;
    for (const c of r.cards) {
      assert.ok(data.pools[c.r].includes(c.id));
      count[c.r]++; if (c.holo) holo[c.r]++;
      if (c.r >= 3) { gap = 0; if (c.id === previous && data.pools[c.r].length > 1) repeat++; previous = c.id; } else maxGap = Math.max(maxGap, ++gap);
    }
  }
  const pct = count.map(c => c / 2e6 * 100);
  console.log('# rarezas %', pct.map(x => x.toFixed(3)).join(' '), '| HOLO %', (holo.reduce((a, b) => a + b) / 2e4).toFixed(3));
  [65.49, 23.84, 7.455, 2.715, .397, .08, .02].forEach((x, i) => assert.ok(Math.abs(pct[i] - x) < [.15, .12, .08, .05, .02, .01, .005][i], `rareza ${i}: ${pct[i]}`));
  assert.equal(maxGap, g.PITY - 1); assert.equal(noEpic, 0); assert.equal(repeat, 0);
  holo.forEach((h, i) => assert.ok(Math.abs(h / count[i] - .05) < 4 * Math.sqrt(.0475 / count[i]), `holo ${i}`));
});

test('los mismos números dan las mismas cartas (un reintento no cambia el resultado)', () => {
  const random = g.draws(200), p = { pity: 7, lastHit: '' };
  assert.deepEqual(g.rollCards(data.pools, random, 10, p), g.rollCards(data.pools, random, 10, p));
});
