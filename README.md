# Demon Gacha

Juego web de cartas gacha con los extreme demons de la [AREDL](https://aredl.net).

## Jugar
Es un sitio estático: publícalo en Netlify, GitHub Pages u otro hosting.
Para probarlo en local: `python3 -m http.server` y abre http://localhost:8000

## Autoactualización
- El juego pide la lista en vivo al abrirse y cada 30 minutos.
- Si la API no responde, usa `data/aredl.json`.
- GitHub Actions refresca ese archivo cada 6 horas (desde la rama principal).

## Rarezas
| Rareza | Posición | Probabilidad |
|---|---|---|
| Mítica | 1–10 | 0.7% |
| Legendaria | 11–50 | 3.3% |
| Épica | 51–150 | 10% |
| Rara | 151–500 | 26% |
| Común | 501+ y Legacy | 60% |
