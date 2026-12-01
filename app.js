'use strict';
const API = 'https://api.aredl.net/v2/api/aredl/levels';
const THUMBS = 'https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/main/levels/full';
const REFRESH_MS = 30 * 60 * 1000;
const KEY = 'demon-gacha-v1';
// max = última posición de la lista incluida en la rareza
const RARITIES = [
  { max: Infinity, chance: 66,   dup: 2 },   // Común
  { max: 600,      chance: 24,   dup: 4 },   // Rara
  { max: 200,      chance: 7.5,  dup: 10 },  // Épica
  { max: 75,       chance: 2,    dup: 30 },  // Legendaria
  { max: 25,       chance: 0.4,  dup: 100 }, // Mítica
  { max: 10,       chance: 0.08, dup: 250 }, // Suprema
  { max: 1,        chance: 0.02, dup: 500 }, // solo el top 1 actual
];
const SPECIAL = 4; // desde Mítica
const HOLO_CHANCE = 5; // % de que una carta de cualquier rareza salga holo
const PITY = 60;       // cartas sin Legendaria o mejor antes de garantizarla
const PER_PACK = 5;    // cartas por sobre
const MAX_OPEN = 100;  // sobres que se abren de una vez (para no trabar el celular)

const $ = s => document.querySelector(s);
const pref = k => { try { return localStorage.getItem(k); } catch { return null; } };
const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
let lang = pref('demon-gacha-lang') || (navigator.language.startsWith('es') ? 'es' : 'en');
if (!STRINGS[lang]) lang = 'es';
const t = (k, ...a) => typeof STRINGS[lang][k] === 'function' ? STRINGS[lang][k](...a) : STRINGS[lang][k];
const rName = r => t('rarities')[r];
let statusMsg = ['loading'], lastPull = [], lastVs = null;
// online.js asigna estos ganchos cuando hay sesión de Google
// loading: aún no se sabe si hay sesión; abrir ahora se perdería al cargar la cuenta
const online = { save: null, render() {}, loading: Boolean(window.FIREBASE_CONFIG) };
/* Estado de la sesión: checking | loading | error | offline | ready.
   Hasta "ready" no se muestra el juego ni se puede abrir nada. */
const SLOW_AFTER = 12000;
let sessionState = ['checking'], slowTimer = 0;
function session(state, detail) {
  sessionState = [state, detail];
  online.loading = state !== 'ready';
  document.documentElement.dataset.session = state;
  clearTimeout(slowTimer);
  if (state === 'checking' || state === 'loading') {
    // si no responde, se ofrece reintentar; se sigue esperando, sin pasar a invitado
    slowTimer = setTimeout(() => { sessionState = [state, 'slow']; showSession(); }, SLOW_AFTER);
  }
  if (state !== 'ready' && typeof game !== 'undefined' && game && !game.over) { game = null; draw('start'); }
  showSession();
}
function showSession() {
  const [state, detail] = sessionState;
  if (state === 'ready') return;
  const failed = state === 'error' || state === 'offline', slow = detail === 'slow';
  $('#sessionmsg').textContent = failed ? t(state === 'error' ? 'sError' : 'sOffline', detail)
    : t(slow ? 'sSlow' : state === 'loading' ? 'sLoading' : 'sChecking');
  $('#session').classList.toggle('stopped', failed);
  $('#sretry').hidden = !failed && !slow;
  $('#slogout').hidden = !(online.signedIn?.() && (failed || slow));
}
// La línea de estado solo aparece mientras carga o si falla
function showStatus() {
  const [key] = statusMsg;
  $('#status').hidden = key !== 'loading' && key !== 'failed';
  $('#status').textContent = $('#status').hidden ? '' : t(key);
}
let levels = [], byId = new Map(), pools = [], shown = 30;

const FREE_START = 10;           // sobres gratis al empezar
const FREE_EVERY = 10 * 60000;   // luego, 1 cada 10 minutos
const FREE_CAP = 10;             // máximo acumulado
const fresh = () => ({ coins: 1000, cards: {}, holo: {}, pity: 0, daily: '', packs: FREE_START, packAt: Date.now() });
function clean(s) {
  if (!s || !Number.isFinite(s.coins) || typeof s.cards !== 'object' || !s.cards) return null;
  const cards = {};
  for (const [id, n] of Object.entries(s.cards)) if (Number.isInteger(n) && n > 0) cards[id] = n;
  // holo = cuántas de esas copias son holo
  const holo = {};
  for (const [id, n] of Object.entries(s.holo || {})) if (Number.isInteger(n) && n > 0 && cards[id]) holo[id] = Math.min(n, cards[id]);
  // las partidas anteriores no tenían sobres gratis: reciben los iniciales
  const packs = Number.isInteger(s.packs) ? Math.max(s.packs, 0) : FREE_START;
  const packAt = Number.isFinite(s.packAt) ? Math.min(s.packAt, Date.now()) : Date.now();
  return { coins: Math.max(0, Math.floor(s.coins)), cards, holo, pity: Number(s.pity) || 0, daily: String(s.daily || ''), packs, packAt };
}
let state = fresh();
try { state = clean(JSON.parse(localStorage.getItem(KEY))) || state; } catch {}
// Suma los sobres ganados con el tiempo (también con el juego cerrado)
function accrue() {
  const now = Date.now();
  const n = Math.floor((now - state.packAt) / FREE_EVERY);
  if (n > 0) {
    if (state.packs < FREE_CAP) state.packs = Math.min(FREE_CAP, state.packs + n);
    state.packAt += n * FREE_EVERY;
  }
  if (state.packs >= FREE_CAP) state.packAt = now; // lleno: el reloj no corre
}
function movedGuest() {
  try { return Boolean(JSON.parse(pref(KEY)).moved); } catch { return false; }
}
function save() {
  if (online.loading) return;
  if (online.save) online.save();
  else setPref(KEY, JSON.stringify({ ...state, moved: movedGuest() }));
  header();
}

const rarityOf = l => {
  if (l.status === 'Legacy') return 0;
  for (let r = RARITIES.length - 1; r >= 0; r--) if (l.position <= RARITIES[r].max) return r;
  return 0;
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function card(l, { count, hidePos, holo, tag = 'div', note } = {}) {
  const r = rarityOf(l);
  const c = el(tag, hidePos ? 'card' : `card r${r}`);
  const art = el('div', 'art', l.name.slice(0, 2));
  art.style.setProperty('--h', Number(l.level_id) % 360);
  const img = el('img');
  img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
  const id = Number(l.level_id);
  const sources = [`${THUMBS}/${id}.webp`, `https://levelthumbs.prevter.me/thumbnail/${id}`];
  img.onerror = () => sources.length ? img.src = sources.shift() : img.remove();
  img.src = sources.shift();
  art.append(img);
  c.append(art, el('strong', '', l.name));
  if (holo) { c.classList.add('holo'); c.append(el('span', 'holotag', 'HOLO')); }
  if (!hidePos) {
    c.append(el('b', 'r', rName(r)),
      el('small', '', `#${l.position} · ${l.points} pts`),
      el('small', '', `ID ${l.level_id}`));
  }
  if (count > 1) c.append(el('span', 'count', `×${count}`));
  if (note) c.append(el('small', '', note));
  return c;
}

/* ---------- Datos y autoactualización ---------- */
function valid(list) {
  return Array.isArray(list) && list.length >= 500 &&
    list.every(l => l && l.id && typeof l.name === 'string' && Number.isInteger(l.position));
}
function use(list, ...msg) {
  levels = [...list].sort((a, b) => a.position - b.position);
  byId = new Map(levels.map(l => [l.id, l]));
  pools = RARITIES.map(() => []);
  levels.forEach(l => pools[rarityOf(l)].push(l));
  statusMsg = msg; showStatus();
  header(); album(); showPull(); online.render();
  if (!$('#versus').children.length) versus();
}
async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
let live = false;
async function refresh() {
  try {
    const list = await getJSON(API);
    if (!valid(list)) throw new Error('datos inválidos');
    live = true;
    use(list, 'live', new Date());
  } catch {
    if (live) return; // conservar la última lista en vivo
    try {
      const d = await getJSON('data/aredl.json');
      if (!valid(d.levels)) throw new Error('copia inválida');
      use(d.levels, 'saved', d.updated);
    } catch {
      if (!levels.length) { statusMsg = ['failed']; showStatus(); }
    }
  }
}

/* ---------- Sobres ---------- */
function roll(minRarity = 0, maxRarity = RARITIES.length - 1) {
  const opts = RARITIES.map((r, i) => ({ i, w: i >= minRarity && i <= maxRarity && pools[i].length ? r.chance : 0 }));
  let x = Math.random() * opts.reduce((s, o) => s + o.w, 0);
  const pick = opts.find(o => o.w && (x -= o.w) < 0) || opts.filter(o => o.w).pop();
  const pool = pools[pick.i];
  return pool[Math.floor(Math.random() * pool.length)];
}
let lastHit = null; // última Legendaria o mejor, para que no salga dos veces seguidas
function pull(n, cost, free = false) {
  accrue();
  if (online.loading || !levels.length || (free ? n < 1 || state.packs < n : state.coins < cost)) return;
  if (free) state.packs -= n;
  else state.coins -= cost;
  const out = [], total = n * PER_PACK;
  for (let k = 0; k < total; k++) {
    // las garantías dan exactamente Legendaria o Épica, sin inflar las más raras
    let only = null;
    if (state.pity >= PITY - 1) only = 3;
    else if (n >= 10 && k === total - 1 && !out.some(o => rarityOf(o.l) >= 2)) only = 2;
    let l = only === null ? roll() : roll(only, only);
    const r = rarityOf(l);
    if (r >= 3) {
      // misma rareza (las probabilidades no cambian), pero otra carta
      if (l.id === lastHit && pools[r].length > 1) {
        const others = pools[r].filter(o => o.id !== lastHit);
        l = others[Math.floor(Math.random() * others.length)];
      }
      lastHit = l.id;
    }
    state.pity = r >= 3 ? 0 : state.pity + 1;
    const dup = state.cards[l.id] > 0;
    state.cards[l.id] = (state.cards[l.id] || 0) + 1;
    if (dup) state.coins += RARITIES[r].dup;
    const holo = Math.random() * 100 < HOLO_CHANCE;
    if (holo) state.holo[l.id] = (state.holo[l.id] || 0) + 1;
    out.push({ l, dup, holo, copies: state.cards[l.id], up: false }); // salen boca abajo
  }
  lastPull = out;
  showPull(); save(); album(); openPack(free);
}
// Cartas boca abajo: se voltean una a una o todas a la vez
function showPull() {
  $('#result').replaceChildren(...lastPull.map((item, n) => {
    const r = rarityOf(byId.get(item.l.id) || item.l);
    const flip = el('button', `flip r${r}${item.up ? ' up' : ''}`);
    flip.type = 'button';
    flip.style.setProperty('--n', Math.min(n, 12)); // reparto escalonado
    const back = el('span', 'back'), img = el('img');
    img.src = 'demon.svg'; img.alt = '';
    back.append(img);
    const now = byId.get(item.l.id) || item.l;
    const front = card(now, { tag: 'span', holo: item.holo, note: item.dup ? t('dup', item.copies, RARITIES[rarityOf(now)].dup) : t('isNew') });
    const inner = el('span', 'inner');
    inner.append(back, front);
    flip.append(inner);
    const label = () => {
      front.setAttribute('aria-hidden', !item.up);
      if (item.up) flip.removeAttribute('aria-label');
      else flip.setAttribute('aria-label', t('hidden'));
    };
    flip.onclick = () => {
      if (item.up) return;
      item.up = true;
      if (r >= SPECIAL) flip.classList.add('special'); // Mítica o mejor: animación
      flip.classList.add('up'); label(); count();
    };
    label();
    return flip;
  }));
  count();
}
function count() {
  const up = lastPull.filter(o => o.up).length;
  $('#counter').textContent = t('counter', lastPull.length / PER_PACK, up, lastPull.length);
  $('#skip').hidden = up === lastPull.length;
}
/* 3D y holo: la carta se inclina hacia el dedo o el ratón */
const untilt = keep => document.querySelectorAll('.tilt').forEach(e => {
  if (e === keep) return;
  e.classList.remove('tilt');
  e.querySelector('.card')?.classList.remove('touching');
  e.classList.remove('touching');
});
const tiltMove = e => {
  const box = e.target.closest?.('.flip') || e.target.closest?.('.card');
  untilt(box);
  if (!box || box.closest('#versus')) return;
  const r = box.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  const c = box.matches('.card') ? box : box.querySelector('.card');
  box.classList.add('tilt');
  box.style.setProperty('--rx', `${((.5 - y) * 26).toFixed(1)}deg`);
  box.style.setProperty('--ry', `${((x - .5) * 26).toFixed(1)}deg`);
  box.style.setProperty('--px', (x - .5).toFixed(2));
  box.style.setProperty('--py', (y - .5).toFixed(2));
  c.classList.add('touching');
  c.style.setProperty('--mx', `${Math.round(x * 100)}%`);
  c.style.setProperty('--my', `${Math.round(y * 100)}%`);
};
document.addEventListener('pointermove', tiltMove, { passive: true });
document.addEventListener('pointerdown', tiltMove, { passive: true });
['pointerup', 'pointercancel'].forEach(type => document.addEventListener(type, () => untilt(), { passive: true }));

/* Deslizar el sobre para abrirlo (Enter o espacio también sirven) */
function swipe(button, open) {
  let from = null;
  button.addEventListener('pointerdown', e => { from = e.clientX; button.setPointerCapture(e.pointerId); });
  button.addEventListener('pointermove', e => {
    if (from !== null) button.style.translate = `${Math.max(-60, Math.min(60, e.clientX - from))}px`;
  });
  const end = e => {
    const far = from !== null && e.type === 'pointerup' && Math.abs(e.clientX - from) > 50;
    from = null; button.style.translate = '';
    if (far && !button.disabled) open();
  };
  button.addEventListener('pointerup', end);
  button.addEventListener('pointercancel', end);
  button.onclick = e => { if (e.detail === 0) open(); }; // teclado
}
// Apertura como un sobre físico: se rompe la tira de arriba deslizando el dedo
let reveal = 0;
function openPack(free) {
  const box = $('#opening'), pack = $('#anim');
  clearTimeout(reveal);
  box.classList.remove('reveal');
  pack.className = free ? 'free' : 'paid';
  pack.style.setProperty('--p', 0);
  const packs = lastPull.length / PER_PACK;
  $('#animcount').textContent = packs > 1 ? `×${packs}` : '';
  box.showModal();
}
function tear() {
  const pack = $('#anim');
  if (pack.classList.contains('torn')) return;
  pack.classList.remove('dragging');
  pack.classList.add('torn');
  reveal = setTimeout(() => $('#opening').classList.add('reveal'), 800);
}
function skip() {
  clearTimeout(reveal);
  $('#opening').classList.add('reveal');
  [...$('#result').children].forEach((flip, i) => { lastPull[i].up = true; flip.classList.add('up'); flip.querySelector('.card').removeAttribute('aria-hidden'); flip.removeAttribute('aria-label'); });
  count();
}
(() => {
  const pack = $('#anim');
  let from = null, p = 0;
  pack.addEventListener('pointerdown', e => {
    if (pack.classList.contains('torn')) return;
    from = e.clientX; p = 0;
    pack.setPointerCapture(e.pointerId);
    pack.classList.add('dragging');
  });
  pack.addEventListener('pointermove', e => {
    if (from === null || pack.classList.contains('torn')) return;
    const dx = e.clientX - from;
    p = Math.min(1, Math.abs(dx) / (pack.offsetWidth * .7));
    pack.style.setProperty('--dir', dx < 0 ? -1 : 1);
    pack.style.setProperty('--p', p);
    if (p >= 1) { from = null; tear(); }
  });
  const end = e => {
    if (from === null) return;
    from = null;
    pack.classList.remove('dragging');
    if (e.type === 'pointerup' && p >= .65) tear();
    else pack.style.setProperty('--p', 0);
  };
  pack.addEventListener('pointerup', end);
  pack.addEventListener('pointercancel', end);
  pack.onclick = e => { if (e.detail === 0) tear(); }; // teclado
})();
/* Notificación estilo celular */
const BAD = ['netError', 'denied', 'badCode', 'noCard', 'gone', 'conflict', 'noCode', 'usedUp', 'already', 'exists', 'badFormat', 'badNumbers', 'pickBoth', 'needEmail', 'needPass', 'needName', 'emailUsed', 'badLogin', 'adminLost', 'adminDenied'];
function toast(key, ...args) {
  const text = t(key, ...args);
  const box = $('#toasts');
  [...box.children].filter(c => c.dataset.text === text).forEach(c => c.remove());
  const note = el('button', BAD.includes(key) ? 'toast bad' : 'toast');
  note.type = 'button'; note.dataset.text = text;
  const body = el('span');
  body.append(el('small', '', `Demon Gacha · ${t('now')}`), el('span', '', text));
  note.append(el('i', '', BAD.includes(key) ? '⚠️' : '✅'), body);
  note.onclick = () => note.remove();
  box.prepend(note);
  while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => note.remove(), BAD.includes(key) ? 7000 : 4500);
}
const today = () => new Date().toLocaleDateString('sv');
function freeButtons() {
  accrue();
  const n = Math.min(state.packs, MAX_OPEN);
  const wait = online.loading || !levels.length;
  $('#free1').disabled = $('#freeall').disabled = wait || !n;
  $('#pull1').disabled = wait || state.coins < 100;
  $('#pull10').disabled = wait || state.coins < 900;
  $('#freecount').textContent = `×${state.packs}`;
  $('#freeall').textContent = t('freeAll', n);
  const s = Math.max(0, Math.ceil((state.packAt + FREE_EVERY - Date.now()) / 1000));
  const clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const full = state.packs >= FREE_CAP;
  $('#packnum').textContent = `${state.packs}/${FREE_CAP}`;
  $('#freeinfo').textContent = full ? t('freeFull') : t('freeInfo', clock);
  // el anillo se llena según el tiempo que falta para el siguiente sobre
  $('#ring').style.setProperty('--p', full ? 1 : Math.max(0, 1 - s * 1000 / FREE_EVERY));
}
function header() {
  freeButtons();
  $('#coins').textContent = t('coins', state.coins);
  const claimed = state.daily >= today();
  $('#daily').disabled = claimed;
  $('#daily').textContent = t(claimed ? 'claimed' : 'claim');
  $('#pity').textContent = t('pity', Math.max(1, PITY - state.pity));
}

/* ---------- Álbum ---------- */
function album() {
  if ($('#album').hidden) return; // se dibuja al abrir la pestaña
  const mine = Object.keys(state.cards).map(id => byId.get(id)).filter(Boolean);
  $('#progress').textContent = t('progress', mine.length, levels.length);
  const q = $('#search').value.trim().toLowerCase(), f = $('#filter').value;
  const list = mine
    .filter(l => l.name.toLowerCase().includes(q) &&
      (f === '' || (f === 'dup' ? state.cards[l.id] > 1 : f === 'holo' ? state.holo[l.id] > 0 : rarityOf(l) === +f)))
    .sort((a, b) => a.position - b.position)
    // la versión holo y la normal se muestran por separado
    .flatMap(l => {
      const holo = state.holo[l.id] || 0, normal = state.cards[l.id] - holo;
      return [holo && { l, holo: true, n: holo }, normal && f !== 'holo' && { l, holo: false, n: normal }].filter(Boolean);
    });
  $('#owned').replaceChildren(...list.slice(0, shown).map(({ l, holo, n }) => {
    const c = card(l, { count: n, holo });
    if (state.cards[l.id] > 1) {
      const b = el('button', 'tradeit', t('tradeIt'));
      b.type = 'button';
      b.onclick = () => tradeCard(holo ? `${l.id}|h` : l.id);
      c.append(b);
    }
    return c;
  }));
  if (!list.length) $('#owned').textContent = t(mine.length ? 'noMatch' : 'empty');
  $('#more').hidden = list.length <= shown;
}

// Desde el álbum: abre Tradeos con la carta repetida ya elegida
function tradeCard(id) {
  document.querySelector('nav button[data-tab="trades"]').click();
  $('#give').value = id;
  scrollTo(0, 0);
}

/* ---------- Minijuego: ¿cuál es más difícil? ---------- */
let streak = 0, locked = false;
function versus() {
  const main = levels.filter(l => l.status !== 'Legacy');
  const a = Math.floor(Math.random() * main.length);
  let b;
  do b = Math.floor(Math.random() * main.length); while (b === a);
  const pair = [main[a], main[b]];
  locked = false;
  $('#versus').replaceChildren(...pair.map((l, i) => {
    const c = card(l, { hidePos: true, tag: 'button' });
    c.onclick = () => {
      if (locked) return;
      locked = true;
      const win = l.position < pair[1 - i].position;
      streak = win ? streak + 1 : 0;
      const prize = win ? 25 + 5 * Math.min(streak - 1, 10) : 0;
      state.coins += prize; save();
      lastVs = { win, prize, pair }; showVs();
      setTimeout(versus, 1400);
    };
    return c;
  }));
}

function showVs() {
  const parts = lastVs ? [lastVs.win ? t('right', lastVs.prize) : t('wrong'), lastVs.pair.map(p => `${p.name} #${p.position}`).join(' vs ')] : [];
  $('#vsmsg').textContent = [...parts, t('streak', streak)].join(' · ');
}

/* ---------- Minijuego: salta los pinchos ---------- */
const cv = $('#run'), g = cv.getContext('2d');
const GROUND = 150, SIZE = 24, PX = 60;
let game = null, runMsg = ['start'], parts = [], scroll = 0, best = Number(pref('demon-gacha-best')) || 0;
const STARS = Array.from({ length: 30 }, (_, i) => ({ x: (i * 97) % 480, y: 6 + (i * 53) % 90, r: i % 3 ? 1 : 1.7 }));
const sound = name => window.sfx?.play(name);

function spawn(x, y, n, color, v = 160) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = v * (0.3 + Math.random());
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, age: 0, life: 0.5 + Math.random() * 0.4, c: color });
  }
}
function stepParts(dt) {
  for (const p of parts) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; }
  parts = parts.filter(p => p.age < p.life);
}
// Cubo con cara que gira al saltar
function cube(x, y, rot) {
  const h = SIZE / 2;
  g.save();
  g.translate(x + h, y + h); g.rotate(rot);
  const fill = g.createLinearGradient(-h, -h, h, h);
  fill.addColorStop(0, '#ffe066'); fill.addColorStop(1, '#ff9f1c');
  g.fillStyle = fill; g.strokeStyle = '#2b1a00'; g.lineWidth = 2.5; g.lineJoin = 'round';
  g.beginPath(); g.rect(-h, -h, SIZE, SIZE); g.fill(); g.stroke();
  g.fillStyle = '#2b1a00';
  g.fillRect(-7, -6, 5, 6); g.fillRect(3, -6, 5, 6); // ojos
  g.fillRect(-6, 5, 12, 3);                          // boca
  g.fillStyle = '#fff';
  g.fillRect(-6, -6, 2, 2); g.fillRect(4, -6, 2, 2); // brillo
  g.restore();
}
function spike(x) {
  g.save();
  const fill = g.createLinearGradient(0, GROUND - 24, 0, GROUND);
  fill.addColorStop(0, '#ff8a99'); fill.addColorStop(1, '#c4122f');
  g.shadowColor = '#ff3d5e'; g.shadowBlur = 10;
  g.fillStyle = fill; g.strokeStyle = '#2b0610'; g.lineWidth = 2.5; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(x, GROUND); g.lineTo(x + 12, GROUND - 24); g.lineTo(x + 24, GROUND); g.closePath();
  g.fill(); g.shadowBlur = 0; g.stroke();
  g.fillStyle = '#ffffff40';
  g.beginPath(); g.moveTo(x + 12, GROUND - 19); g.lineTo(x + 17, GROUND - 4); g.lineTo(x + 12, GROUND - 4); g.fill();
  g.restore();
}
function draw(...msg) {
  if (msg.length) runMsg = msg;
  const W = cv.width, H = cv.height;
  const sky = g.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, '#150d33'); sky.addColorStop(1, '#3b1c63');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffffffcc';
  for (const s of STARS) g.fillRect(((s.x - scroll * 0.05) % W + W) % W, s.y, s.r, s.r);
  // colinas con parallax
  g.fillStyle = '#2b1858'; g.beginPath(); g.moveTo(0, GROUND);
  for (let x = 0; x <= W; x += 10) g.lineTo(x, GROUND - 30 - 16 * Math.sin((x + scroll * 0.15) / 38));
  g.lineTo(W, GROUND); g.fill();
  g.fillStyle = '#3a2272'; g.beginPath(); g.moveTo(0, GROUND);
  for (let x = 0; x <= W; x += 10) g.lineTo(x, GROUND - 12 - 10 * Math.sin((x + scroll * 0.4) / 22 + 2));
  g.lineTo(W, GROUND); g.fill();
  // suelo de bloques que avanza
  const off = scroll % 40;
  for (let x = -off, i = Math.floor(scroll / 40); x < W; x += 40, i++) {
    g.fillStyle = i % 2 ? '#2a2048' : '#231a3f'; g.fillRect(x, GROUND, 40, H - GROUND);
    g.fillStyle = '#ffffff12'; g.fillRect(x, GROUND + 3, 1, H - GROUND);
  }
  g.fillStyle = '#b45cff'; g.fillRect(0, GROUND, W, 3);
  g.fillStyle = '#ffffff55'; g.fillRect(0, GROUND, W, 1);
  for (const s of game ? game.spikes : []) spike(s.x);
  for (const p of parts) { g.globalAlpha = Math.max(0, 1 - p.age / p.life); g.fillStyle = p.c; g.fillRect(p.x, p.y, 4, 4); }
  g.globalAlpha = 1;
  if (!(game && game.over)) cube(PX, game ? game.y : GROUND - SIZE, game ? game.rot : 0);
  g.textAlign = 'center'; g.font = 'bold 16px system-ui';
  g.lineWidth = 4; g.lineJoin = 'round'; g.strokeStyle = '#000a'; g.fillStyle = '#fff';
  const text = t(...runMsg);
  g.strokeText(text, W / 2, 28); g.fillText(text, W / 2, 28);
  g.textAlign = 'right'; g.font = '13px system-ui';
  const record = `★ ${best}`;
  g.strokeText(record, W - 10, 50); g.fillText(record, W - 10, 50);
}
// Sigue animando las partículas después de chocar
function fx(from) {
  let last = from;
  const step = now => {
    const dt = Math.min((now - last) / 1000, 0.033); last = now;
    stepParts(dt); draw();
    if (parts.length && game && game.over) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function tick(now) {
  if (!game || game.over) return;
  const dt = Math.min((now - game.t) / 1000, 0.033);
  game.t = now;
  const speed = 220 + game.score * 6;
  scroll += speed * dt;
  game.vy += 1500 * dt;
  game.y = Math.min(game.y + game.vy * dt, GROUND - SIZE);
  if (game.y < GROUND - SIZE) game.rot += dt * 5; // gira en el aire
  else {
    game.vy = 0;
    const quarter = Math.PI / 2;
    game.rot = Math.round(game.rot / quarter) * quarter; // aterriza plano
    if (Math.random() < 0.6) parts.push({ x: PX + 2, y: GROUND - 3, vx: -speed * 0.4, vy: -30 - Math.random() * 40, age: 0, life: 0.35, c: '#ffb52e' });
  }
  for (const s of game.spikes) {
    s.x -= speed * dt;
    if (!s.done && s.x + 24 < PX) { s.done = true; game.score++; state.coins += 10; save(); sound('point'); }
  }
  game.spikes = game.spikes.filter(s => s.x > -30);
  const last = game.spikes[game.spikes.length - 1];
  if (!last || last.x < game.next) {
    game.spikes.push({ x: cv.width + 10 });
    game.next = cv.width - speed * (0.8 + Math.random() * 0.7);
  }
  // colisión con margen para que el borde del pincho perdone un poco
  if (game.spikes.some(s => s.x + 18 > PX && s.x + 6 < PX + SIZE && game.y + SIZE > GROUND - 16)) {
    const score = game.score;
    if (score > best) { best = score; setPref('demon-gacha-best', best); }
    spawn(PX + SIZE / 2, game.y + SIZE / 2, 16, '#ffb52e', 230);
    spawn(PX + SIZE / 2, game.y + SIZE / 2, 8, '#ffffff', 160);
    sound('crash');
    game = { over: true, at: now, y: game.y, spikes: game.spikes };
    draw('crash', score);
    fx(now);
    return;
  }
  stepParts(dt);
  draw('spikes', game.score);
  requestAnimationFrame(tick);
}
function jump() {
  if (!game || game.over) {
    if (game && performance.now() - game.at < 500) return;
    parts = []; scroll = 0;
    game = { t: performance.now(), y: GROUND - SIZE, vy: 0, rot: 0, score: 0, spikes: [], next: 0 };
    sound('tap');
    requestAnimationFrame(tick);
  } else if (game.y >= GROUND - SIZE) { game.vy = -470; sound('jump'); }
}
cv.addEventListener('pointerdown', e => { e.preventDefault(); jump(); });
cv.addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) jump(); } });

/* ---------- Interfaz ---------- */
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== b.dataset.tab);
  $('#authbox').hidden = true;
  if (b.dataset.tab !== 'games' && game && !game.over) { game = null; draw('start'); }
  album(); online.render();
});
swipe($('#free1'), () => pull(1, 0, true));
$('#freeall').onclick = () => { accrue(); pull(Math.min(state.packs, MAX_OPEN), 0, true); };
$('#skip').onclick = skip;
setInterval(freeButtons, 1000);
swipe($('#pull1'), () => pull(1, 100));
$('#pull10').onclick = () => pull(10, 900);
$('#daily').onclick = () => { if (state.daily < today()) { state.daily = today(); state.coins += 300; save(); toast('gotDaily'); } };
$('#closeopen').onclick = () => $('#opening').close();
$('#authclose').onclick = () => { $('#authbox').hidden = true; };
$('#sretry').onclick = () => (online.retry ? online.retry() : location.reload());
$('#filter').append(new Option('', ''), new Option('', 'dup'), new Option('', 'holo'), ...RARITIES.map((r, i) => new Option('', i)));
$('#search').oninput = $('#filter').onchange = () => { shown = 30; album(); };
$('#more').onclick = () => { shown += 30; album(); };
$('#export').onclick = () => { $('#savebox').value = JSON.stringify(state); $('#savebox').select(); };
$('#import').onclick = () => {
  let s = null;
  try { s = clean(JSON.parse($('#savebox').value)); } catch {}
  if (!s) return toast('badCode');
  if (confirm(t('replace'))) { state = s; save(); album(); }
};

/* ---------- Idioma y tema ---------- */
const lightQuery = matchMedia('(prefers-color-scheme: light)');
const theme = () => document.documentElement.dataset.theme || (lightQuery.matches ? 'light' : 'dark');
const themeLabel = () => { $('#theme').textContent = t(theme() === 'dark' ? 'light' : 'dark'); };
function translate() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i]').forEach(e => e.textContent = t(e.dataset.i));
  document.querySelectorAll('[data-ph]').forEach(e => { e.placeholder = t(e.dataset.ph); e.setAttribute('aria-label', t(e.dataset.ph)); });
  [...$('#filter').options].forEach(o => o.text = o.value === '' ? t('all') : o.value === 'dup' ? t('onlyDups') : o.value === 'holo' ? 'Holo' : rName(+o.value));
  $('#odds').replaceChildren(...RARITIES.map((r, i) => {
    const range = i === 0 ? t('range0') : i === RARITIES.length - 1 ? '#1' : `#${RARITIES[i + 1].max + 1}–${r.max}`;
    return el('li', '', `${rName(i)} (${range}): ${r.chance}%`);
  }), el('li', '', t('holoOdds', HOLO_CHANCE)));
  $('#lang').textContent = t('otherLang');
  themeLabel(); header(); showStatus(); showSession(); showVs(); showPull(); draw(); online.render();
  if (levels.length) album();
}
$('#lang').onclick = () => { lang = lang === 'es' ? 'en' : 'es'; setPref('demon-gacha-lang', lang); translate(); };
$('#theme').onclick = () => {
  const next = theme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  setPref('demon-gacha-theme', next); themeLabel(); draw();
};
lightQuery.addEventListener('change', () => { themeLabel(); draw(); });

translate(); setPref(KEY, JSON.stringify({ ...state, moved: movedGuest() })); refresh();
session(window.FIREBASE_CONFIG ? 'checking' : 'ready');
setInterval(refresh, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); header(); } });
