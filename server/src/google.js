// Token de acceso de la cuenta de servicio (JWT firmado -> OAuth2).
const TOKEN_URL = 'https://oauth2.googleapis.com/token'; // fijo: no se toma del archivo de clave
let cached = null;
const enc = o => btoa(String.fromCharCode(...new TextEncoder().encode(typeof o === 'string' ? o : JSON.stringify(o))))
  .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

export async function accessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.email === account.client_email && cached.exp - 120 > now) return cached.token;
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: TOKEN_URL, iat: now, exp: now + 3600,
  })}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${enc2(new Uint8Array(sig))}`;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`oauth: ${res.status}`);
  const data = await res.json();
  cached = { token: data.access_token, exp: now + data.expires_in, email: account.client_email };
  return cached.token;
}
const enc2 = bytes => btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
