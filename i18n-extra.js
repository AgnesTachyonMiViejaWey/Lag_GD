'use strict';
// Textos de los códigos de monedas y del sonido. Se carga después de i18n.js y reemplaza algunas claves.
Object.assign(STRINGS.es, {
  coinsEach: 'Monedas que da',
  packsEach: 'Sobres que da (0 si ninguno)',
  codeLine: (c, p, m, u, x) => `${c} · ${m} monedas · ${p} sobres · usado ${u}/${x}`,
  badNumbers: 'Monedas: 0 a 1000000. Sobres: 0 a 1000. Usos: 1 a 100000. Debe dar algo.',
  redeemed: (p, c) => `¡Recibiste ${[c && `${c} monedas`, p && `${p} sobres`].filter(Boolean).join(' y ')}!`,
  fan: 'Proyecto fan, sin relación con RobTop ni AREDL. Ícono de Extreme Demon © RobTop Games.',
  sound: '🔊 Sonido',
});
Object.assign(STRINGS.en, {
  coinsEach: 'Coins it gives',
  packsEach: 'Packs it gives (0 for none)',
  codeLine: (c, p, m, u, x) => `${c} · ${m} coins · ${p} packs · used ${u}/${x}`,
  badNumbers: 'Coins: 0 to 1000000. Packs: 0 to 1000. Uses: 1 to 100000. It must give something.',
  redeemed: (p, c) => `You got ${[c && `${c} coins`, p && `${p} packs`].filter(Boolean).join(' and ')}!`,
  fan: 'Fan project, not affiliated with RobTop or AREDL. Extreme Demon icon © RobTop Games.',
  sound: '🔊 Sound',
});
