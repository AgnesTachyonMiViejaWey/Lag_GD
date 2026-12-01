import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as h from './harness.mjs';
import { chunkOf } from '../src/game.js';

before(h.start); after(h.stop); beforeEach(h.reset);
const local = { skip: h.BASE_URL ? 'las variables las fija wrangler' : false };
const onlyFake = { skip: h.BASE_URL || h.EMULATOR ? 'solo con el simulado' : false };
const rid = () => crypto.randomUUID().replaceAll('-', '');
async function player(uid) {
  const tok = await h.token(uid);
  assert.equal((await h.call('/s0/seed', { tok })).status, 200);
  return tok;
}
const user = async uid => (await h.db().get([`s0_users/${uid}`])).get(`s0_users/${uid}`).data;

/* Comprueba en la base de datos: series 1..N sin huecos ni repetidas, cartas en su dueño y sobres exactos */
async function invariants(results) { // [{ uid, packs, cards }] solo las entregas aceptadas
  const store = h.db(), seen = new Map(), uids = [...new Set(results.map(r => r.uid))];
  const levels = [...new Set(results.flatMap(r => r.cards.map(c => c.id)))];
  let copies = 0;
  for (const uid of uids) {
    const paths = [...new Set(levels.map(id => `s0_users/${uid}/inv/${chunkOf(id)}`))];
    const chunks = await store.get(paths);
    const owned = new Set();
    for (const { data: d } of chunks.values()) for (const [id, list] of Object.entries(JSON.parse(d?.data || '{}'))) for (const s of list) {
      const serial = parseInt(s, 10), key = `${id}#${serial}`;
      assert.ok(!seen.has(key), `serie repetida ${key}`); seen.set(key, uid); owned.add(key + (s.endsWith('h') ? 'h' : ''));
      copies++;
    }
    const mine = results.filter(r => r.uid === uid);
    assert.equal(owned.size, mine.reduce((n, r) => n + r.cards.length, 0), `copias de ${uid}`);
    for (const r of mine) for (const c of r.cards) assert.ok(owned.has(`${c.id}#${c.serial}${c.holo ? 'h' : ''}`), 'carta entregada pero no guardada');
    assert.equal((await user(uid)).packs, 100 - mine.reduce((n, r) => n + r.packs, 0), `sobres de ${uid}`);
  }
  const counters = await store.get(levels.map(id => `s0_counters/${id}`));
  for (const id of levels) {
    const serials = [...seen.keys()].filter(k => k.startsWith(`${id}#`)).map(k => +k.split('#')[1]).sort((a, b) => a - b);
    assert.equal(counters.get(`s0_counters/${id}`).data.last, serials.length, `contador de ${id}`);
    assert.deepEqual(serials, serials.map((_, i) => i + 1), `huecos en ${id}`);
  }
  return { copies, levels: levels.length };
}

test('token: solo se acepta uno válido', async () => {
  const now = Math.floor(Date.now() / 1000);
  const good = await h.token('ana');
  const [head, , sig] = good.split('.');
  const bad = {
    sinToken: undefined, basura: 'abc', tres: 'a.b.c',
    algNone: await h.token('ana', {}, { alg: 'none' }), hs256: await h.token('ana', {}, { alg: 'HS256' }),
    otraAud: await h.token('ana', { aud: 'empo-e22e1' }), otroIss: await h.token('ana', { iss: 'https://securetoken.google.com/otro' }),
    caducado: await h.token('ana', { exp: now - 10 }), iatFuturo: await h.token('ana', { iat: now + 600 }),
    authFuturo: await h.token('ana', { auth_time: now + 600 }), sinSub: await h.token(''), subConBarra: await h.token('a/b'),
    claveDesconocida: await h.token('ana', {}, { kid: 'otra' }), otraFirma: await h.token('ana', {}, {}, h.otherKeys.privateKey),
    cuerpoCambiado: `${head}.${(await h.token('root')).split('.')[1]}.${sig}`,
  };
  for (const [name, tok] of Object.entries(bad)) assert.equal((await h.call('/s0/seed', { tok })).status, 401, name);
  assert.equal((await h.call('/s0/seed', { tok: good })).status, 200);
  assert.equal(await user('root'), null);
});

test('barreras: producción bloqueada y atajos solo en proyectos demo-', local, async () => {
  const tok = await h.token('ana');
  const cases = {
    produccion: { FIREBASE_PROJECT_ID: 'empo-e22e1' },
    produccionSinAtajos: { FIREBASE_PROJECT_ID: 'empo-e22e1', EMULATOR_HOST: '', JWKS_URL: '', SERVICE_ACCOUNT: '{"project_id":"empo-e22e1"}' },
    emuladorFueraDeDemo: { FIREBASE_PROJECT_ID: 'mis-pruebas' },
    cuentaDeProduccion: { FIREBASE_PROJECT_ID: 'mis-pruebas', EMULATOR_HOST: '', JWKS_URL: '', SERVICE_ACCOUNT: '{"project_id":"empo-e22e1"}' },
    sinSecreto: { FIREBASE_PROJECT_ID: 'mis-pruebas', EMULATOR_HOST: '', JWKS_URL: '' },
    sinProyecto: { FIREBASE_PROJECT_ID: '' },
  };
  for (const [name, vars] of Object.entries(cases)) assert.equal((await h.call('/s0/seed', { tok, vars })).status, 500, name);
  assert.equal((await h.call('/s0/seed', { tok, vars: { S0_ALLOW_SEED: '' } })).status, 403);
  assert.equal(await user('ana'), null, 'no se escribió nada');
});

test('peticiones: rutas, origen, tamaño y datos no válidos', async () => {
  const tok = await player('ana');
  assert.equal((await h.call('/s0/open', { tok, method: 'GET' })).status, 404);
  assert.equal((await h.call('/admin', { tok })).status, 404);
  assert.equal((await h.call('/s0/open', { tok, headers: { origin: 'https://malo.example' } })).status, 403);
  assert.equal((await h.call('/s0/open', { tok, body: 'x'.repeat(600) })).status, 413);
  assert.equal((await h.call('/s0/open', { tok, body: '{' })).status, 400);
  for (const packs of [0, -1, 11, 1.5, '1', null]) assert.equal((await h.call('/s0/open', { tok, body: { packs, requestId: rid() } })).status, 400, `packs ${packs}`);
  for (const requestId of [undefined, 'corto', 'con espacios y más', 'x'.repeat(80)]) assert.equal((await h.call('/s0/open', { tok, body: { packs: 1, requestId } })).status, 400);
  assert.equal((await h.call('/s0/seed', { tok })).status, 409, 'seed no sobrescribe');
  assert.equal((await user('ana')).packs, 100);
});

test('abrir: series desde 1, saldo exacto y sin sobres no se escribe nada', async () => {
  const tok = await player('ana');
  assert.equal((await h.open(await h.token('nadie'), 1, rid())).data.error, 'noPlayer');
  const a = await h.open(tok, 1, rid());
  assert.equal(a.status, 200); assert.equal(a.data.cards.length, 5); assert.equal(a.data.packs, 99);
  for (const id of new Set(a.data.cards.map(c => c.id))) assert.deepEqual(a.data.cards.filter(c => c.id === id).map(c => c.serial), a.data.cards.filter(c => c.id === id).map((_, i) => i + 1));
  const all = [{ uid: 'ana', packs: 1, cards: a.data.cards }];
  for (let i = 0; i < 9; i++) all.push({ uid: 'ana', packs: 10, cards: (await h.open(tok, 10, rid())).data.cards });
  assert.equal((await h.open(tok, 10, rid())).data.error, 'noPacks'); // quedan 9
  await invariants(all);
});

test('idempotencia: repetir la misma petición a la vez entrega una sola vez', { timeout: 120000 }, async () => {
  const tok = await player('ana'), id = rid();
  const rs = await Promise.all(Array.from({ length: 8 }, () => h.open(tok, 2, id)));
  assert.deepEqual(rs.map(r => r.status), Array(8).fill(200));
  assert.equal(rs.filter(r => !r.data.replayed).length, 1);
  for (const r of rs) assert.deepEqual(r.data.cards, rs[0].data.cards);
  assert.equal((await h.open(tok, 3, id)).data.error, 'requestReused');
  await invariants([{ uid: 'ana', packs: 2, cards: rs[0].data.cards }]);
});

test('gasto doble: 10 peticiones a la vez con saldo para 4', { timeout: 180000 }, async () => {
  const tok = await player('ana');
  const spent = [];
  for (let i = 0; i < 9; i++) spent.push({ uid: 'ana', packs: 10, cards: (await h.open(tok, 10, rid())).data.cards });
  spent.push({ uid: 'ana', packs: 6, cards: (await h.open(tok, 6, rid())).data.cards });
  const rs = await Promise.all(Array.from({ length: 10 }, () => h.open(tok, 1, rid())));
  assert.equal(rs.filter(r => r.status === 200).length, 4);
  assert.ok(rs.filter(r => r.status !== 200).every(r => r.data.error === 'noPacks'), JSON.stringify(rs.map(r => r.data.error)));
  await invariants([...spent, ...rs.filter(r => r.status === 200).map(r => ({ uid: 'ana', packs: 1, cards: r.data.cards }))]);
});

async function crowd(users, each, label) {
  const toks = await Promise.all(Array.from({ length: users }, (_, i) => player(`u${i}`)));
  const t0 = Date.now();
  const rs = await Promise.all(toks.flatMap((tok, i) => Array.from({ length: each }, async () => ({ uid: `u${i}`, ...(await h.open(tok, 1, rid())) }))));
  const done = rs.filter(r => r.status === 200);
  const inv = await invariants(done.map(r => ({ uid: r.uid, packs: 1, cards: r.data.cards })));
  const busy = rs.filter(r => r.status === 503).length;
  console.log(`# [${h.BACKEND}${h.BASE_URL ? ' + workerd' : ''}] ${label}: ${done.length}/${rs.length} entregadas, ${busy} agotaron reintentos, ` +
    `reintentos de cliente ${rs.reduce((n, r) => n + r.tries - 1, 0)}, intentos internos máx ${Math.max(...done.map(r => r.data.attempts))}, ` +
    `${inv.copies} copias, ${inv.levels} niveles, ${Date.now() - t0} ms`);
  assert.ok(rs.every(r => [200, 503].includes(r.status)), 'error inesperado');
  assert.ok(done.length >= rs.length * 0.9, 'demasiadas peticiones sin completar');
}
test('concurrencia: 8 jugadores y 40 aperturas simultáneas', { timeout: 240000 }, () => crowd(8, 5, 'grupos reales'));

test('fallo al guardar: no se descuenta ni se entrega nada', onlyFake, async () => {
  const tok = await player('ana');
  h.fake.failCommit = true;
  assert.equal((await h.open(tok, 3, rid())).status, 500);
  h.fake.failCommit = false;
  assert.equal((await user('ana')).packs, 100);
  assert.equal(h.fake.docs.size, 1);
});

test('respuesta perdida después de guardar: no entrega dos veces', onlyFake, async () => {
  const tok = await player('ana');
  h.fake.loseReply = true;
  const r = await h.open(tok, 2, rid());
  assert.equal(r.status, 200); assert.equal(r.data.replayed, true);
  await invariants([{ uid: 'ana', packs: 2, cards: r.data.cards }]);
});

// Máximo choque: un solo nivel por rareza (solo se puede forzar con S0_TINY_POOLS)
test('concurrencia extrema: todos compiten por los mismos 7 contadores', { timeout: 240000, skip: h.BASE_URL ? 'se ejecuta aparte' : false }, async () => {
  const vars = { S0_TINY_POOLS: '1' };
  const toks = await Promise.all(Array.from({ length: 6 }, (_, i) => player(`u${i}`)));
  const rs = await Promise.all(toks.flatMap((tok, i) => Array.from({ length: 4 }, async () => ({ uid: `u${i}`, ...(await h.open(tok, 1, rid(), vars)) }))));
  const done = rs.filter(r => r.status === 200);
  const inv = await invariants(done.map(r => ({ uid: r.uid, packs: 1, cards: r.data.cards })));
  console.log(`# [${h.BACKEND}] contadores compartidos: ${done.length}/${rs.length} entregadas, reintentos de cliente ${rs.reduce((n, r) => n + r.tries - 1, 0)}, ${inv.copies} copias en ${inv.levels} niveles`);
  assert.ok(rs.every(r => [200, 503].includes(r.status)));
});
