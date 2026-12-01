// Prototipo S0. Solo para un proyecto de pruebas; no está conectado al juego.
import { config } from './config.js';
import { verifyIdToken, AuthError } from './auth.js';
import { firestore, Contention } from './firestore.js';
import { openPacks, Rejected } from './open.js';
import data from './pools.json' with { type: 'json' };

const MAX_PACKS = 10;

export default {
  async fetch(request, env) {
    let cfg;
    try { cfg = config(env); } catch (e) { console.error(e.message); return reply(500, { error: 'config' }); }
    const origin = request.headers.get('origin');
    const cors = origin && origin === cfg.origin ? {
      'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type',
      'access-control-allow-methods': 'POST,OPTIONS', vary: 'origin',
    } : {};
    if (origin && origin !== cfg.origin) return reply(403, { error: 'origin' });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const { pathname } = new URL(request.url);
    if (request.method !== 'POST' || !['/s0/open', '/s0/seed'].includes(pathname)) return reply(404, { error: 'notFound' }, cors);
    const db = firestore(cfg);
    const meter = () => ({ 'x-s0-reads': db.stats.reads, 'x-s0-writes': db.stats.writes, 'x-s0-calls': db.stats.calls });
    try {
      const uid = await verifyIdToken(request.headers.get('authorization')?.replace(/^Bearer /, ''), cfg);
      const text = await request.text();
      if (text.length > 512) return reply(413, { error: 'tooBig' }, cors);
      let body;
      try { body = JSON.parse(text || '{}') || {}; } catch { return reply(400, { error: 'badJson' }, cors); }

      if (pathname === '/s0/seed') { // jugador de prueba; nunca sobrescribe uno existente
        if (!cfg.allowSeed) return reply(403, { error: 'seedOff' }, cors);
        try { await db.commit([[`s0_users/${uid}`, { packs: 100, coins: 0, pity: 0, lastHit: '', requests: '[]' }]], undefined, { create: true }); }
        catch (e) { if (e instanceof Contention) return reply(409, { error: 'exists' }, cors); throw e; }
        return reply(200, { ok: true }, cors);
      }
      const { packs, requestId } = body;
      if (!Number.isInteger(packs) || packs < 1 || packs > MAX_PACKS) return reply(400, { error: 'badPacks' }, cors);
      if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) return reply(400, { error: 'badRequestId' }, cors);
      const pools = cfg.tinyPools ? data.pools.map(p => p.slice(0, 1)) : data.pools; // tinyPools: máximo choque, solo pruebas
      const result = await openPacks(db, pools, uid, packs, requestId);
      return reply(200, result, { ...cors, ...meter(), 'x-s0-attempts': result.attempts });
    } catch (e) {
      if (e instanceof AuthError) return reply(401, { error: 'auth' }, cors);
      if (e instanceof Rejected) return reply(409, { error: e.message }, { ...cors, ...meter() });
      if (e instanceof Contention) return reply(503, { error: 'busy' }, { ...cors, ...meter(), 'retry-after': '1' });
      console.error(e.message);
      return reply(500, { error: 'server' }, cors);
    }
  },
};

function reply(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)])) },
  });
}
