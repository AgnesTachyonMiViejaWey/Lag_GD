'use strict';
const API = 'https://api.aredl.net/v2/api/aredl/levels';
const REFRESH_MS = 30 * 60 * 1000;
const KEY = 'demon-gacha-v1';
// max = última posición de la lista incluida en la rareza
const RARITIES = [
  { name: 'Común',      max: Infinity, chance: 60, dup: 10 },
  { name: 'Rara',       max: 500,      chance: 26, dup: 20 },
  { name: 'Épica',      max: 150,      chance: 10, dup: 50 },
  { name: 'Legendaria', max: 50,       chance: 3.3, dup: 150 },
  { name: 'Mítica',     max: 10,       chance: 0.7, dup: 500 },
];
const PITY = 40; // sobres sin Legendaria o mejor antes de garantizarla

const $ = s => document.querySelector(s);
let levels = [], byId = new Map(), pools = [], shown = 60;

const fresh = () => ({ coins: 1000, cards: {}, pity: 0, daily: '' });
function clean(s) {
  if (!s || !Number.isFinite(s.coins) || typeof s.cards !== 'object' || !s.cards) return null;
  const cards = {};
  for (const [id, n] of Object.entries(s.cards)) if (Number.isInteger(n) && n > 0) cards[id] = n;
  return { coins: Math.max(0, Math.floor(s.coins)), cards, pity: Number(s.pity) || 0, daily: String(s.daily || '') };
}
let state = fresh();
try { state = clean(JSON.parse(localStorage.getItem(KEY))) || state; } catch {}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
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
  img.onerror = () => img.remove();
  img.src = `https://levelthumbs.prevter.me/thumbnail/${Number(l.level_id)}/small`;
  art.append(img);
  c.append(art, el('strong', '', l.name));
  if (!hidePos) {
    c.append(el('b', 'r', RARITIES[r].name),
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
function use(list, label) {
  levels = [...list].sort((a, b) => a.position - b.position);
  byId = new Map(levels.map(l => [l.id, l]));
  pools = RARITIES.map(() => []);
  levels.forEach(l => pools[rarityOf(l)].push(l));
  $('#status').textContent = `${label} · ${levels.length} demons · Top 1: ${levels[0].name}`;
  header(); album();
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
    use(list, `AREDL en vivo (${new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })})`);
  } catch {
    if (live) return; // conservar la última lista en vivo
    try {
      const d = await getJSON('data/aredl.json');
      if (!valid(d.levels)) throw new Error('copia inválida');
      use(d.levels, `Copia guardada del ${d.updated}`);
    } catch {
      if (!levels.length) $('#status').textContent = 'No se pudo cargar la lista. Revisa tu conexión y recarga.';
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
function pull(n, cost) {
  if (!levels.length || state.coins < cost) return;
  state.coins -= cost;
  const out = [];
  for (let k = 0; k < n; k++) {
    let min = 0;
    if (state.pity >= PITY - 1) min = 3;
    else if (n === 10 && k === 9 && !out.some(l => rarityOf(l) >= 2)) min = 2;
    const l = roll(min), r = rarityOf(l);
    state.pity = r >= 3 ? 0 : state.pity + 1;
    const dup = state.cards[l.id] > 0;
    state.cards[l.id] = (state.cards[l.id] || 0) + 1;
    if (dup) state.coins += RARITIES[r].dup;
    out.push(l);
    const c = card(l, { note: dup ? `Repetida +${RARITIES[r].dup}` : '¡Nueva!' });
    c.style.animationDelay = `${k * 80}ms`;
    if (!k) $('#result').replaceChildren();
    $('#result').append(c);
  }
  save(); album();
}
const today = () => new Date().toLocaleDateString('sv');
function header() {
  $('#coins').textContent = `${state.coins} monedas`;
  $('#pull1').disabled = !levels.length || state.coins < 100;
  $('#pull10').disabled = !levels.length || state.coins < 900;
  const claimed = state.daily >= today();
  $('#daily').disabled = claimed;
  $('#daily').textContent = claimed ? 'Premio diario reclamado' : 'Reclamar premio diario (+300)';
  $('#pity').textContent = `Legendaria o mejor garantizada en ${Math.max(1, PITY - state.pity)} sobres. 10 sobres aseguran una Épica o mejor.`;
}

/* ---------- Álbum ---------- */
function album() {
  const mine = Object.keys(state.cards).map(id => byId.get(id)).filter(Boolean);
  $('#progress').textContent = `${mine.length} de ${levels.length} demons`;
  const q = $('#search').value.trim().toLowerCase(), f = $('#filter').value;
  const list = mine
    .filter(l => l.name.toLowerCase().includes(q) && (f === '' || rarityOf(l) === +f))
    .sort((a, b) => a.position - b.position);
  $('#owned').replaceChildren(...list.slice(0, shown).map(l => card(l, { count: state.cards[l.id] })));
  if (!list.length) $('#owned').textContent = mine.length ? 'Nada con ese filtro.' : 'Aún no tienes cartas. ¡Abre un sobre!';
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
      $('#vsmsg').textContent = `${win ? `¡Bien! +${prize}` : 'Fallaste'} · ${pair.map(p => `${p.name} #${p.position}`).join(' vs ')} · Racha: ${streak}`;
      setTimeout(versus, 1400);
    };
    return c;
  }));
}

/* ---------- Minijuego: salta los pinchos ---------- */
const cv = $('#run'), g = cv.getContext('2d');
const GROUND = 150, SIZE = 24, PX = 60;
let game = null;
function draw(msg) {
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#433a63'; g.fillRect(0, GROUND, cv.width, 3);
  const y = game ? game.y : GROUND - SIZE;
  g.fillStyle = '#ffb52e'; g.fillRect(PX, y, SIZE, SIZE);
  g.fillStyle = '#ff3d5e';
  for (const s of game ? game.spikes : []) {
    g.beginPath(); g.moveTo(s.x, GROUND); g.lineTo(s.x + 12, GROUND - 24); g.lineTo(s.x + 24, GROUND); g.fill();
  }
  g.fillStyle = '#f2effa'; g.font = '16px system-ui'; g.textAlign = 'center';
  g.fillText(msg, cv.width / 2, 28);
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
    draw(`Chocaste: ${score} pinchos (+${score * 10}). Toca para reintentar`);
    game = { over: true, at: t, y: game.y, spikes: game.spikes };
    return;
  }
  draw(`Pinchos: ${game.score}`);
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
  if (b.dataset.tab !== 'games' && game && !game.over) { game = null; draw('Toca para empezar'); }
});
$('#pull1').onclick = () => pull(1, 100);
$('#pull10').onclick = () => pull(10, 900);
$('#daily').onclick = () => { if (state.daily < today()) { state.daily = today(); state.coins += 300; save(); } };
$('#filter').append(new Option('Todas', ''), ...RARITIES.map((r, i) => new Option(r.name, i)));
$('#search').oninput = $('#filter').onchange = () => { shown = 60; album(); };
$('#more').onclick = () => { shown += 60; album(); };
$('#odds').append(...RARITIES.map((r, i) => {
  const range = i === 4 ? 'top 1–10' : i === 0 ? '#501 en adelante y Legacy' : `#${RARITIES[i + 1].max + 1}–${r.max}`;
  return el('li', '', `${r.name} (${range}): ${r.chance}%`);
}));
$('#export').onclick = () => { $('#savebox').value = JSON.stringify(state); $('#savebox').select(); };
$('#import').onclick = () => {
  let s = null;
  try { s = clean(JSON.parse($('#savebox').value)); } catch {}
  if (!s) return alert('Código no válido');
  if (confirm('¿Reemplazar tu partida actual?')) { state = s; save(); album(); }
};
header(); draw('Toca para empezar'); refresh();
setInterval(refresh, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); header(); } });
