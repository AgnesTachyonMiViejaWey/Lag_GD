// Descarga la AREDL actual y guarda solo lo que usa el juego.
import { readFile, writeFile } from 'node:fs/promises';

const res = await fetch('https://api.aredl.net/v2/api/aredl/levels', {
  headers: { 'User-Agent': 'demon-gacha-updater' },
  signal: AbortSignal.timeout(60000),
});
if (!res.ok) throw new Error(`AREDL respondió ${res.status}`);
const raw = await res.json();
// Si la respuesta es rara, fallar sin tocar la copia buena.
if (!Array.isArray(raw) || raw.length < 500) throw new Error('Respuesta incompleta de AREDL');

const levels = raw
  .filter(l => l.id && l.name && Number.isInteger(l.position))
  .map(({ id, name, position, points, level_id, two_player, status, tags, gddl_tier }) =>
    ({ id, name, position, points, level_id, two_player, status, tags, gddl_tier }))
  .sort((a, b) => a.position - b.position);

const file = new URL('../data/aredl.json', import.meta.url);
const old = JSON.parse(await readFile(file, 'utf8'));
if (JSON.stringify(old.levels) === JSON.stringify(levels)) {
  console.log('Sin cambios');
} else {
  const updated = new Date().toISOString().slice(0, 10);
  await writeFile(file, JSON.stringify({ updated, levels }));
  console.log(`Actualizado: ${levels.length} niveles, top 1: ${levels[0].name}`);
}
