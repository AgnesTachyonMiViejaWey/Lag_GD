// Reglas del juego en el servidor. Deben coincidir con app.js (hay una prueba que lo compara).
export const RARITIES = [
  { max: Infinity, chance: 66,   dup: 2 },
  { max: 600,      chance: 24,   dup: 4 },
  { max: 200,      chance: 7.5,  dup: 10 },
  { max: 75,       chance: 2,    dup: 30 },
  { max: 25,       chance: 0.4,  dup: 100 },
  { max: 10,       chance: 0.08, dup: 250 },
  { max: 1,        chance: 0.02, dup: 500 },
];
export const PITY = 60;
export const PER_PACK = 5;
export const HOLO_CHANCE = 5;
export const DRAWS_PER_CARD = 4;

export const rarityOf = l => {
  if (l.status === 'Legacy') return 0;
  for (let r = RARITIES.length - 1; r >= 0; r--) if (l.position <= RARITIES[r].max) return r;
  return 0;
};

// Números aleatorios criptográficos de 53 bits en [0, 1)
export function draws(count) {
  const raw = new Uint32Array(count * 2);
  for (let i = 0; i < raw.length; i += 16384) crypto.getRandomValues(raw.subarray(i, i + 16384));
  return Array.from({ length: count }, (_, i) => ((raw[2 * i] >>> 5) * 67108864 + (raw[2 * i + 1] >>> 6)) / 9007199254740992);
}

/* Convierte los números ya sorteados en cartas. Es determinista: si la transacción se
   reintenta, salen las mismas cartas y un contador ocupado no puede sesgar las probabilidades. */
export function rollCards(pools, random, packs, player) {
  let { pity, lastHit } = player, k = 0;
  const out = [], total = packs * PER_PACK;
  const pickRarity = (x, only) => {
    const w = RARITIES.map((r, i) => (only === null || only === i) && pools[i].length ? r.chance : 0);
    let acc = x * w.reduce((a, b) => a + b, 0), last = 0;
    for (let i = 0; i < w.length; i++) if (w[i]) { last = i; if ((acc -= w[i]) < 0) return i; }
    return last;
  };
  const at = (list, x) => list[Math.floor(x * list.length)];
  for (let c = 0; c < total; c++) {
    const [a, b, alt, h] = random.slice(k, k += DRAWS_PER_CARD);
    let only = null;
    if (pity >= PITY - 1) only = 3;
    else if (packs >= 10 && c === total - 1 && !out.some(o => o.r >= 2)) only = 2;
    const r = pickRarity(a, only);
    let id = at(pools[r], b);
    if (r >= 3) {
      if (id === lastHit && pools[r].length > 1) id = at(pools[r].filter(o => o !== lastHit), alt);
      lastHit = id;
    }
    pity = r >= 3 ? 0 : pity + 1;
    out.push({ id, r, holo: h * 100 < HOLO_CHANCE });
  }
  return { cards: out, pity, lastHit };
}

// El inventario se reparte en 16 documentos según el nivel
export const chunkOf = id => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return String((h >>> 0) % 16).padStart(2, '0');
};
