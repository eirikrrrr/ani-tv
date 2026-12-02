# Anime TV — landing page

Static site for Anime TV (no build step). Deployed by Cloudflare Pages:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Framework preset | None |
| Build command | *(empty)* |
| Build output directory | `site` |
| Build watch paths | `site/*` |

- `index.html` holds the Spanish copy; `app.js` holds English (`EN`) and switches by
  `data-i18n` keys, remembered in `localStorage` (`atv.siteLang`).
- Download buttons are filled from the GitHub API with the latest release (pre-releases
  included); without the API they fall back to the Releases page.
- Colours follow `src/index.css` from the app.
- Fonts are self-hosted under `fonts/` (SIL OFL 1.1, licences beside each font):
  Dela Gothic One (Japanese display), DotGothic16 (pixel/Japanese), Outfit (body).
- Screenshots in `img/` are copies of `docs/assets/` (invented catalogue).

Local preview: `python3 -m http.server -d site 8000 --bind 127.0.0.1`
