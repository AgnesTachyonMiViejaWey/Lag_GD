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

## Pendiente
- HOLO 5 % (aprobado). Borrador en la rama `borrador-holo`; hay que rebasarlo sobre main y probar aceptar ofertas HOLO.
- Servidor (Cloudflare Workers + Firestore): primero diseño técnico, sin implementar.
- Resto de fases según el diagnóstico.

## Volver atrás
`git revert <commit de la fase>` y push a main (vuelve a publicar solo).
