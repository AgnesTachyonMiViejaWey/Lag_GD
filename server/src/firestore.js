/* Cliente mínimo de la API REST de Firestore.
   Concurrencia optimista: se lee sin bloquear y cada escritura exige que el documento siga en la
   misma versión (updateTime) o que siga sin existir. El commit es atómico: o entra todo o nada. */
import { accessToken } from './google.js';

export class Contention extends Error {}
const TIMEOUT = 8000; // ms por llamada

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
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (res.ok) return res.json();
    const text = await res.text();
    // otra petición cambió un documento antes: se vuelve a leer y se reintenta
    if (method === 'commit' && (res.status === 409 || /ABORTED|FAILED_PRECONDITION|ALREADY_EXISTS|lock timeout/i.test(text))) {
      throw new Contention(text.slice(0, 200));
    }
    throw new Error(`firestore ${method}: ${res.status} ${text.slice(0, 200)}`);
  }
  const name = path => `${root}/${path}`;

  return {
    stats,
    // Devuelve un Map ruta -> { data, version } (data null si no existe)
    async get(paths) {
      const rows = await call('batchGet', { documents: paths.map(name) });
      const out = new Map();
      for (const row of rows) {
        if (row.found) {
          const data = Object.fromEntries(Object.entries(row.found.fields || {}).map(([k, v]) => [k, decode(v)]));
          out.set(row.found.name.slice(root.length + 1), { data, version: row.found.updateTime });
        } else if (row.missing) out.set(row.missing.slice(root.length + 1), { data: null, version: null });
      }
      stats.reads += paths.length;
      if (out.size !== paths.length) throw new Error('firestore batchGet: respuesta incompleta');
      return out;
    },
    // docs: [ruta, datos, versión leída]  (versión null = el documento no debe existir)
    async commit(docs) {
      const writes = docs.map(([path, data, version]) => ({
        update: { name: name(path), fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, encode(v)])) },
        currentDocument: version ? { updateTime: version } : { exists: false },
      }));
      await call('commit', { writes });
      stats.writes += writes.length;
    },
  };
}
