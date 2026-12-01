// Escrituras/lecturas por petición (exactas) y CPU en Node (solo orientativa: no es la CPU de Workers).
import * as h from '../test/harness.mjs';
import * as g from '../src/game.js';
import data from '../src/pools.json' with { type: 'json' };

const rid = () => crypto.randomUUID().replaceAll('-', '');
const root = `projects/${h.PROJECT}/databases/(default)/documents/`;
const set = (path, obj) => h.fake.docs.set(root + path, { version: 1, fields: Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }])) });
function inventory(uid, copies) {
  const ids = data.pools.flat(), chunks = {};
  for (let i = 0; i < copies; i++) { const id = ids[i % ids.length]; ((chunks[g.chunkOf(id)] ||= {})[id] ||= []).push(String(1000 + i)); }
  let biggest = 0;
  for (const [c, d] of Object.entries(chunks)) { const s = JSON.stringify(d); biggest = Math.max(biggest, s.length); set(`s0_users/${uid}/inv/${c}`, { data: s }); }
  return biggest;
}
await h.reset();
console.log('| Sobres | Copias previas | Escrituras (media / máx) | Lecturas (media) | CPU Node ms (mediana / p95) | Mayor documento de inventario |\n|---|---|---|---|---|---|');
for (const packs of [1, 10]) for (const copies of [0, 5000, 50000]) {
  await h.reset();
  const uid = 'm', tok = await h.token(uid);
  set(`s0_users/${uid}`, { packs: 100000, coins: 0, pity: 0, lastHit: '', requests: '[]' });
  const big = inventory(uid, copies);
  const N = 120, w = [], r = [], cpu = [];
  for (let i = 0; i < N; i++) {
    const before = process.cpuUsage();
    const res = await h.call('/s0/open', { tok, body: { packs, requestId: rid() } });
    const d = process.cpuUsage(before);
    if (res.status !== 200) throw new Error(res.status);
    w.push(+res.headers.get('x-s0-writes')); r.push(+res.headers.get('x-s0-reads')); cpu.push((d.user + d.system) / 1000);
  }
  cpu.sort((a, b) => a - b);
  const avg = a => (a.reduce((x, y) => x + y) / a.length).toFixed(1);
  console.log(`| ${packs} | ${copies} | ${avg(w)} / ${Math.max(...w)} | ${avg(r)} | ${cpu[N >> 1].toFixed(1)} / ${cpu[Math.floor(N * .95)].toFixed(1)} | ${(big / 1024).toFixed(1)} KB |`);
}
