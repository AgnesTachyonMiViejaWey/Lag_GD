// Login con Google, partida en la nube y tradeos (Firebase).
// Comparte las variables globales de app.js.
const CDN = 'https://www.gstatic.com/firebasejs/10.12.2';
let user = null, fb = null, db = null, auth = null;
let rev = 0, dirty = false, timer = 0, queue = Promise.resolve();
let mine = [], done = [], market = [], unsubs = [], note = null, busy = false;

const say = (...msg) => { note = msg; render(); };
const userRef = () => fb.doc(db, 'users', user.uid);
// Todas las escrituras van en fila para que no se pisen entre sí
const enqueue = job => (queue = queue.then(job).catch(e => {
  console.error(e);
  say(['noCard', 'gone', 'conflict'].includes(e.message) ? e.message : 'netError');
}));

function adopt(data) {
  state = clean(data) || fresh();
  rev = data.rev || 0; dirty = false; lastPull = [];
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
    const cards = { ...me.cards };
    for (const [id, n] of Object.entries(delta)) {
      cards[id] = (cards[id] || 0) + n;
      if (cards[id] < 0) throw new Error('noCard');
      if (!cards[id]) delete cards[id];
    }
    tx.set(ref, { ...me, cards, rev: rev + 1 });
    if (create) tx.set(tradeRef, write); else tx.update(tradeRef, write);
    applied = delta;
  });
  if (remote) { adopt(remote); throw new Error('conflict'); }
  rev++;
  // aplicar solo la diferencia: puede haber monedas o cartas ganadas mientras tanto
  for (const [id, n] of Object.entries(applied)) {
    state.cards[id] = (state.cards[id] || 0) + n;
    if (state.cards[id] <= 0) delete state.cards[id];
  }
  header(); album();
}
function act(job, message = ['done']) {
  if (busy || !user) return;
  busy = true; note = null; render();
  enqueue(async () => { await job(); say(...message); }).finally(() => { busy = false; render(); });
}

const name = id => { const l = byId.get(id); return l ? `${l.name} (#${l.position})` : '?'; };
const label = l => `${l.name} #${l.position}`;

function offer() {
  const give = $('#give').value;
  const want = levels.find(l => label(l) === $('#want').value);
  if (!give || !want || want.id === give) return say('pickBoth');
  const ref = fb.doc(fb.collection(db, 'trades'));
  const data = { owner: user.uid, ownerName: (user.displayName || '???').slice(0, 40), give, want: want.id, status: 'open', created: Date.now() };
  act(() => swap(ref, () => ({ delta: { [give]: -1 }, write: data, create: true })));
}
const cancel = o => act(() => swap(fb.doc(db, 'trades', o.id), d => {
  if (d?.status !== 'open') throw new Error('gone');
  return { delta: { [d.give]: 1 }, write: { status: 'cancelled' } };
}));
const accept = o => act(() => swap(fb.doc(db, 'trades', o.id), d => {
  if (d?.status !== 'open' || d.owner === user.uid) throw new Error('gone');
  return {
    delta: { [d.want]: -1, [d.give]: 1 },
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
  $('#auth').hidden = !ready;
  $('#auth').textContent = t(user ? 'logout' : 'login');
  $('#who').textContent = user?.displayName || '';
  $('#import').disabled = Boolean(user);
  $('#tradebox').hidden = !user;
  $('#tradehint').textContent = !window.FIREBASE_CONFIG ? t('noConfig') : user ? '' : t('needLogin');
  $('#trademsg').textContent = note ? t(...note) : '';
  if (!user) return;
  if (namesFor !== levels) {
    namesFor = levels;
    $('#demonnames').replaceChildren(...levels.map(l => new Option('', label(l))));
  }
  const chosen = $('#give').value;
  $('#give').replaceChildren(...Object.entries(state.cards)
    .map(([id, n]) => [byId.get(id), n]).filter(([l]) => l)
    .sort((a, b) => a[0].position - b[0].position)
    .map(([l, n]) => new Option(`${label(l)} ×${n}`, l.id)));
  if (state.cards[chosen]) $('#give').value = chosen;
  $('#offer').disabled = busy;
  const known = o => byId.has(o.give) && byId.has(o.want);
  list('#mytrades', mine.filter(known).map(o => row(o, t('youLine', name(o.give), name(o.want)), 'cancel', cancel)));
  list('#market', market.filter(o => known(o) && o.owner !== user.uid)
    .map(o => row(o, t('offerLine', o.ownerName, name(o.give), name(o.want)), 'accept', accept, !state.cards[o.want])));
}

function watch() {
  const trades = fb.collection(db, 'trades');
  const sub = (filters, set) => fb.onSnapshot(fb.query(trades, ...filters), snap => {
    set(snap.docs.map(d => ({ ...d.data(), id: d.id })));
    render(); collect();
  }, e => { console.error(e); say('netError'); });
  const is = (k, v) => fb.where(k, '==', v);
  unsubs = [
    sub([is('status', 'open'), fb.limit(100)], v => market = v),
    sub([is('owner', user.uid), is('status', 'open')], v => mine = v),
    sub([is('owner', user.uid), is('status', 'done')], v => done = v),
  ];
}

async function onUser(u) {
  unsubs.forEach(f => f()); unsubs = []; mine = []; done = []; market = [];
  clearTimeout(timer); online.save = null; user = null; note = null;
  if (!u) {
    // volver a la partida de invitado
    let guest = null;
    try { guest = clean(JSON.parse(pref(KEY))); } catch {}
    adopt(guest || fresh());
    return;
  }
  try {
    const ref = fb.doc(db, 'users', u.uid);
    let migrated = false;
    const data = await fb.runTransaction(db, async tx => {
      const snap = await tx.get(ref);
      migrated = !snap.exists();
      if (!migrated) return snap.data();
      const first = { ...state, rev: 1 };
      tx.set(ref, first);
      return first;
    });
    // la partida de invitado pasa a la cuenta, así no se duplica en otra
    if (migrated) setPref(KEY, JSON.stringify({ ...fresh(), coins: 0, daily: today() }));
    user = u; online.save = scheduleSave;
    adopt(data); watch();
  } catch (e) { console.error(e); say('netError'); }
}

online.render = () => { render(); collect(); };
render();
if (window.FIREBASE_CONFIG) {
  try {
    const [app, a, store] = await Promise.all(['app', 'auth', 'firestore'].map(m => import(`${CDN}/firebase-${m}.js`)));
    const instance = app.initializeApp(window.FIREBASE_CONFIG);
    auth = a.getAuth(instance); db = store.getFirestore(instance); fb = store;
    $('#auth').onclick = async () => {
      try {
        if (!user) await a.signInWithPopup(auth, new a.GoogleAuthProvider());
        else { clearTimeout(timer); await enqueue(push); await a.signOut(auth); }
      } catch (e) { console.error(e); say('netError'); }
    };
    $('#offer').onclick = offer;
    a.onAuthStateChanged(auth, onUser);
    document.addEventListener('visibilitychange', () => { if (document.hidden) enqueue(push); });
    render();
  } catch (e) { console.error(e); say('netError'); }
}
