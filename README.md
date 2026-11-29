# Demon Gacha

Juego web de cartas gacha con los extreme demons de la [AREDL](https://aredl.net).

## Jugar
Es un sitio estático: publícalo en Netlify, GitHub Pages u otro hosting.
Para probarlo en local: `python3 -m http.server` y abre http://localhost:8000

Idiomas: español e inglés. Tema claro y oscuro. Miniaturas de [AREDL Thumbnails](https://github.com/All-Rated-Extreme-Demon-List/Thumbnails).

## Sobres gratis
Cada sobre trae 5 cartas boca abajo y se abre deslizando.
10 al empezar y 1 cada 10 minutos, hasta 20 acumulados (`FREE_CAP` en `app.js`).

## GitHub Pages
1. Con GitHub Free el repositorio debe ser público (Settings → General → Change visibility).
2. Settings → Pages → Source: **GitHub Actions**.
3. Actions → *Actualizar AREDL y publicar* → Run workflow (rama `main`).

Dirección: https://temudemongacha.github.io/TemuDemonGacha/

## Login (Google o correo) y tradeos (Firebase, plan gratis)
1. En https://console.firebase.google.com crea un proyecto y añade una app **Web**.
2. Copia su configuración en `firebase-config.js`.
3. Authentication → Sign-in method → activa **Google** y **Correo electrónico/contraseña**.
4. Authentication → Settings → Authorized domains → añade `agnestachyonmiviejawey.github.io`.
5. Firestore Database → crear base de datos → Rules: pega `firestore.rules` y publica.

## Códigos de sobres (administrador)
1. Crea tu cuenta en el juego y copia tu ID (pestaña *Códigos*).
2. En Firestore crea la colección `admins` con un documento cuyo ID sea ese (cualquier campo, p. ej. `ok: true`).
3. Recarga e inicia sesión: aparece el panel para crear y borrar códigos.

Aviso: las monedas y cartas las calcula el navegador, así que alguien con conocimientos
puede hacer trampa. Para evitarlo haría falta lógica en un servidor.

## Autoactualización
- El juego pide la lista en vivo al abrirse y cada 30 minutos.
- Si la API no responde, usa `data/aredl.json`.
- GitHub Actions refresca ese archivo cada 6 horas (desde la rama principal).

## Rarezas
| Rareza | Posición | Probabilidad |
|---|---|---|
| Top 1 | 1 | 0.1% |
| Mítica | 2–10 | 0.6% |
| Legendaria | 11–50 | 3.3% |
| Épica | 51–150 | 10% |
| Rara | 151–500 | 26% |
| Común | 501+ y Legacy | 60% |
