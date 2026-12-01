// Grupos por rareza a partir de data/aredl.json (misma regla que app.js).
import { readFile, writeFile } from 'node:fs/promises';
import { RARITIES, rarityOf } from '../src/game.js';
const { updated, levels } = JSON.parse(await readFile(new URL('../../data/aredl.json', import.meta.url), 'utf8'));
const pools = RARITIES.map(() => []);
for (const l of [...levels].sort((a, b) => a.position - b.position)) pools[rarityOf(l)].push(l.id);
await writeFile(new URL('../src/pools.json', import.meta.url), JSON.stringify({ updated, pools }));
console.log(updated, pools.map(p => p.length));
