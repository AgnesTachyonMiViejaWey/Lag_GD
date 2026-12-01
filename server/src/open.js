// Abrir sobres: un solo commit atómico descuenta sobres, reparte series y guarda las cartas.
import { PER_PACK, RARITIES, DRAWS_PER_CARD, draws, rollCards, chunkOf } from './game.js';
import { Contention } from './firestore.js';

const ATTEMPTS = 12;     // cada intento usa 3 subpeticiones (el plan gratis permite 50)
const REMEMBER = 10;     // peticiones recordadas para no entregar dos veces

export class Rejected extends Error {}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function openPacks(db, pools, uid, packs, requestId) {
  const random = draws(packs * PER_PACK * DRAWS_PER_CARD); // una sola vez por petición
  const userPath = `s0_users/${uid}`;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const userDoc = (await db.get([userPath])).get(userPath), user = userDoc.data;
      if (!user) throw new Rejected('noPlayer');
      const done = JSON.parse(user.requests || '[]');
      const before = done.find(d => d.id === requestId);
      if (before) {
        if (before.packs !== packs) throw new Rejected('requestReused');
        return { cards: before.cards, packs: user.packs, replayed: true, attempts: attempt };
      }
      if (user.packs < packs) throw new Rejected('noPacks');

      const rolled = rollCards(pools, random, packs, { pity: user.pity, lastHit: user.lastHit });
      const counterPaths = [...new Set(rolled.cards.map(c => `s0_counters/${c.id}`))];
      const chunkPaths = [...new Set(rolled.cards.map(c => `${userPath}/inv/${chunkOf(c.id)}`))];
      const found = await db.get([...counterPaths, ...chunkPaths]);
      const counters = new Map(counterPaths.map(p => [p, found.get(p).data?.last || 0]));
      const chunks = new Map(chunkPaths.map(p => [p, JSON.parse(found.get(p).data?.data || '{}')]));

      let coins = user.coins;
      const cards = rolled.cards.map(c => {
        const counter = `s0_counters/${c.id}`, serial = counters.get(counter) + 1;
        counters.set(counter, serial);
        const chunk = chunks.get(`${userPath}/inv/${chunkOf(c.id)}`);
        const copies = (chunk[c.id] ||= []);
        if (copies.length) coins += RARITIES[c.r].dup;
        copies.push(c.holo ? `${serial}h` : `${serial}`);
        return { id: c.id, r: c.r, holo: c.holo, serial };
      });
      const left = user.packs - packs;
      // cada documento leído se escribe con su versión: si alguien lo cambió, no entra nada
      await db.commit([
        [userPath, { ...user, packs: left, coins, pity: rolled.pity, lastHit: rolled.lastHit || '',
          requests: JSON.stringify([...done, { id: requestId, packs, cards }].slice(-REMEMBER)) }, userDoc.version],
        ...[...counters].map(([p, last]) => [p, { last }, found.get(p).version]),
        // un solo texto por documento: así no se gasta el límite de entradas de índice
        ...[...chunks].map(([p, data]) => [p, { data: JSON.stringify(data) }, found.get(p).version]),
      ]);
      return { cards, packs: left, replayed: false, attempts: attempt };
    } catch (e) {
      if (!(e instanceof Contention) || attempt === ATTEMPTS) throw e;
      await sleep(Math.random() * Math.min(1000, 25 * 2 ** attempt));
    }
  }
}
