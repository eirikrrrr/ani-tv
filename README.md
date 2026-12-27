<p align="center">
  <img src="docs/assets/banner.png" alt="AnyTV — films, series and anime with friends" width="100%">
</p>

<p align="center">
  <b>English</b> · <a href="README.es.md">Español</a>
</p>

<p align="center">
  <a href="https://github.com/eirikrrrr/ani-tv/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/eirikrrrr/ani-tv?include_prereleases&label=release&color=e5162a&style=for-the-badge"></a>
  <a href="https://github.com/eirikrrrr/ani-tv/actions/workflows/windows.yml"><img alt="Windows build" src="https://img.shields.io/github/actions/workflow/status/eirikrrrr/ani-tv/windows.yml?branch=main&label=windows%20build&style=for-the-badge"></a>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-111?style=for-the-badge">
  <img alt="Built with Tauri" src="https://img.shields.io/badge/Tauri%202-Rust%20%2B%20React-111?style=for-the-badge&logo=tauri">
</p>

<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="72" alt="AnyTV logo"><br>
  <b>A desktop player for anime, films and series that shows your friends what you're watching.</b><br>
  Browse the catalogue, pick an episode in <i>your</i> language, stream it in seconds —<br>
  and your Discord profile switches to the series cover: <i>“Watching … · Episode 5”</i>.
</p>

<p align="center">
  <img src="docs/assets/home.jpg" alt="AnyTV home screen: popular films" width="92%">
</p>

> [!NOTE]
> AnyTV is in **alpha**. Catalogue, Discord, sources, addons and torrent streaming
> work; expect rough edges. The interface is in **English and Spanish**. Screenshots of
> Home, Explore and the title pages show real public data; the smaller ones use an invented
> catalogue. Posters and photos belong to their owners.

---

## ✨ Highlights

| | |
|:--|:--|
| 🎌 **Your languages first** — release names are parsed for audio and subtitle languages (Spanish, Latin-American Spanish, English, Japanese raws, Portuguese, French…). Results are ranked by *your* order, then quality and seeders. | <img src="docs/assets/picker.png" alt="Release picker ranked by language" width="100%"> |
| ⚡ **Streams in seconds** — the episode downloads in playback order and plays in the bundled **mpv**, right inside the app window, as soon as the start is buffered. Seek anywhere: those pieces come first. | <img src="docs/assets/player.png" alt="Buffering before playback" width="100%"> |
| 🧩 **Stremio-compatible addons** — an in-app store, install by URL or `stremio://` link, one-click install dialog. Addons are queried by Kitsu / IMDb / MAL id automatically. | <img src="docs/assets/addon-modal.png" alt="Addon install dialog" width="100%"> |
| 🎮 **Discord Rich Presence** — app logo while browsing; series cover, episode and elapsed time while watching. Works out of the box, no login. | <img src="docs/assets/details-light.png" alt="Series details, light theme" width="100%"> |
| 🦊 **Animated cursor & motion** — chibi characters (or your own GIF) as the mouse pointer, sakura petals, smooth transitions. Dark and light modes, ready-made themes, or your own colours. Settings live in a `settings.json` you can open and edit. | <img src="docs/assets/settings.png" alt="Animated cursor settings" width="100%"> |

<p align="center">
  <img src="docs/assets/explore.jpg" alt="Explore: films by genre" width="92%">
</p>
<p align="center">
  <img src="docs/assets/addons.png" alt="Addon store" width="62%">
</p>

## 🎬 Cast and stats on every title

<p align="center">
  <img src="docs/assets/title-series.jpg" alt="Series page: seasons, cast and average rating per season" width="92%">
</p>
<p align="center">
  <img src="docs/assets/title-film.jpg" alt="Film page: cast, credits, budget and box office" width="45%">
  <img src="docs/assets/title-anime.jpg" alt="Anime page: episodes, characters and voice actors" width="45%">
</p>

Cast with photos and characters (voice actors for anime), production facts, awards, box office
and scores. Data: Cinemeta, TVmaze, Wikidata / Wikimedia Commons and AniList. Posters and photos
belong to their owners.

## 🔧 How it works

<p align="center">
  <img src="docs/assets/how-it-works-en.png" alt="AniList → your sources → ranking → torrent streaming → mpv, with Discord presence" width="100%">
</p>

## 📥 Download

1. Go to **[Releases](https://github.com/eirikrrrr/ani-tv/releases)** and download the latest:
   - `AnyTV_…_x64-setup.exe` — installer (recommended), or `.msi`
   - `anytv-…-windows-x64-portable.zip` — no install: unzip and run `anytv.exe`
   - **Linux** (x86_64 and arm64): `.deb`, `.rpm`, `.AppImage` or `.tar.gz`. On Debian / Ubuntu:
     `sudo apt install ./AnyTV_*.deb`, which installs mpv too; with the last two, install the
     `mpv` package yourself. Needs a 2022 or newer distribution
2. Windows 10/11 already include WebView2. The builds are not code-signed yet, so
   SmartScreen may warn: *More info → Run anyway*.

## 🚀 Quick start

1. **Add where episodes come from** — the app ships with **no** sources:
   - **Addons** → install a Stremio addon from the store (*Tienda*) or paste its URL, **or**
   - **Ajustes → Fuentes** (Settings → Sources) → add a **Torznab** indexer (Prowlarr /
     Jackett) or an **RSS** feed (put `{query}` where the search text goes) and press *Probar* (Test).
2. **Ajustes → Idiomas preferidos** (preferred languages) — e.g. *Subtítulos · Español*, then
   *Subtítulos · Inglés*.
3. Open a series, pick an episode, choose a release → **Ver** (Watch).
4. Have Discord open: your friends see what you're watching. 🎉

## 🗂️ Sources & addons

| Type | What it is | Notes |
|---|---|---|
| **Torznab** | The API that Prowlarr and Jackett expose for hundreds of sites | URL like `http://localhost:9696/1/api` + API key; categories follow what you search (anime 5070, films 2000, series 5000) unless you set your own |
| **RSS** | Any torrent feed | `{query}` is replaced by the search; a per-source *default subtitle language* helps feeds that don't tag it |
| **Stremio addon** | An HTTP service with a `manifest.json` | Anime is requested by Kitsu / IMDb / MAL / AniList id, films and series by IMDb id; packs come with the exact file to play |

Addon **catalogues** (lists of addons in Stremio's `addonscollection.json` format) feed the
store. Only the official Stremio catalogue is included; you can add others by URL.

<details>
<summary><b>Language tags the parser understands</b></summary>

| Tag in the release name | Detected as |
|---|---|
| `Sub Español`, `VOSE`, `ESP`, `Spanish` | Spanish subtitles |
| `Sub Latino`, `Sub Español Latino` | Latin-American Spanish subtitles |
| `Audio Latino`, `Latino`, `LAT dub` | Latin-American Spanish audio |
| `Castellano`, `Audio Español` | Spanish (Spain) audio |
| `ENG`, `English`, `Eng Sub` | English subtitles |
| `English Dub`, `Dubbed` | English audio |
| `Dual Audio` | Japanese + English audio |
| `Multi-Subs`, `MultiSub` | several subtitle tracks |
| `RAW`, `Raws` | Japanese audio, no subtitles |
| `VOSTFR` · `PT-BR`, `Legendado` | French · Brazilian Portuguese subtitles |
| 🇪🇸 🇲🇽 🇬🇧 🇧🇷 🇫🇷… (addons) | subtitle language |

</details>

## 🔒 Privacy & safety

- **Torrents share:** while you watch, you also upload pieces to other peers and your IP is
  visible to them. *Descargas* (Downloads) sets an upload limit (500 KB/s by default) and can delete
  episodes when you finish.
- The torrent engine makes **outgoing connections only** — no listening port, no UPnP.
- The local streaming server listens on `127.0.0.1` with a random port and a random token
  in every URL, so other programs or web pages can't use it.
- Sources and addons are treated as untrusted input: time-outs, size caps, and only
  magnet links / torrent URLs / http(s) streams are taken from them.

## 🗺️ Roadmap

- [x] Catalogue, favourites, continue watching, dark & light themes
- [x] Discord Rich Presence
- [x] Torznab / RSS sources, language-aware ranking
- [x] Stremio-compatible addons with an in-app store
- [x] Torrent streaming + bundled mpv
- [x] Player embedded in the app window with its own controls, next-episode countdown
- [x] English & Spanish interface
- [x] Timestamped notes while watching
- [x] Download/upload limits, opt-in sharing (seeding) with consent
- [x] **alpha.9** — local stats dashboard (shared / downloaded / watched)
- [x] **alpha.10** — playlists and a play queue
- [x] **alpha.11** — resume where you left off, automatic next episode
- [x] **alpha.12** — download queue, offline viewing
- [x] **alpha.13** — cast to smart TVs (DLNA)
- [x] **alpha.14** — watch-together rooms on the local network
- [x] **alpha.15–18** — *Random*: a retro arcade that picks what to watch; snapshots in notes
- [x] **alpha.19** — films and series besides anime (Cinemeta catalogue), also in *Random*
- [x] **alpha.20** — cast, credits and statistics on every title page
- [x] **alpha.21** — the app is now AnyTV; clips from the player: video, GIF, WebP or MP3, reframing, speed, size limit, gallery and joining
- [x] **alpha.21** — download queue from each title's page, with finished files tidily named in your own folder
- [x] **alpha.21** — export notes as an offline website, Markdown or a .zip
- [x] **alpha.21** — colour themes and your own colours; a settings file you can open and edit
- [x] **alpha.22** — Linux: .deb, .rpm, .AppImage and .tar.gz (x86_64 and arm64), with the player inside the window
- [ ] Android TV app (.apk) — *being studied*
- [ ] Chromecast and browser guests in rooms (ffmpeg) · rooms over the internet
- [ ] AniList / MAL progress sync, new-episode notifications
- [ ] Code-signed installers and auto-update · macOS builds

The detailed plan (goals, done-when checks, open decisions and a template for new
features) lives in [ROADMAP.md](ROADMAP.md) (Spanish).

## 🛠️ Development

Requirements: Node 20+, Rust stable (and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) to run the desktop app).

```bash
npm install
npm run dev          # UI in a browser at http://localhost:1420 (no Discord/torrents)
npm run tauri dev    # the desktop app
cargo test           # core tests (parser, ranking, sources, addons, streaming server)
cargo run -p anime-tv-core --example stream_check -- '<magnet>'   # end-to-end streaming check
```

```
core/        anime-tv-core — window-less, testable Rust: Discord IPC, release parser,
             sources (Torznab/RSS/Stremio addons), ranking, torrent streaming engine
src-tauri/   the Tauri app: commands the UI calls, mpv launcher
src/         React + TypeScript + Tailwind UI
.github/     Windows and Linux builds on every push to main; a vX.Y.Z-alpha.N tag publishes a pre-release
```

## ⚖️ About content

AnyTV is a player. It does **not** host, index or distribute any video, and it ships
with no sources or content addons — each user adds their own. Use only content you have
the right to watch; downloading or sharing licensed anime without permission may be
illegal where you live.

## 🙏 Credits & third-party

- [mpv](https://mpv.io) (GPLv2+) — bundled on Windows as a separate program, build by
  [shinchiro/mpv-winbuild-cmake](https://github.com/shinchiro/mpv-winbuild-cmake);
  source: <https://github.com/mpv-player/mpv>
- [librqbit](https://github.com/ikatson/rqbit) (Apache-2.0) — torrent engine
- [AniList](https://anilist.co) API — catalogue and artwork · [ani.zip](https://api.ani.zip) — id mappings
- The [Stremio addon protocol](https://github.com/Stremio/stremio-addon-sdk) — AnyTV is
  not affiliated with Stremio or Discord
- Fonts: Outfit, Noto Sans JP, Dela Gothic One (SIL Open Font License)

**License:** to be defined.
