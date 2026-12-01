// Entorno de pruebas: Firestore simulado en memoria, o el emulador oficial; claves de prueba propias.
import { createServer } from 'node:http';
import worker from '../src/index.js';
import { firestore } from '../src/firestore.js';

export const PROJECT = 'demo-s0';
export const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || null;
export const BASE_URL = process.env.BASE_URL || null; // Worker real en wrangler dev
export const BACKEND = EMULATOR ? 'emulador' : 'simulado';
const JWKS = EMULATOR ? 'http://127.0.0.1:8788/jwks' : 'http://jwks.test/keys';

export const env = {
  FIREBASE_PROJECT_ID: PROJECT, EMULATOR_HOST: EMULATOR || 'fake.test', JWKS_URL: JWKS,
  ALLOWED_ORIGIN: 'http://localhost:8000', S0_ALLOW_SEED: '1',
};

/* ---------- Firestore simulado (versiones por documento) ---------- */
export const fake = { docs: new Map(), failCommit: false, loseReply: false, n: 0 };
const pause = () => new Promise(r => setTimeout(r, Math.random() * 3));
async function fakeFirestore(url, init) {
  await pause();
  const method = url.slice(url.lastIndexOf(':') + 1), body = JSON.parse(init.body);
  const ok = data => new Response(JSON.stringify(data));
  const fail = (status, code) => new Response(JSON.stringify({ error: { status: code } }), { status });
  if (method === 'batchGet') {
    return ok(body.documents.map(name => {
      const d = fake.docs.get(name);
      return d ? { found: { name, fields: structuredClone(d.fields), updateTime: String(d.version) } } : { missing: name };
    }));
  }
  if (method === 'commit') {
    if (fake.failCommit) return fail(500, 'INTERNAL');
    for (const w of body.writes) {
      const d = fake.docs.get(w.update.name), want = w.currentDocument;
      if (want?.exists === false && d) return fail(409, 'ALREADY_EXISTS');
      if (want?.updateTime && String(d?.version) !== want.updateTime) return fail(400, 'FAILED_PRECONDITION');
    }
    for (const w of body.writes) fake.docs.set(w.update.name, { fields: structuredClone(w.update.fields), version: ++fake.n });
    if (fake.loseReply) { fake.loseReply = false; return fail(409, 'ABORTED'); } // se guardó, pero se pierde la respuesta
    return ok({});
  }
  return fail(404, 'NOT_FOUND');
}

/* ---------- Claves de prueba ---------- */
const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
export const keys = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
export const otherKeys = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
const KID = `kid-${Date.now()}`;
const jwks = JSON.stringify({ keys: [{ ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: KID, alg: 'RS256', use: 'sig' }] });
const b64 = x => Buffer.from(typeof x === 'string' || x instanceof ArrayBuffer ? x : JSON.stringify(x)).toString('base64url');
export async function token(uid, claims = {}, header = {}, key = keys.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', kid: KID, ...header })}.${b64({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: uid, iat: now - 5, auth_time: now - 5, exp: now + 3600, ...claims })}`;
  return `${unsigned}.${b64(await crypto.subtle.sign(RSA.name, key, new TextEncoder().encode(unsigned)))}`;
}

const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const u = String(url);
  if (u === 'http://jwks.test/keys') return Promise.resolve(new Response(jwks, { headers: { 'cache-control': 'max-age=3600' } }));
  if (u.startsWith('http://fake.test/')) return fakeFirestore(u, init);
  return realFetch(url, init);
};
let server = null;
export async function start() {
  if (!EMULATOR) return;
  server = createServer((q, r) => { r.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'max-age=3600' }); r.end(jwks); });
  await new Promise(done => server.listen(8788, '127.0.0.1', done));
}
export const stop = () => server?.close();
export async function reset() {
  fake.docs.clear(); fake.failCommit = fake.loseReply = false;
  if (EMULATOR) await realFetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
}

export async function call(path, { tok, body, vars = {}, method = 'POST', headers = {} } = {}) {
  const init = { method, headers: { ...(tok && { authorization: `Bearer ${tok}` }), ...headers }, ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body || {}) }) };
  const res = BASE_URL ? await realFetch(BASE_URL + path, init) : await worker.fetch(new Request(`http://worker.test${path}`, init), { ...env, ...vars });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: res.status, data, headers: res.headers };
}
// Igual que haría el juego: ante "ocupado", reintenta con el MISMO requestId
export async function open(tok, packs, requestId, vars) {
  for (let i = 1; ; i++) {
    const r = await call('/s0/open', { tok, body: { packs, requestId }, vars });
    if (r.status !== 503 || i === 30) return { ...r, tries: i };
    await new Promise(done => setTimeout(done, Math.random() * 200 * Math.min(i, 5)));
  }
}
export const db = () => firestore({ projectId: PROJECT, emulator: env.EMULATOR_HOST });
