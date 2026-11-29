'use strict';
const API = 'https://api.aredl.net/v2/api/aredl/levels';
const THUMBS = 'https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/main/levels/full';
const REFRESH_MS = 30 * 60 * 1000;
const KEY = 'demon-gacha-v1';
// max = última posición de la lista incluida en la rareza
const RARITIES = [
  { max: Infinity, chance: 60, dup: 2 },
  { max: 500,      chance: 26, dup: 4 },
  { max: 150,      chance: 10, dup: 10 },
  { max: 50,       chance: 3.3, dup: 30 },
  { max: 10,       chance: 0.6, dup: 100 },
  { max: 1,        chance: 0.1, dup: 400 }, // solo el top 1 actual
];
const PITY = 50;       // cartas sin Legendaria o mejor antes de garantizarla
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
const online = { save: null, render() {} };
function showStatus() {
  const [key, arg] = statusMsg;
  const text = key === 'live' ? t(key, arg.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })) : t(key, arg);
  $('#status').textContent = levels.length ? `${text} · ${levels.length} demons · Top 1: ${levels[0].name}` : text;
}
let levels = [], byId = new Map(), pools = [], shown = 60;

const FREE_START = 10;           // sobres gratis al empezar
const FREE_EVERY = 10 * 60000;   // luego, 1 cada 10 minutos
const FREE_CAP = 20;             // máximo acumulado
const fresh = () => ({ coins: 1000, cards: {}, pity: 0, daily: '', packs: FREE_START, packAt: Date.now() });
function clean(s) {
  if (!s || !Number.isFinite(s.coins) || typeof s.cards !== 'object' || !s.cards) return null;
  const cards = {};
  for (const [id, n] of Object.entries(s.cards)) if (Number.isInteger(n) && n > 0) cards[id] = n;
  // las partidas anteriores no tenían sobres gratis: reciben los iniciales
  const packs = Number.isInteger(s.packs) ? Math.max(s.packs, 0) : FREE_START;
  const packAt = Number.isFinite(s.packAt) ? Math.min(s.packAt, Date.now()) : Date.now();
  return { coins: Math.max(0, Math.floor(s.coins)), cards, pity: Number(s.pity) || 0, daily: String(s.daily || ''), packs, packAt };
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

function card(l, { count, hidePos, tag = 'div', note } = {}) {
  const r = rarityOf(l);
  const c = el(tag, hidePos ? 'card' : `card r${r}`);
  const art = el('div', 'art', l.name.slice(0, 2));
  art.style.setProperty('--h', Number(l.level_id) % 360);
  const img = el('img');
  img.alt = ''; img.loading = 'lazy';
  const id = Number(l.level_id);
  const sources = [`${THUMBS}/${id}.webp`, `https://levelthumbs.prevter.me/thumbnail/${id}`];
  img.onerror = () => sources.length ? img.src = sources.shift() : img.remove();
  img.src = sources.shift();
  art.append(img);
  c.append(art, el('strong', '', l.name));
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
function roll(minRarity = 0) {
  const opts = RARITIES.map((r, i) => ({ i, w: i >= minRarity && pools[i].length ? r.chance : 0 }));
  let x = Math.random() * opts.reduce((s, o) => s + o.w, 0);
  const pick = opts.find(o => o.w && (x -= o.w) < 0) || opts.filter(o => o.w).pop();
  const pool = pools[pick.i];
  return pool[Math.floor(Math.random() * pool.length)];
}
function pull(n, cost, free = false) {
  accrue();
  if (!levels.length || (free ? n < 1 || state.packs < n : state.coins < cost)) return;
  if (free) state.packs -= n;
  else state.coins -= cost;
  const out = [], total = n * PER_PACK;
  for (let k = 0; k < total; k++) {
    let min = 0;
    if (state.pity >= PITY - 1) min = 3;
    else if (n >= 10 && k === total - 1 && !out.some(o => rarityOf(o.l) >= 2)) min = 2;
    const l = roll(min), r = rarityOf(l);
    state.pity = r >= 3 ? 0 : state.pity + 1;
    const dup = state.cards[l.id] > 0;
    state.cards[l.id] = (state.cards[l.id] || 0) + 1;
    if (dup) state.coins += RARITIES[r].dup;
    out.push({ l, dup, up: false }); // salen boca abajo
  }
  lastPull = out;
  showPull(); save(); album(); openPack(free);
}
// Cartas boca abajo: se voltean una a una o todas a la vez
function showPull() {
  $('#result').replaceChildren(...lastPull.map(item => {
    const flip = el('button', item.up ? 'flip up' : 'flip');
    flip.type = 'button';
    const back = el('span', 'back'), img = el('img');
    img.src = 'demon.svg'; img.alt = '';
    back.append(img);
    const now = byId.get(item.l.id) || item.l;
    const front = card(now, { tag: 'span', note: item.dup ? t('dup', RARITIES[rarityOf(now)].dup) : t('isNew') });
    const inner = el('span', 'inner');
    inner.append(back, front);
    flip.append(inner);
    const label = () => {
      front.setAttribute('aria-hidden', !item.up);
      if (item.up) flip.removeAttribute('aria-label');
      else flip.setAttribute('aria-label', t('hidden'));
    };
    flip.onclick = () => { item.up = true; flip.classList.add('up'); label(); count(); };
    label();
    return flip;
  }));
  count();
}
function count() {
  const up = lastPull.filter(o => o.up).length;
  $('#counter').textContent = t('counter', lastPull.length / PER_PACK, up, lastPull.length);
  $('#flipall').disabled = up === lastPull.length;
}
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
// Animación: el sobre se sacude y luego salen las cartas
let reveal = 0;
function openPack(free) {
  const box = $('#opening');
  clearTimeout(reveal);
  box.classList.remove('reveal');
  $('#anim').className = `pack ${free ? 'free' : 'paid'}`;
  box.showModal();
  reveal = setTimeout(() => box.classList.add('reveal'), 900);
}
/* Notificación estilo celular */
const BAD = ['netError', 'denied', 'badCode', 'noCard', 'gone', 'conflict', 'noCode', 'usedUp', 'already', 'exists', 'badFormat', 'badNumbers', 'pickBoth', 'needEmail', 'needPass', 'needName', 'emailUsed', 'badLogin'];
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
  $('#free1').disabled = $('#freeall').disabled = !levels.length || !n;
  $('#freecount').textContent = `×${state.packs}`;
  $('#freeall').textContent = t('freeAll', n);
  const s = Math.max(0, Math.ceil((state.packAt + FREE_EVERY - Date.now()) / 1000));
  const clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('#freeinfo').textContent = state.packs >= FREE_CAP ? t('freeFull', FREE_CAP) : t('freeInfo', state.packs, clock);
}
function header() {
  freeButtons();
  $('#coins').textContent = t('coins', state.coins);
  $('#pull1').disabled = !levels.length || state.coins < 100;
  $('#pull10').disabled = !levels.length || state.coins < 900;
  const claimed = state.daily >= today();
  $('#daily').disabled = claimed;
  $('#daily').textContent = t(claimed ? 'claimed' : 'claim');
  $('#pity').textContent = t('pity', Math.max(1, PITY - state.pity));
}

/* ---------- Álbum ---------- */
function album() {
  const mine = Object.keys(state.cards).map(id => byId.get(id)).filter(Boolean);
  $('#progress').textContent = t('progress', mine.length, levels.length);
  const q = $('#search').value.trim().toLowerCase(), f = $('#filter').value;
  const list = mine
    .filter(l => l.name.toLowerCase().includes(q) && (f === '' || rarityOf(l) === +f))
    .sort((a, b) => a.position - b.position);
  $('#owned').replaceChildren(...list.slice(0, shown).map(l => card(l, { count: state.cards[l.id] })));
  if (!list.length) $('#owned').textContent = t(mine.length ? 'noMatch' : 'empty');
  $('#more').hidden = list.length <= shown;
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
let game = null, runMsg = ['start'];
function draw(...msg) {
  if (msg.length) runMsg = msg;
  const color = n => getComputedStyle(document.documentElement).getPropertyValue(n);
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = color('--line'); g.fillRect(0, GROUND, cv.width, 3);
  const y = game ? game.y : GROUND - SIZE;
  g.fillStyle = '#ffb52e'; g.fillRect(PX, y, SIZE, SIZE);
  g.fillStyle = '#ff3d5e';
  for (const s of game ? game.spikes : []) {
    g.beginPath(); g.moveTo(s.x, GROUND); g.lineTo(s.x + 12, GROUND - 24); g.lineTo(s.x + 24, GROUND); g.fill();
  }
  g.fillStyle = color('--text'); g.font = '16px system-ui'; g.textAlign = 'center';
  g.fillText(t(...runMsg), cv.width / 2, 28);
}
function tick(t) {
  if (!game) return;
  const dt = Math.min((t - game.t) / 1000, 0.033);
  game.t = t;
  const speed = 220 + game.score * 6;
  game.vy += 1500 * dt;
  game.y = Math.min(game.y + game.vy * dt, GROUND - SIZE);
  if (game.y === GROUND - SIZE) game.vy = 0;
  for (const s of game.spikes) {
    s.x -= speed * dt;
    if (!s.done && s.x + 24 < PX) { s.done = true; game.score++; state.coins += 10; save(); }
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
    draw('crash', score);
    game = { over: true, at: t, y: game.y, spikes: game.spikes };
    return;
  }
  draw('spikes', game.score);
  requestAnimationFrame(tick);
}
function jump() {
  if (!game || game.over) {
    if (game && performance.now() - game.at < 500) return;
    game = { t: performance.now(), y: GROUND - SIZE, vy: 0, score: 0, spikes: [], next: 0 };
    requestAnimationFrame(tick);
  } else if (game.y >= GROUND - SIZE) game.vy = -470;
}
cv.addEventListener('pointerdown', e => { e.preventDefault(); jump(); });
cv.addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) jump(); } });

/* ---------- Interfaz ---------- */
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== b.dataset.tab);
  if (b.dataset.tab !== 'games' && game && !game.over) { game = null; draw('start'); }
});
swipe($('#free1'), () => pull(1, 0, true));
$('#freeall').onclick = () => { accrue(); pull(Math.min(state.packs, MAX_OPEN), 0, true); };
$('#flipall').onclick = () => document.querySelectorAll('#result .flip:not(.up)').forEach(b => b.click());
setInterval(freeButtons, 1000);
swipe($('#pull1'), () => pull(1, 100));
$('#pull10').onclick = () => pull(10, 900);
$('#daily').onclick = () => { if (state.daily < today()) { state.daily = today(); state.coins += 300; save(); toast('gotDaily'); } };
$('#closeopen').onclick = () => $('#opening').close();
$('#anim').onclick = () => { clearTimeout(reveal); $('#opening').classList.add('reveal'); };
$('#filter').append(new Option('', ''), ...RARITIES.map((r, i) => new Option('', i)));
$('#search').oninput = $('#filter').onchange = () => { shown = 60; album(); };
$('#more').onclick = () => { shown += 60; album(); };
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
  [...$('#filter').options].forEach(o => o.text = o.value === '' ? t('all') : rName(+o.value));
  $('#odds').replaceChildren(...RARITIES.map((r, i) => {
    const range = i === 0 ? t('range0') : i === RARITIES.length - 1 ? '#1' : `#${RARITIES[i + 1].max + 1}–${r.max}`;
    return el('li', '', `${rName(i)} (${range}): ${r.chance}%`);
  }));
  $('#lang').textContent = t('otherLang');
  themeLabel(); header(); showStatus(); showVs(); showPull(); draw(); online.render();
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
setInterval(refresh, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); header(); } });
