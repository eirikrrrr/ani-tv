<p align="center">
  <img src="docs/assets/banner.png" alt="AnyTV — películas, series y anime con tus amigos" width="100%">
</p>

<p align="center">
  <a href="README.md">English</a> · <b>Español</b>
</p>

<p align="center">
  <a href="https://github.com/eirikrrrr/ani-tv/releases"><img alt="Última versión" src="https://img.shields.io/github/v/release/eirikrrrr/ani-tv?include_prereleases&label=versi%C3%B3n&color=e5162a&style=for-the-badge"></a>
  <a href="https://github.com/eirikrrrr/ani-tv/actions/workflows/windows.yml"><img alt="Build de Windows" src="https://img.shields.io/github/actions/workflow/status/eirikrrrr/ani-tv/windows.yml?branch=main&label=build%20windows&style=for-the-badge"></a>
  <img alt="Plataforma" src="https://img.shields.io/badge/plataforma-Windows%20%7C%20Linux-111?style=for-the-badge">
  <img alt="Hecho con Tauri" src="https://img.shields.io/badge/Tauri%202-Rust%20%2B%20React-111?style=for-the-badge&logo=tauri">
</p>

<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="72" alt="Logo de AnyTV"><br>
  <b>Un reproductor de escritorio de anime, películas y series que enseña a tus amigos lo que estás viendo.</b><br>
  Explora el catálogo, elige un episodio en <i>tu</i> idioma, empieza a verlo en segundos —<br>
  y tu perfil de Discord cambia a la portada de la serie: <i>«Viendo … · Episodio 5»</i>.
</p>

<p align="center">
  <img src="docs/assets/home.jpg" alt="Pantalla de inicio de AnyTV: películas populares" width="92%">
</p>

> [!NOTE]
> AnyTV está en **alpha**. El catálogo, Discord, las fuentes, los addons y el streaming
> por torrent funcionan; puede haber detalles por pulir. La interfaz está en **español e
> inglés**. Las capturas de Inicio, Explorar y las fichas muestran datos públicos reales; las
> más pequeñas usan un catálogo inventado. Los carteles y las fotos son de sus propietarios.

---

## ✨ Lo más destacado

| | |
|:--|:--|
| 🎌 **Primero tus idiomas** — la app lee en el nombre de cada release el idioma del audio y de los subtítulos (español, español latino, inglés, raws en japonés, portugués, francés…) y ordena los resultados según *tu* lista, luego por calidad y seeders. | <img src="docs/assets/picker.png" alt="Selector de releases ordenado por idioma" width="100%"> |
| ⚡ **Empieza en segundos** — el episodio se descarga en orden de reproducción y se reproduce con **mpv** (incluido) dentro de la propia ventana en cuanto hay búfer. Salta a cualquier punto: esas partes se descargan primero. | <img src="docs/assets/player.png" alt="Cargando antes de reproducir" width="100%"> |
| 🧩 **Addons compatibles con Stremio** — tienda dentro de la app, instalación por URL o enlace `stremio://` y modal para instalar con un clic. Los addons se consultan por id de Kitsu / IMDb / MAL automáticamente. | <img src="docs/assets/addon-modal.png" alt="Modal de instalación de un addon" width="100%"> |
| 🎮 **Discord Rich Presence** — el logo de la app mientras navegas; la portada, el episodio y el tiempo mientras ves. Funciona sin configurar nada y sin iniciar sesión. | <img src="docs/assets/details-light.png" alt="Ficha de una serie, tema claro" width="100%"> |
| 🦊 **Cursor animado y movimiento** — personajes chibi (o tu propio GIF) como puntero, pétalos de sakura y transiciones suaves. Modo oscuro y claro, temas listos o tus propios colores. Los ajustes están en un `settings.json` que puedes abrir y editar. | <img src="docs/assets/settings.png" alt="Ajustes del cursor animado" width="100%"> |

<p align="center">
  <img src="docs/assets/explore.jpg" alt="Explorar: películas por género" width="92%">
</p>
<p align="center">
  <img src="docs/assets/addons.png" alt="Tienda de addons" width="62%">
</p>

## 🎬 Reparto y estadísticas en cada ficha

<p align="center">
  <img src="docs/assets/title-series.jpg" alt="Ficha de una serie: temporadas, reparto y nota media por temporada" width="92%">
</p>
<p align="center">
  <img src="docs/assets/title-film.jpg" alt="Ficha de una película: reparto, créditos y datos" width="45%">
  <img src="docs/assets/title-anime.jpg" alt="Ficha de un anime: episodios, personajes y voces" width="45%">
</p>

Reparto con foto y personaje (actores de voz en anime), datos de producción, premios, taquilla y
notas. Datos: Cinemeta, TVmaze, Wikidata / Wikimedia Commons y AniList. Los carteles y las fotos
son de sus propietarios.

## 🔧 Cómo funciona

<p align="center">
  <img src="docs/assets/how-it-works-es.png" alt="AniList → tus fuentes → ranking → streaming torrent → mpv, con presencia en Discord" width="100%">
</p>

## 📥 Descarga

1. Entra en **[Releases](https://github.com/eirikrrrr/ani-tv/releases)** y descarga la última:
   - `AnyTV_…_x64-setup.exe` — instalador (recomendado), o el `.msi`
   - `anytv-…-windows-x64-portable.zip` — sin instalar: descomprime y abre `anytv.exe`
   - **Linux** (x86_64 y arm64): `.deb`, `.rpm`, `.AppImage` o `.tar.gz`. En Debian / Ubuntu:
     `sudo apt install ./AnyTV_*.deb`, que instala también mpv; con los dos últimos, instala tú
     el paquete `mpv`. Hace falta una distribución de 2022 o más nueva
2. Windows 10/11 ya traen WebView2. Los ejecutables aún no están firmados, así que
   SmartScreen puede avisar: *Más información → Ejecutar de todas formas*.

## 🚀 Primeros pasos

1. **Añade de dónde salen los episodios** — la app **no** trae ninguna fuente:
   - **Addons** → instala un addon de Stremio desde la *Tienda* o pega su URL, **o**
   - **Ajustes → Fuentes** → añade un indexador **Torznab** (Prowlarr / Jackett) o un feed
     **RSS** (pon `{query}` donde va la búsqueda) y pulsa *Probar*.
2. **Ajustes → Idiomas preferidos** — por ejemplo *Subtítulos · Español* y luego *Subtítulos · Inglés*.
3. Abre una serie, elige un episodio y un release → **Ver**.
4. Con Discord abierto, tus amigos ven lo que estás viendo. 🎉

## 🗂️ Fuentes y addons

| Tipo | Qué es | Notas |
|---|---|---|
| **Torznab** | La API que exponen Prowlarr y Jackett para cientos de sitios | URL tipo `http://localhost:9696/1/api` + API key; las categorías siguen lo que buscas (anime 5070, películas 2000, series 5000) salvo que pongas las tuyas |
| **RSS** | Cualquier feed de torrents | `{query}` se sustituye por la búsqueda; el *idioma de subtítulos por defecto* ayuda con feeds que no lo indican |
| **Addon de Stremio** | Un servicio HTTP con un `manifest.json` | El anime se pide por id de Kitsu / IMDb / MAL / AniList; las películas y series, por id de IMDb; en los packs viene el archivo exacto |

Los **catálogos de addons** (listas en el formato `addonscollection.json` de Stremio)
alimentan la tienda. Solo se incluye el catálogo oficial de Stremio; puedes añadir otros por URL.

<details>
<summary><b>Etiquetas de idioma que entiende el parser</b></summary>

| Etiqueta en el nombre | Se detecta como |
|---|---|
| `Sub Español`, `VOSE`, `ESP`, `Spanish` | subtítulos en español |
| `Sub Latino`, `Sub Español Latino` | subtítulos en español latino |
| `Audio Latino`, `Latino`, `LAT dub` | audio en español latino |
| `Castellano`, `Audio Español` | audio en español (España) |
| `ENG`, `English`, `Eng Sub` | subtítulos en inglés |
| `English Dub`, `Dubbed` | audio en inglés |
| `Dual Audio` | audio japonés + inglés |
| `Multi-Subs`, `MultiSub` | varias pistas de subtítulos |
| `RAW`, `Raws` | audio japonés, sin subtítulos |
| `VOSTFR` · `PT-BR`, `Legendado` | subtítulos en francés · portugués de Brasil |
| 🇪🇸 🇲🇽 🇬🇧 🇧🇷 🇫🇷… (addons) | idioma de subtítulos |

</details>

## 🔒 Privacidad y seguridad

- **Los torrents comparten:** mientras ves también subes partes a otros peers y tu IP es
  visible para ellos. En *Descargas* hay límite de subida (500 KB/s por defecto) y opción de
  borrar el episodio al terminar.
- El motor torrent solo hace **conexiones salientes**: no abre puertos ni usa UPnP.
- El servidor local de streaming escucha en `127.0.0.1`, con puerto aleatorio y un token
  aleatorio en cada URL, así que otros programas o páginas web no pueden usarlo.
- Las fuentes y los addons se tratan como datos no confiables: timeouts, límites de tamaño
  y solo se aceptan magnets, URLs de torrents y streams http(s).

## 🗺️ Hoja de ruta

- [x] Catálogo, favoritos, continuar viendo, tema oscuro y claro
- [x] Discord Rich Presence
- [x] Fuentes Torznab / RSS y ranking por idioma
- [x] Addons compatibles con Stremio con tienda integrada
- [x] Streaming por torrent + mpv incluido
- [x] Reproductor dentro de la ventana con controles propios y cuenta atrás al siguiente episodio
- [x] Interfaz en inglés y español
- [x] Notas con minuto mientras ves
- [x] Límites de descarga y subida, compartir (seeding) con tu consentimiento
- [x] **alpha.9**: panel de estadísticas local (compartido, descargado, visto)
- [x] **alpha.10**: listas y cola de reproducción
- [x] **alpha.11**: continuar donde lo dejaste, siguiente episodio automático
- [x] **alpha.12**: cola de descargas, ver sin conexión
- [x] **alpha.13**: enviar a la smart TV (DLNA)
- [x] **alpha.14**: rooms para ver con amigos en la red local
- [x] **alpha.15–18**: *Aleatorio*, una recreativa retro que elige qué ver; capturas en las notas
- [x] **alpha.19**: películas y series además de anime (catálogo Cinemeta), también en *Aleatorio*
- [x] **alpha.20**: reparto, créditos y estadísticas en cada ficha
- [x] **alpha.21**: la app pasa a llamarse AnyTV; clips desde el reproductor: vídeo, GIF, WebP o MP3, encuadre, velocidad, límite de tamaño, galería y unión
- [x] **alpha.21**: cola de descargas desde cada ficha, con los archivos terminados bien nombrados en tu carpeta
- [x] **alpha.21**: exportar las notas como sitio web sin conexión, Markdown o .zip
- [x] **alpha.21**: temas de color y colores propios; archivo de configuración que puedes abrir y editar
- [x] **alpha.22**: Linux, con .deb, .rpm, .AppImage y .tar.gz (x86_64 y arm64) y el reproductor dentro de la ventana
- [ ] App para Android TV (.apk), *en estudio*
- [ ] Chromecast e invitados por navegador en las rooms (ffmpeg) · rooms por internet
- [ ] Sincronizar progreso con AniList / MAL, avisos de episodios nuevos
- [ ] Instaladores firmados y actualización automática · builds para macOS

El plan detallado (objetivos, cuándo está listo cada cosa, decisiones pendientes y una
plantilla para features nuevas) está en [ROADMAP.md](ROADMAP.md).

## 🛠️ Desarrollo

Requisitos: Node 20+, Rust estable (y los [requisitos de Tauri](https://tauri.app/start/prerequisites/) para la app de escritorio).

```bash
npm install
npm run dev          # interfaz en el navegador en http://localhost:1420 (sin Discord ni torrents)
npm run tauri dev    # la app de escritorio
cargo test           # tests del núcleo (parser, ranking, fuentes, addons, servidor de streaming)
cargo run -p anime-tv-core --example stream_check -- '<magnet>'   # prueba de streaming de punta a punta
```

```
core/        anime-tv-core — Rust sin ventana y testeable: Discord IPC, parser de releases,
             fuentes (Torznab/RSS/addons de Stremio), ranking, motor de streaming torrent
src-tauri/   la app Tauri: comandos que llama la interfaz, lanzador de mpv
src/         interfaz en React + TypeScript + Tailwind
.github/     builds de Windows y Linux en cada push a main; un tag vX.Y.Z-alpha.N publica una pre-release
```

## ⚖️ Sobre el contenido

AnyTV es un reproductor. **No** aloja, indexa ni distribuye vídeo, y no trae fuentes ni
addons de contenido: cada usuario añade los suyos. Usa solo contenido que tengas derecho a
ver; descargar o compartir anime con licencia sin permiso puede ser ilegal en tu país.

## 🙏 Créditos y terceros

- [mpv](https://mpv.io) (GPLv2+) — incluido en Windows como programa aparte, build de
  [shinchiro/mpv-winbuild-cmake](https://github.com/shinchiro/mpv-winbuild-cmake);
  código fuente: <https://github.com/mpv-player/mpv>
- [librqbit](https://github.com/ikatson/rqbit) (Apache-2.0) — motor torrent
- API de [AniList](https://anilist.co) — catálogo e imágenes · [ani.zip](https://api.ani.zip) — correspondencia de ids
- El [protocolo de addons de Stremio](https://github.com/Stremio/stremio-addon-sdk) — AnyTV
  no está afiliado a Stremio ni a Discord
- Fuentes tipográficas: Outfit, Noto Sans JP, Dela Gothic One (SIL Open Font License)

**Licencia:** por definir.
