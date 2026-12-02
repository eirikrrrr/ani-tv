# Anime TV — landing page

Static site (no build step), deployed by Cloudflare Pages:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Framework preset | None |
| Build command | *(empty)* |
| Build output directory | `site` |
| Build watch paths | `site/*` |

- Horizontal slide deck: wheel, arrow keys, the two side buttons and the top nav move one
  slide at a time; touch swipes natively. The page never scrolls vertically.
- Slides: hero · steps 01–04 (add a source and watch) · features (catalogue, Discord,
  Aleatorio, notes, more) · download. Nav sections map to slide indices in `app.js` (`mark`).
- The source form on step 2 is an HTML mock with a local Prowlarr example. Never show real
  indexers or release-group names on this page; release names in screenshots are blurred.
- Download buttons are filled from the GitHub API with the latest release (pre-releases
  included) and fall back to the Releases page.
- `img/mascot.svg` is the original Anime TV kitsune mascot (hand-written SVG).
- Fonts are self-hosted (SIL OFL 1.1, licence beside each): Outfit (text, same as the app),
  Dela Gothic One (big Japanese/numbers), M PLUS Rounded 1c (small Japanese labels).
- App screenshots show real AniList covers; covers and titles belong to their owners
  (noted on the download slide).

Local preview: `python3 -m http.server -d site 8000 --bind 127.0.0.1`
