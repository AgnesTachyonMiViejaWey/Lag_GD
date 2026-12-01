// Cliente mínimo de la API REST de Firestore: transacciones, lectura por lotes y escritura.
import { accessToken } from './google.js';

export class Contention extends Error {}

const encode = v => typeof v === 'string' ? { stringValue: v }
  : Number.isSafeInteger(v) ? { integerValue: String(v) }
  : (() => { throw new Error('tipo no admitido'); })();
const decode = f => 'integerValue' in f ? Number(f.integerValue) : f.stringValue;

export function firestore(cfg) {
  const root = `projects/${cfg.projectId}/databases/(default)/documents`;
  const base = cfg.emulator ? `http://${cfg.emulator}/v1/` : 'https://firestore.googleapis.com/v1/';
  const stats = { reads: 0, writes: 0, calls: 0 };

  async function call(method, body) {
    const token = cfg.emulator ? 'owner' : await accessToken(cfg.account);
    stats.calls++;
    const res = await fetch(`${base}${root}:${method}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();
    const text = await res.text();
    // choque entre transacciones: se puede reintentar
    if (res.status === 409 || /ABORTED|lock timeout|ALREADY_EXISTS/i.test(text)) throw new Contention(text.slice(0, 200));
    throw new Error(`firestore ${method}: ${res.status} ${text.slice(0, 200)}`);
  }
  const name = path => `${root}/${path}`;

  return {
    stats,
    async begin() { return (await call('beginTransaction', {})).transaction; },
    async rollback(transaction) { await call('rollback', { transaction }).catch(() => {}); },
    // Devuelve un Map ruta -> datos (o null si no existe)
    async get(paths, transaction) {
      const rows = await call('batchGet', { documents: paths.map(name), ...(transaction && { transaction }) });
      const out = new Map();
      for (const row of rows) {
        if (row.found) out.set(row.found.name.slice(root.length + 1), Object.fromEntries(Object.entries(row.found.fields || {}).map(([k, v]) => [k, decode(v)])));
        else if (row.missing) out.set(row.missing.slice(root.length + 1), null);
      }
      stats.reads += paths.length;
      return out;
    },
    async commit(docs, transaction, { create = false } = {}) {
      const writes = docs.map(([path, data]) => ({
        update: { name: name(path), fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, encode(v)])) },
        ...(create && { currentDocument: { exists: false } }),
      }));
      await call('commit', { writes, ...(transaction && { transaction }) });
      stats.writes += writes.length;
    },
  };
}
