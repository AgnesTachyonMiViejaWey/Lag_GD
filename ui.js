'use strict';
// Menú de ajustes (idioma, tema, sesión) y animación al cambiar las monedas.
(() => {
  const btn = document.querySelector('#menubtn'), panel = document.querySelector('#prefs');
  const set = open => { panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
  btn.onclick = e => { e.stopPropagation(); set(panel.hidden); };
  panel.addEventListener('click', e => { if (e.target.closest('button')) set(false); });
  document.addEventListener('click', e => { if (!panel.hidden && !panel.contains(e.target)) set(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });

  const coins = document.querySelector('#coins');
  let last = coins.textContent;
  new MutationObserver(() => {
    if (coins.textContent === last) return;
    last = coins.textContent;
    coins.classList.remove('bump');
    void coins.offsetWidth; // reinicia la animación
    coins.classList.add('bump');
  }).observe(coins, { childList: true, characterData: true, subtree: true });
})();
