// Login (Google o correo), partida en la nube y tradeos (Firebase).
// Comparte las variables globales de app.js.
const CDN = 'https://www.gstatic.com/firebasejs/10.12.2';
let user = null, fb = null, db = null, auth = null;
let rev = 0, dirty = false, timer = 0, queue = Promise.resolve();
let mine = [], done = [], market = [], unsubs = [], busy = false;
let isAdmin = false, codes = [];
let adminSub = null, codesSub = null, turn = 0; // turn descarta cargas de sesiones anteriores

const say = (...msg) => toast(...msg);
// código de Firebase más el paso que falló, para poder diagnosticar
const fail = (step, e) => {
  console.error(step, e);
  if (e.code === 'permission-denied') say('denied');
  else say('netError', `${step}: ${e.code || e.message}`);
};
const userRef = () => fb.doc(db, 'users', user.uid);
// Todas las escrituras van en fila para que no se pisen entre sí
const enqueue = job => (queue = queue.then(job).catch(e => {
  const known = ['noCard', 'gone', 'conflict', 'noCode', 'usedUp', 'already', 'exists', 'adminDenied'];
  if (known.includes(e.message)) say(e.message);
  else fail('save', e);
}));

function adopt(data) {
  state = clean(data) || fresh();
  rev = data.rev || 0; dirty = false; lastPull = [];
  if ($('#opening').open) $('#opening').close(); // esas cartas ya no corresponden a esta partida
  header(); album(); showPull(); render();
}

async function push() {
  if (!user || !dirty) return;
  dirty = false;
  const snapshot = JSON.parse(JSON.stringify(state)), ref = userRef();
  try {
    const remote = await fb.runTransaction(db, async tx => {
      const d = (await tx.get(ref)).data();
      if (d && d.rev !== rev) return d;
      tx.set(ref, { ...snapshot, rev: rev + 1 });
      return null;
    });
    if (remote) { adopt(remote); throw new Error('conflict'); }
    rev++;
  } catch (e) {
    if (e.message !== 'conflict') dirty = true;
    throw e;
  }
}
function scheduleSave() {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(() => enqueue(push), 1000);
  render();
}

// Una carta se identifica como "id" (normal) o "id|h" (holo)
const keyOf = trade => trade.giveHolo ? `${trade.give}|h` : trade.give;
const normals = id => (state.cards[id] || 0) - (state.holo[id] || 0);
function move(cards, holo, delta) {
  for (const [key, n] of Object.entries(delta)) {
    const [id, h] = key.split('|');
    cards[id] = (cards[id] || 0) + n;
    if (h) holo[id] = (holo[id] || 0) + n;
  }
}
function tidy(...maps) {
  for (const map of maps) for (const id of Object.keys(map)) if (map[id] <= 0) delete map[id];
}

/* Cambia una oferta y mis cartas en una sola transacción.
   plan(trade) devuelve { delta: {cardId: +-n}, trade: campos a guardar } */
async function swap(tradeRef, plan) {
  await push();
  const ref = userRef();
  let applied, remote;
  await fb.runTransaction(db, async tx => {
    remote = null;
    const me = (await tx.get(ref)).data();
    const trade = (await tx.get(tradeRef)).data();
    if (!me || me.rev !== rev) { remote = me; return; }
    const { delta, write, create } = plan(trade);
    const cards = { ...me.cards }, holo = { ...me.holo };
    // una versión vieja abierta podría dejar más holo que copias: se ajusta antes de validar
    for (const id of Object.keys(holo)) holo[id] = Math.min(holo[id], cards[id] || 0);
    move(cards, holo, delta);
    for (const key of Object.keys(delta)) {
      const id = key.split('|')[0], h = holo[id] || 0;
      if (h < 0 || (cards[id] || 0) - h < 0) throw new Error('noCard');
    }
    tidy(cards, holo);
    tx.set(ref, { ...me, cards, holo, rev: rev + 1 });
    if (create) tx.set(tradeRef, write); else tx.update(tradeRef, write);
    applied = delta;
  });
  if (remote) { adopt(remote); throw new Error('conflict'); }
  rev++;
  // aplicar solo la diferencia: puede haber monedas o cartas ganadas mientras tanto
  move(state.cards, state.holo, applied);
  tidy(state.cards, state.holo);
  header(); album();
}
function act(job, message = ['done']) {
  if (busy || !user) return;
  busy = true; render();
  enqueue(async () => { await job(); say(...(typeof message === 'function' ? message() : message)); }).finally(() => { busy = false; render(); });
}

const name = id => { const l = byId.get(id); return l ? `${l.name} (#${l.position})` : '?'; };
const label = l => `${l.name} #${l.position}`;
const given = o => name(o.give) + (o.giveHolo ? ' HOLO' : '');

function offer() {
  const key = $('#give').value, [give, h] = key.split('|');
  const want = levels.find(l => label(l) === $('#want').value);
  if (!give || !want || (want.id === give && !h)) return say('pickBoth');
  const ref = fb.doc(fb.collection(db, 'trades'));
  const data = { owner: user.uid, ownerName: (user.displayName || '???').slice(0, 40), give, giveHolo: Boolean(h), want: want.id, status: 'open', created: Date.now() };
  act(() => swap(ref, () => ({ delta: { [key]: -1 }, write: data, create: true })));
}
const cancel = o => act(() => swap(fb.doc(db, 'trades', o.id), d => {
  if (d?.status !== 'open') throw new Error('gone');
  return { delta: { [keyOf(d)]: 1 }, write: { status: 'cancelled' } };
}));
const accept = o => act(() => swap(fb.doc(db, 'trades', o.id), d => {
  if (d?.status !== 'open' || d.owner === user.uid) throw new Error('gone');
  return {
    delta: { [d.want]: -1, [keyOf(d)]: 1 }, // siempre se entrega una copia normal
    write: { status: 'done', taker: user.uid, takerName: (user.displayName || '???').slice(0, 40) },
  };
}));
// Cuando alguien acepta mi oferta, recojo la carta que pedí
function collect() {
  if (busy || !byId.size) return;
  const o = done.shift(); // se quita ya, para no recogerla dos veces
  if (!o) return;
  act(() => swap(fb.doc(db, 'trades', o.id), d => {
    if (d?.status !== 'done') throw new Error('gone');
    return { delta: { [d.want]: 1 }, write: { status: 'claimed' } };
  }), ['received', name(o.want)]);
}

function row(o, text, button, onclick, disabled) {
  const r = el('article');
  const b = el('button', 'wide', t(button));
  b.disabled = busy || disabled; b.onclick = () => onclick(o);
  r.append(el('p', '', text), b);
  return r;
}
function list(box, items) {
  $(box).replaceChildren(...(items.length ? items : [el('p', 'muted', t('none'))]));
}
let namesFor = null;
function render() {
  const ready = Boolean(fb);
  for (const id of ['google', 'signin', 'signup', 'reset']) $('#' + id).disabled = !ready;
  $('#authnote').textContent = window.FIREBASE_CONFIG ? '' : t('noConfig');
  if (user) $('#authbox').hidden = true;
  $('#auth').textContent = t(user ? 'logout' : 'login');
  $('#who').textContent = user?.displayName || '';
  $('#import').disabled = Boolean(user);
  $('#tradebox').hidden = !user;
  $('#tradehint').textContent = !window.FIREBASE_CONFIG ? t('noConfig') : user ? '' : t('needLogin');
  $('#codebox').hidden = !user;
  $('#codehint').textContent = !window.FIREBASE_CONFIG ? t('noConfig') : user ? '' : t('codeLogin');
  $('#adminbox').hidden = !isAdmin;
  $('#redeem').disabled = $('#create').disabled = busy;
  $('#myid').textContent = user ? t('myId', user.uid) : '';
  $('#codelist').replaceChildren(...codes.map(ticket));
  if (!user || $('#trades').hidden) return;
  if (namesFor !== levels) {
    namesFor = levels;
    $('#demonnames').replaceChildren(...levels.map(l => new Option('', label(l))));
  }
  const chosen = $('#give').value;
  $('#give').replaceChildren(...Object.entries(state.cards)
    .map(([id, n]) => [byId.get(id), n]).filter(([l]) => l)
    .sort((a, b) => (b[1] > 1) - (a[1] > 1) || a[0].position - b[0].position) // repetidas primero
    .flatMap(([l]) => {
      const n = normals(l.id), h = state.holo[l.id] || 0;
      return [n > 0 && new Option(`${label(l)} ×${n}`, l.id), h > 0 && new Option(`${label(l)} HOLO ×${h}`, `${l.id}|h`)].filter(Boolean);
    }));
  if ([...$('#give').options].some(o => o.value === chosen)) $('#give').value = chosen;
  $('#offer').disabled = busy;
  const known = o => byId.has(o.give) && byId.has(o.want);
  list('#mytrades', mine.filter(known).map(o => row(o, t('youLine', given(o), name(o.want)), 'cancel', cancel)));
  list('#market', market.filter(o => known(o) && o.owner !== user.uid)
    .map(o => row(o, t('offerLine', o.ownerName, given(o), name(o.want)), 'accept', accept, normals(o.want) < 1)));
}

/* ---------- Códigos de monedas y sobres ---------- */
const readCode = input => $(input).value.trim().toUpperCase();
const validCode = c => /^[A-Z0-9-]{3,24}$/.test(c);

function redeem() {
  const code = readCode('#code');
  if (!validCode(code)) return say('badFormat');
  let gotPacks = 0, gotCoins = 0;
  act(async () => {
    await push();
    const ref = userRef(), codeRef = fb.doc(db, 'codes', code), useRef = fb.doc(db, 'codes', code, 'uses', user.uid);
    let remote;
    await fb.runTransaction(db, async tx => {
      remote = null;
      const me = (await tx.get(ref)).data();
      const data = (await tx.get(codeRef)).data();
      const used = (await tx.get(useRef)).exists();
      if (!me || me.rev !== rev) { remote = me; return; }
      if (!data) throw new Error('noCode');
      if (used) throw new Error('already');
      if (data.uses >= data.maxUses) throw new Error('usedUp');
      gotPacks = data.packs || 0;
      gotCoins = data.coins || 0; // los códigos viejos solo daban sobres
      tx.set(useRef, { at: Date.now() });
      tx.update(codeRef, { uses: data.uses + 1 });
      tx.set(ref, { ...me, packs: (me.packs || 0) + gotPacks, coins: (me.coins || 0) + gotCoins, rev: rev + 1 });
    });
    if (remote) { adopt(remote); throw new Error('conflict'); }
    rev++;
    accrue();
    state.packs += gotPacks;
    state.coins += gotCoins;
    // guardar de nuevo para incluir los sobres ganados por tiempo
    $('#code').value = '';
    scheduleSave(); header();
  }, () => ['redeemed', gotPacks, gotCoins]);
}

function randomCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), n => abc[n % abc.length]).join('');
}
function createCode() {
  const code = readCode('#newcode') || randomCode();
  const packs = Number($('#newpacks').value), coins = Number($('#newcoins').value), maxUses = Number($('#newuses').value);
  if (!validCode(code)) return say('badFormat');
  const inRange = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  if (!inRange(packs, 0, 1000) || !inRange(coins, 0, 1000000) || !inRange(maxUses, 1, 100000) || packs + coins < 1) return say('badNumbers');
  adminAct(async () => {
    const ref = fb.doc(db, 'codes', code);
    await fb.runTransaction(db, async tx => {
      if ((await tx.get(ref)).exists()) throw new Error('exists');
      tx.set(ref, { packs, coins, maxUses, uses: 0, created: Date.now() });
    });
    $('#newcode').value = '';
  }, ['created', code]);
}
const removeCode = c => adminAct(() => fb.deleteDoc(fb.doc(db, 'codes', c.id)), ['deleted']);
function ticket(c) {
  const box = row(c, t('codeLine', c.id, c.packs || 0, c.coins || 0, c.uses, c.maxUses), 'delete', removeCode);
  box.className = 'ticket';
  const copy = el('button', 'wide', t('copy'));
  copy.type = 'button';
  copy.onclick = () => navigator.clipboard.writeText(c.id).then(() => say('copied', c.id), () => say('netError', 'clipboard'));
  box.append(copy);
  return box;
}

/* Administrador: la fuente de verdad son las reglas de Firebase. El panel solo se muestra
   mientras existe admins/{uid} Y el servidor deja listar los códigos. */
function setAdmin(allowed, list = []) {
  const lost = isAdmin && !allowed;
  isAdmin = allowed; codes = list;
  if (lost) say('adminLost');
  render();
}
function dropCodes() { codesSub?.(); codesSub = null; }
function stopAdmin() { adminSub?.(); adminSub = null; dropCodes(); }
function listenCodes(u) {
  if (codesSub) return;
  codesSub = fb.onSnapshot(fb.collection(db, 'codes'), { includeMetadataChanges: true }, snap => {
    if (user !== u || snap.metadata?.fromCache) return; // solo vale lo que confirma el servidor
    setAdmin(true, snap.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => b.created - a.created));
  }, e => {
    if (user !== u) return;
    codesSub = null;
    setAdmin(false);
    if (e.code !== 'permission-denied') fail('codes', e);
  });
}
// Se llama al entrar, al abrir Códigos, al volver a la pestaña y si Firebase rechaza algo
function watchAdmin(u) {
  stopAdmin();
  adminSub = fb.onSnapshot(fb.doc(db, 'admins', u.uid), { includeMetadataChanges: true }, snap => {
    if (user !== u || snap.metadata?.fromCache) return;
    if (snap.exists()) listenCodes(u);
    else { dropCodes(); setAdmin(false); }
  }, e => {
    if (user !== u) return;
    stopAdmin(); setAdmin(false);
    if (e.code !== 'permission-denied') fail('admin', e);
  });
}
function adminAct(job, message) {
  act(async () => {
    try { await job(); }
    catch (e) {
      if (e.code !== 'permission-denied') throw e;
      if (user) watchAdmin(user); // comprobar de nuevo qué permisos quedan
      throw new Error('adminDenied');
    }
  }, message);
}

function watch() {
  const trades = fb.collection(db, 'trades');
  const sub = (filters, set) => fb.onSnapshot(fb.query(trades, ...filters), snap => {
    set(snap.docs.map(d => ({ ...d.data(), id: d.id })));
    render(); collect();
  }, e => fail('trades', e));
  const is = (k, v) => fb.where(k, '==', v);
  unsubs = [
    sub([is('status', 'open'), fb.limit(100)], v => market = v),
    sub([is('owner', user.uid), is('status', 'open')], v => mine = v),
    sub([is('owner', user.uid), is('status', 'done')], v => done = v),
  ];
}

async function onUser(u) {
  const mineTurn = ++turn;
  session(u ? 'loading' : 'checking');
  if ($('#opening').open) $('#opening').close();
  $('#authbox').hidden = true;
  try {
    await loadUser(u, mineTurn);
  } catch (e) {
    if (mineTurn !== turn) return;
    console.error('profile', e);
    session('error', e.code || e.message);
    return;
  }
  if (mineTurn !== turn) return;
  session('ready');
  header(); render();
}
async function loadUser(u, mineTurn) {
  unsubs.forEach(f => f()); unsubs = []; mine = []; done = []; market = [];
  stopAdmin();
  clearTimeout(timer); online.save = null; user = null;
  isAdmin = false; codes = [];
  render();
  if (!u) {
    // sin sesión confirmada: volver a la partida de invitado
    let guest = null;
    try { guest = clean(JSON.parse(pref(KEY))); } catch {}
    adopt(guest || fresh());
    return;
  }
  const ref = fb.doc(db, 'users', u.uid);
  let migrated = false;
  const data = await fb.runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    migrated = !snap.exists();
    if (!migrated) return snap.data();
    // si la partida de invitado ya pasó a otra cuenta, la nueva empieza de cero
    let guest = null, moved = false;
    try { const saved = JSON.parse(pref(KEY)); moved = saved.moved; guest = clean(saved); } catch {}
    const first = { ...(moved ? fresh() : guest || fresh()), rev: 1 };
    tx.set(ref, first);
    return first;
  });
  // la partida de invitado pasa a la cuenta, así no se duplica en otra
  if (migrated) setPref(KEY, JSON.stringify({ ...fresh(), coins: 0, packs: 0, daily: today(), moved: true }));
  if (mineTurn !== turn) return; // la sesión cambió mientras cargaba
  user = u; online.save = scheduleSave;
  adopt(data); watch(); watchAdmin(u);
}

const ERRORS = {
  'auth/invalid-email': 'needEmail', 'auth/missing-email': 'needEmail',
  'auth/weak-password': 'needPass', 'auth/missing-password': 'needPass',
  'auth/email-already-in-use': 'emailUsed', 'auth/invalid-credential': 'badLogin',
  'auth/wrong-password': 'badLogin', 'auth/user-not-found': 'badLogin',
};
function wireAuth(a) {
  const msg = (key, code) => { if (key) say(key, code); };
  const run = async job => {
    msg();
    try { await job(); } catch (e) { console.warn(e.code || e); msg(ERRORS[e.code] || 'netError', e.code || e.message); }
  };
  const email = () => $('#email').value.trim();
  $('#google').onclick = () => run(() => a.signInWithPopup(auth, new a.GoogleAuthProvider()));
  $('#authbox').onsubmit = e => {
    e.preventDefault();
    run(async () => {
      await a.signInWithEmailAndPassword(auth, email(), $('#pass').value);
      $('#pass').value = '';
    });
  };
  $('#signup').onclick = () => run(async () => {
    const username = $('#username').value.trim();
    if (username.length < 3) return msg('needName');
    const { user: created } = await a.createUserWithEmailAndPassword(auth, email(), $('#pass').value);
    await a.updateProfile(created, { displayName: username });
    $('#pass').value = '';
    render();
  });
  $('#reset').onclick = () => run(async () => {
    if (!email()) return msg('needEmail');
    await a.sendPasswordResetEmail(auth, email());
    msg('resetSent');
  });
}

online.render = () => { render(); collect(); };
// El botón de arriba abre el formulario o cierra la sesión
$('#auth').onclick = async () => {
  if (!user) { $('#authbox').hidden = !$('#authbox').hidden; scrollTo({ top: 0 }); return; }
  try { clearTimeout(timer); await enqueue(push); await auth.signOut(); }
  catch (e) { fail('logout', e); }
};
$('#authbox').onsubmit = e => e.preventDefault();
render();
if (window.FIREBASE_CONFIG) {
  try {
    const [app, a, store] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(`${CDN}/firebase-${m}.js`)));
    const instance = app.initializeApp(window.FIREBASE_CONFIG);
    auth = a.getAuth(instance); db = store.getFirestore(instance); fb = store;
    wireAuth(a);
    $('#offer').onclick = offer;
    $('#redeem').onclick = redeem;
    $('#create').onclick = createCode;
    online.signedIn = () => Boolean(auth.currentUser);
    online.retry = () => (auth.currentUser ? onUser(auth.currentUser) : location.reload());
    $('#slogout').onclick = () => auth.signOut().catch(e => fail('logout', e));
    a.onAuthStateChanged(auth, onUser, e => session('offline', e.code || e.message));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) enqueue(push);
      else if (user) watchAdmin(user);
    });
    document.querySelector('nav button[data-tab="codes"]').addEventListener('click', () => { if (user) watchAdmin(user); });
    render();
  } catch (e) { console.error('init', e); session('offline', e.code || e.message); }
}
