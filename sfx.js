'use strict';
// Sonidos sintetizados con WebAudio (no necesita archivos). Se enganchan al DOM, así que casi no tocan app.js.
(() => {
  const KEY = 'demon-gacha-sound';
  const q = s => document.querySelector(s);
  let ctx = null, on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch {}

  const ac = () => {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  // f: frecuencia fija o [inicio, fin]
  const tone = (f, d = 0.12, type = 'sine', vol = 0.12, delay = 0) => {
    const c = on && ac();
    if (!c) return;
    const t0 = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    const [a, b] = Array.isArray(f) ? f : [f, f];
    o.type = type; o.frequency.setValueAtTime(a, t0);
    if (b !== a) o.frequency.exponentialRampToValueAtTime(b, t0 + d);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + d + 0.02);
  };
  const noise = (d, vol, delay = 0, freq = 800) => {
    const c = on && ac();
    if (!c) return;
    const n = Math.floor(c.sampleRate * d), buf = c.createBuffer(1, n, c.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t0 = c.currentTime + delay;
    src.buffer = buf; f.type = 'highpass';
    f.frequency.setValueAtTime(freq, t0); f.frequency.exponentialRampToValueAtTime(freq * 6, t0 + d);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    src.connect(f); f.connect(g); g.connect(c.destination); src.start(t0);
  };
  const buzz = p => { if (on) navigator.vibrate?.(p); };

  const NOTES = [523, 659, 784, 1047, 1319, 1568];
  const SOUNDS = {
    tap: () => tone(520, 0.05, 'triangle', 0.07),
    rip: () => { noise(0.55, 0.12, 0, 700); tone([180, 900], 0.5, 'sawtooth', 0.04); buzz(25); },
    reveal: () => tone([400, 1200], 0.18, 'triangle', 0.08),
    flip: () => tone([320, 640], 0.08, 'triangle', 0.09),
    // más rareza = más notas
    chime: r => {
      const n = [0, 1, 2, 3, 4, 5, 6][r] || 0;
      for (let i = 0; i < n; i++) tone(NOTES[i], 0.28, 'sine', 0.1 + 0.01 * r, i * 0.07);
      if (r >= 4) tone(NOTES[Math.min(n, 5)] * 2, 0.5, 'triangle', 0.06, n * 0.07);
      if (r >= 3) buzz(r >= 6 ? [40, 40, 40, 40, 90] : [30, 40, 60]);
    },
    coin: () => { tone(988, 0.07, 'square', 0.05); tone(1319, 0.18, 'square', 0.05, 0.07); },
    right: () => { tone(660, 0.1, 'triangle', 0.1); tone(880, 0.1, 'triangle', 0.1, 0.09); tone(1175, 0.2, 'triangle', 0.1, 0.18); },
    wrong: () => { tone([220, 110], 0.3, 'sawtooth', 0.09); buzz(60); },
    jump: () => tone([300, 720], 0.12, 'square', 0.04),
    point: () => tone(880, 0.06, 'square', 0.035),
    crash: () => { noise(0.4, 0.2, 0, 200); tone([240, 45], 0.35, 'sawtooth', 0.12); buzz(90); },
    ok: () => tone(784, 0.12, 'sine', 0.08),
    bad: () => tone(200, 0.18, 'square', 0.05),
  };
  const GAP = { tap: 40, coin: 120, flip: 60, chime: 60, point: 30 };
  const last = {};
  const play = (name, arg) => {
    const now = performance.now();
    if (now - (last[name] || 0) < (GAP[name] || 0)) return;
    last[name] = now;
    SOUNDS[name]?.(arg);
  };
  window.sfx = { play };

  // Toque en cualquier botón
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled || b.closest('.flip, #versus, #anim, #sound')) return;
    play('tap');
  }, true);

  // Cartas que se voltean: un sonido por tanda, según la mejor rareza
  const rarity = e => { const m = /\br(\d)\b/.exec(e.className); return m ? +m[1] : 0; };
  new MutationObserver(list => {
    let best = -1, special = false;
    for (const m of list) {
      const e = m.target;
      if (!e.classList.contains('up') || /\bup\b/.test(m.oldValue || '')) continue;
      const c = e.querySelector('.card');
      best = Math.max(best, c ? rarity(c) : 0);
      special ||= e.classList.contains('special');
    }
    if (best < 0) return;
    play('flip');
    if (special) { tone([140, 700], 0.5, 'sawtooth', 0.05); setTimeout(() => play('chime', best), 550); } // suspenso
    else play('chime', best);
  }).observe(q('#result'), { attributes: true, attributeFilter: ['class'], attributeOldValue: true, subtree: true });

  // Apertura del sobre
  const dlg = q('#opening');
  new MutationObserver(list => {
    for (const m of list) {
      if (m.attributeName === 'class' && dlg.classList.contains('reveal') && !/\breveal\b/.test(m.oldValue || '')) play('reveal');
    }
  }).observe(dlg, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  new MutationObserver(list => {
    for (const m of list) if (m.target.classList.contains('torn') && !/\btorn\b/.test(m.oldValue || '')) play('rip');
  }).observe(q('#anim'), { attributes: true, attributeFilter: ['class'], attributeOldValue: true });

  // Ganar monedas (los +10 del minijuego ya tienen su propio sonido)
  const coins = q('#coins');
  const num = () => parseInt(coins.textContent.replace(/\D/g, ''), 10);
  let prev = num();
  new MutationObserver(() => {
    const n = num();
    if (Number.isFinite(prev) && n - prev >= 20) play('coin');
    prev = n;
  }).observe(coins, { childList: true, characterData: true, subtree: true });

  // ¿Cuál es más difícil?: acierto o fallo
  let seenVs = null;
  new MutationObserver(() => {
    if (typeof lastVs === 'undefined' || !lastVs || lastVs === seenVs) return;
    seenVs = lastVs;
    play(lastVs.win ? 'right' : 'wrong');
  }).observe(q('#vsmsg'), { childList: true, characterData: true, subtree: true });

  // Avisos
  new MutationObserver(list => {
    for (const m of list) for (const n of m.addedNodes) {
      if (n.classList?.contains('toast')) play(n.classList.contains('bad') ? 'bad' : 'ok');
    }
  }).observe(q('#toasts'), { childList: true });

  // Botón para silenciar
  const btn = q('#sound');
  const show = () => btn.setAttribute('aria-pressed', String(on));
  btn.addEventListener('click', () => {
    on = !on;
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch {}
    show();
    if (on) tone(520, 0.05, 'triangle', 0.07);
  });
  show();
})();
