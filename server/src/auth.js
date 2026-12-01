// Verificación del token de Firebase Auth con WebCrypto (sin dependencias).
const SKEW = 60; // segundos de tolerancia de reloj
const cache = new Map(); // url -> { keys, until, fetched }

export class AuthError extends Error {}
const deny = why => { throw new AuthError(why); };

export const b64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const json = part => JSON.parse(new TextDecoder().decode(b64url(part)));

async function keyFor(url, kid) {
  let entry = cache.get(url);
  const now = Date.now();
  // se vuelve a pedir al caducar, o como mucho una vez por minuto si aparece una clave nueva
  if (!entry || now > entry.until || (!entry.keys.has(kid) && now - entry.fetched > 60000)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`claves públicas: ${res.status}`);
    const { keys } = await res.json();
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 300);
    entry = { keys: new Map(keys.map(k => [k.kid, k])), until: now + maxAge * 1000, fetched: now };
    cache.set(url, entry);
  }
  const jwk = entry.keys.get(kid);
  if (!jwk) deny('clave desconocida');
  return crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

export async function verifyIdToken(token, { projectId, jwksUrl }, now = Math.floor(Date.now() / 1000)) {
  if (typeof token !== 'string' || token.length > 4096) deny('sin token');
  const parts = token.split('.');
  if (parts.length !== 3) deny('formato');
  let header, body, signature;
  try { [header, body, signature] = [json(parts[0]), json(parts[1]), b64url(parts[2])]; } catch { deny('formato'); }
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string') deny('algoritmo');
  const key = await keyFor(jwksUrl, header.kid);
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, signed)) deny('firma');
  if (body.aud !== projectId) deny('aud');
  if (body.iss !== `https://securetoken.google.com/${projectId}`) deny('iss');
  if (!(Number.isFinite(body.exp) && body.exp > now)) deny('caducado');
  if (!(Number.isFinite(body.iat) && body.iat <= now + SKEW)) deny('iat');
  if (!(Number.isFinite(body.auth_time) && body.auth_time <= now + SKEW)) deny('auth_time');
  if (typeof body.sub !== 'string' || !body.sub || body.sub.length > 128 || body.sub.includes('/')) deny('sub');
  return body.sub;
}
