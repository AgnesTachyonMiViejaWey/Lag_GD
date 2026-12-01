// Barreras para que el prototipo no pueda tocar datos reales.
export const PRODUCTION_PROJECTS = ['empo-e22e1'];
const GOOGLE_JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export function config(env) {
  const projectId = String(env.FIREBASE_PROJECT_ID || '');
  if (!/^[a-z0-9-]{4,40}$/.test(projectId)) throw new Error('config: falta FIREBASE_PROJECT_ID');
  if (PRODUCTION_PROJECTS.includes(projectId)) throw new Error('config: S0 no puede usar el proyecto de producción');
  // Los atajos de emulador solo valen con proyectos "demo-", que no existen en la nube
  const demo = projectId.startsWith('demo-');
  if (!demo && (env.EMULATOR_HOST || env.JWKS_URL || env.S0_TINY_POOLS)) throw new Error('config: opciones de emulador fuera de un proyecto demo-');
  let account = null;
  if (!env.EMULATOR_HOST) {
    try { account = JSON.parse(env.SERVICE_ACCOUNT); } catch { throw new Error('config: falta el secreto SERVICE_ACCOUNT'); }
    if (account.project_id !== projectId || PRODUCTION_PROJECTS.includes(account.project_id)) {
      throw new Error('config: la cuenta de servicio no es del proyecto de pruebas');
    }
  }
  return {
    projectId, account,
    emulator: env.EMULATOR_HOST || null,
    jwksUrl: env.JWKS_URL || GOOGLE_JWKS,
    origin: env.ALLOWED_ORIGIN || '',
    allowSeed: env.S0_ALLOW_SEED === '1',
    tinyPools: env.S0_TINY_POOLS === '1',
  };
}
