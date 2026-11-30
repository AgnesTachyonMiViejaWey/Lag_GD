'use strict';
// Menú hamburguesa y animación al cambiar las monedas.
(() => {
  const q = s => document.querySelector(s);
  const body = document.body, btn = q('#menubtn'), drawer = q('#drawer');
  const set = open => {
    body.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = open ? '✕' : '☰';
    drawer.setAttribute('aria-hidden', String(!open));
    if (open) (drawer.querySelector('nav .on') || drawer.querySelector('button'))?.focus();
  };
  btn.onclick = () => set(!body.classList.contains('menu-open'));
  q('#scrim').onclick = () => set(false);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
  // elegir una sección o abrir el login cierra el menú
  drawer.querySelectorAll('nav button, #auth').forEach(b => b.addEventListener('click', () => {
    set(false);
    if (b.closest('nav')) window.scrollTo({ top: 0 });
  }));
  // deslizar hacia la izquierda cierra el menú
  let x0 = null;
  drawer.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  drawer.addEventListener('touchend', e => {
    if (x0 !== null && x0 - e.changedTouches[0].clientX > 60) set(false);
    x0 = null;
  });

  const coins = q('#coins');
  let last = coins.textContent;
  new MutationObserver(() => {
    if (coins.textContent === last) return;
    last = coins.textContent;
    coins.classList.remove('bump');
    void coins.offsetWidth; // reinicia la animación
    coins.classList.add('bump');
  }).observe(coins, { childList: true, characterData: true, subtree: true });
})();
