# Progreso por fases

## Fase 1 (publicada): sesión y permisos
Punto de retorno: rama `estable-pre-fase1` (commit a773605).

- B1: el formulario de acceso se cierra al cambiar de sección y tiene botón Cerrar.
- B2: pantalla neutral hasta confirmar la sesión (`session()` en app.js).
- B3: si falla la carga de la cuenta se muestra error con Reintentar y Salir; no se escribe nada.
- B4: ya no se entra como invitado por tiempo; a los 12 s se ofrece Reintentar.
- B5: permisos de admin en vivo (admins/{uid} + permiso real de listar códigos); mensajes claros.

Archivos: app.js, online.js, index.html, style.css, i18n-extra.js. Las reglas de Firestore no cambiaron.
Pruebas: 64/64 en navegador a 360 y 1280 px con Firebase simulado. Falta confirmar con el Firebase real.

Cambio de comportamiento: si no carga el SDK de Firebase, se pide reintentar en vez de jugar como invitado.

## HOLO (publicado)
Punto de retorno: rama `estable-pre-holo` (Fase 1 sin HOLO).

- 5 % independiente por carta, tirado después de elegir rareza y carta. Rarezas y pity sin cambios.
- Inventario: `cards[id]` total de copias, `holo[id]` cuántas son HOLO. Las cartas anteriores quedan normales.
- Colección separada normal / HOLO, filtro Holo, etiqueta y efecto solo en HOLO.
- Tradeos: se puede ofrecer una HOLO (`giveHolo`); la carta pedida siempre es una copia normal.
- Reglas de Firestore sin cambios.

Pruebas: 27/27 HOLO (2 millones de cartas) y 64/64 de la Fase 1, con Firebase simulado.
Nota: una pestaña abierta con la versión anterior puede borrar las marcas HOLO al guardar; recargar tras publicar.
Si se revierte HOLO, las marcas HOLO guardadas se pierden en cuanto la versión anterior guarde.

## Pendiente
- Servidor (Cloudflare Workers + Firestore): primero diseño técnico, sin implementar.
- Resto de fases según el diagnóstico.

## Volver atrás
`git revert <commit de la fase>` y push a main (vuelve a publicar solo).
