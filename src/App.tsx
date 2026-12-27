import { Heart, SearchX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { genreLabel, type Media } from "./anilist";
import { browse, byId, categoriesOf, explore, genresOf, SECTIONS, type Section } from "./catalog";
import { allEpisodes, epLabel, epShort, firstEpisode, kindOf, nextEpisode, splitEpisode } from "./episodes";
import { Dock, Sidebar, TopBar, type ViewKind } from "./components/Chrome";
import { Details, Empty, Hero, NowWatching, PosterGrid, Reveal, SectionTitle, WideRow, type Now } from "./components/Media";
import { AddonsView } from "./components/Addons";
import { AnimeCursor, type CursorKind, type CustomCursor } from "./components/Cursor";
import { useCursorImages } from "./cursorStore";
import { Picker, type PickTarget } from "./components/Picker";
import { PlayerSession } from "./components/Player";
import { DownloadsView } from "./components/Downloads";
import { NotesView } from "./components/NotesView";
import { ClipsView } from "./components/ClipsView";
import { DownloadDialog } from "./components/DownloadDialog";
import { useClipKeeper } from "./clips";
import { pickFolder, useFolders } from "./folders";
import { applyColors, DEFAULT_COLORS, normalizeColors, type Colors } from "./theme";
import { StatsView } from "./components/StatsView";
import { AddMenu, LibraryNav, PlaylistView, QueuePanel, type EpisodeRef } from "./components/Library";
import { useLibrary } from "./library";
import * as player from "./player";
import { DEFAULT_DOWNLOADS, normalizeDownloads, type DownloadSettings } from "./player";
import { useSeeding } from "./seeding";
import { SettingsView } from "./components/Settings";
import * as discord from "./discord";
import { DEFAULT_CATALOGS, DEFAULT_PREFS, type Catalog, type Prefs, type Ranked, type Source } from "./sources";
import { DEFAULT_LOOK, DEFAULT_PLAYBACK, toSaved, useStored, type DiscordSettings, type Look, type Playback, type Progress, type Saved, type Theme } from "./store";
import * as resume from "./resume";
import { offlineRanked, releaseKey, toOfflineRelease, useOffline, type OfflineItem, type ResolveHint } from "./offline";
import { search as searchSources, wantedFor } from "./sources";
import { useRoom, type HostSync, type RoomPlay } from "./rooms";
import { RoomView } from "./components/RoomView";
import { RandomView } from "./components/RandomView";
import type { Rarity } from "./random";
import { emitTo, listen } from "@tauri-apps/api/event";
import { t, tErr, tn } from "./i18n";

type View = { kind: ViewKind; id?: number; pid?: string };

// screenshots and demos: ?view=random&demo=5&n=5 (rarity 3–5 or "any", n cards)
const params = new URLSearchParams(window.location.search);
const START_VIEW = (params.get("view") as ViewKind | null) ?? "home";
const DEMO = params.get("demo")
  ? { count: Number(params.get("n")) || 1, rarity: (["3", "4", "5"].includes(params.get("demo")!) ? Number(params.get("demo")) : null) as Rarity | null }
  : null;

/** All / films / series / anime: what the home page and Explore show. */
function SectionTabs(props: { value: Section; onChange: (s: Section) => void }) {
  return (
    <div className="mb-4 flex w-fit max-w-full gap-1 rounded-full bg-panel p-1 shadow-soft" role="tablist">
      {SECTIONS.map((s) => (
        <button
          key={s.id}
          role="tab"
          aria-selected={props.value === s.id}
          onClick={() => props.onChange(s.id)}
          className={`h-10 rounded-full px-5 text-[15px] transition-colors max-sm:px-3.5 ${props.value === s.id ? "bg-accent font-medium text-white" : "hover:bg-panel-2"}`}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useStored<Theme>("theme", "dark");
  const [storedColors, setColors] = useStored<Colors>("colors", DEFAULT_COLORS);
  const colors = useMemo(() => normalizeColors(storedColors), [storedColors]);
  const [section, setSection] = useStored<Section>("section", "all");
  const [category, setCategory] = useStored("category", "popular");
  const [favorites, setFavorites] = useStored<Saved[]>("favorites", []);
  const [progress, setProgress] = useStored<Progress[]>("progress", []);
  const [dsettings, setDsettings] = useStored<DiscordSettings>("discord", { enabled: true, clientId: "" });
  const [sources, setSources] = useStored<Source[]>("sources", []);
  const [prefs, setPrefs] = useStored<Prefs>("prefs", DEFAULT_PREFS);
  const [catalogs, setCatalogs] = useStored<Catalog[]>("catalogs", DEFAULT_CATALOGS);
  const [look, setLook] = useStored<Look>("look", DEFAULT_LOOK);
  const [storedPlayback, setPlayback] = useStored<Playback>("playback", DEFAULT_PLAYBACK);
  const playback = { ...DEFAULT_PLAYBACK, ...storedPlayback };
  const [customCursors, setCustomCursors] = useStored<CustomCursor[]>("cursors", []);
  const cursorImages = useCursorImages(customCursors);
  const cursorImage = look.cursor.startsWith("custom:") ? cursorImages[look.cursor.slice(7)] ?? null : null;
  const [pick, setPick] = useState<PickTarget | null>(null);
  const [storedDownloads, setDownloads] = useStored<DownloadSettings>("downloads", DEFAULT_DOWNLOADS);
  const downloads = useMemo(() => normalizeDownloads(storedDownloads), [storedDownloads]);
  const seeding = useSeeding(downloads);
  // download queue: an episode queued without a release gets the same group
  // as last time, else the best match for the user's languages
  const resolveRelease = useCallback(
    async (m: Saved, episode: number, hint: ResolveHint) => {
      const enabled = sources.filter((x) => x.enabled);
      if (enabled.length === 0) return null;
      const res = await searchSources(enabled, wantedFor(m, episode), hint.resolution ? { ...prefs, resolution: hint.resolution } : prefs);
      const usable = res.results.filter((r) => (r.magnet || r.torrentUrl) && !hint.tried.includes(releaseKey(r)));
      // the resolution asked for, if there is any; the remembered release
      // may be another one
      const asked = hint.resolution ? usable.filter((r) => r.parsed.resolution === hint.resolution) : [];
      const best =
        resume.bestFor(asked.length ? asked : usable, resume.releasePickOf(m.id)) ??
        // old seasons are often shared only as a whole: its file is picked
        usable.find((r) => r.seeders !== 0);
      return best ? toOfflineRelease(best) : null;
    },
    [sources, prefs],
  );
  const offline = useOffline(downloads, resolveRelease, (x: OfflineItem) =>
    setToast(t("{title} ya está en tu carpeta", { title: `${x.media.title} · ${epShort(x.media.id, x.episode)}` })),
  );
  const folders = useFolders(downloads);
  useClipKeeper((c, ok) => setToast(ok ? t("Clip guardado: {name}", { name: c.name }) : t("No se pudo crear el clip {name}", { name: c.name })));
  const [getting, setGetting] = useState<Media | null>(null);
  const [session, setSession] = useState<{ target: PickTarget; release: Ranked; key: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [view, setView] = useState<View>({ kind: START_VIEW });
  const [back, setBack] = useState<View>({ kind: "home" });
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState<string | null>(null);
  const [now, setNow] = useState<Now | null>(null);
  const [dstatus, setDstatus] = useState<discord.DiscordStatus>("off");
  const [derror, setDerror] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    applyColors(theme, colors);
  }, [theme, colors]);
  useEffect(() => {
    document.documentElement.dataset.fx = look.effects ? "on" : "off";
  }, [look.effects]);

  // ---- catalogue --------------------------------------------------------
  const categories = categoriesOf(section);
  const cat = categories.find((c) => c.id === category) ?? categories[0];
  const [items, setItems] = useState<Media[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    setItems([]);
    setLoadError(null);
    browse(section, cat.id, section === "all" ? 45 : 30).then(
      (ms) => !stale && setItems(ms),
      (e: Error) => !stale && setLoadError(tErr(e.message)),
    );
    return () => {
      stale = true;
    };
  }, [section, cat.id]);
  const heroItems = useMemo(() => items.filter((m) => m.banner).slice(0, 6), [items]);
  const rest = useMemo(() => items.filter((m) => !heroItems.includes(m)), [items, heroItems]);

  // Cinemeta cannot search inside a genre: the filter is only for browsing
  // there, and a genre one catalogue lacks does not follow to it
  const genreFilter = section === "anime" || !query.trim();
  const shownGenre = genreFilter && genre && genresOf(section).includes(genre) ? genre : null;
  const [results, setResults] = useState<Media[] | null>(null);
  useEffect(() => {
    if (view.kind !== "explore") return;
    let stale = false;
    setResults(null);
    const timer = setTimeout(() => {
      explore(section, query.trim(), shownGenre, 48).then(
        (ms) => !stale && setResults(ms),
        () => !stale && setResults([]),
      );
    }, query ? 350 : 0);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [view.kind, query, shownGenre, section]);

  // ---- navigation -------------------------------------------------------
  const go = useCallback((v: View) => {
    setView((cur) => {
      if (v.kind === "detail" && cur.kind !== "detail") setBack(cur);
      return v;
    });
    document.getElementById("main")?.scrollTo({ top: 0 });
  }, []);
  const openDetail = useCallback((id: number) => go({ kind: "detail", id }), [go]);

  const onQuery = (q: string) => {
    setQuery(q);
    if (view.kind !== "explore") go({ kind: "explore" });
  };

  // ---- favourites & progress -------------------------------------------
  const isFavorite = (id: number) => favorites.some((f) => f.id === id);
  const toggleFavorite = (m: Media) =>
    setFavorites((fs) => (fs.some((f) => f.id === m.id) ? fs.filter((f) => f.id !== m.id) : [toSaved(m), ...fs]));
  const progressOf = (id: number) => progress.find((p) => p.id === id);

  // ---- Discord ----------------------------------------------------------
  const connectDiscord = useCallback(async () => {
    const clientId = dsettings.clientId || discord.DEFAULT_CLIENT_ID;
    setDstatus("connecting");
    setDerror(null);
    try {
      await discord.connect(clientId);
      setDstatus("on");
    } catch (e) {
      setDstatus("error");
      setDerror((e as Error).message);
    }
  }, [dsettings.clientId]);

  // connect on start when the user already set it up
  useEffect(() => {
    if (discord.inTauri && dsettings.enabled) connectDiscord();
  }, []);

  // Discord may be opened after the app: retry every 30 s while it is enabled
  useEffect(() => {
    if (!discord.inTauri || !dsettings.enabled || dstatus !== "error") return;
    const t = setInterval(connectDiscord, 30_000);
    return () => clearInterval(t);
  }, [dstatus, dsettings.enabled, connectDiscord]);

  // keep the Discord status in sync: the app logo while browsing, the
  // series cover and "Watching <series>" while watching
  useEffect(() => {
    if (!discord.inTauri || dstatus !== "on") return;
    if (!dsettings.enabled) {
      discord.clearPresence();
      return;
    }
    const fail = (e: Error) => {
      setDstatus("error");
      setDerror(e.message);
    };
    if (!now) {
      discord
        .setIdle({ text: t("Explorando el catálogo"), logoUrl: discord.LOGO_URL, startedAt: discord.OPENED_AT, appUrl: discord.APP_URL, buttonText: t("Descargar Anime TV") })
        .catch(fail);
      return;
    }
    discord
      .setPresence({
        title: now.media.title,
        episode: kindOf(now.media.id) === "movie" ? undefined : splitEpisode(now.media.id, now.episode).n,
        totalEpisodes: kindOf(now.media.id) === "anime" ? now.media.episodes ?? undefined : undefined,
        coverUrl: now.media.cover,
        infoUrl: now.media.siteUrl,
        startedAt: now.startedAt,
        logoUrl: discord.LOGO_URL,
        episodeText: now.media.episodes && kindOf(now.media.id) === "anime"
          ? t("Episodio {n} de {total}", { n: now.episode, total: now.media.episodes })
          : epLabel(now.media.id, now.episode),
        buttonText: kindOf(now.media.id) === "movie" ? t("Ver la película") : t("Ver la serie"),
      })
      .catch(fail);
  }, [now, dstatus, dsettings.enabled]);

  // ---- watching ---------------------------------------------------------
  const watch = (m: Media | Saved, episode?: number) => {
    const s: Saved = "description" in m ? toSaved(m) : m;
    const ep = episode ?? progressOf(m.id)?.episode ?? firstEpisode(s);
    setNow({ media: s, episode: ep, startedAt: Date.now() });
    setProgress((ps) => [{ ...s, episode: ep, updatedAt: Date.now() }, ...ps.filter((p) => p.id !== s.id)].slice(0, 30));
  };

  // every "watch" goes through the release picker for that episode
  // (`auto`: it picks the release on its own, for the next episode)
  const chooseId = useRef(0);
  const choose = async (m: Media | Saved, episode?: number, start?: number | null, auto = false) => {
    const call = ++chooseId.current;
    let s: Saved = "description" in m ? toSaved(m) : m;
    const known = episode ?? progressOf(m.id)?.episode;
    // downloaded: straight from disk, no search, works without internet
    const local = known != null ? offline.ready(s.id, known) : null;
    if (known != null && local) {
      setSession({ target: { media: s, episode: known, start: start ?? null }, release: offlineRanked(local), key: Date.now() });
      return;
    }
    // the seasons: missing in search results, out of date in saved series
    if (kindOf(s.id) === "series") {
      const fresh = await Promise.race([byId(s.id).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 6000))]);
      if (call !== chooseId.current) return;
      if (fresh) s = toSaved(fresh);
    }
    setPick({ media: s, episode: known ?? firstEpisode(s), start: start ?? null, auto });
  };
  const download = (eps: { media: Saved; episode: number }[]) => offline.add(eps);
  /** passed ~90%: the series continues at the next episode */
  const markWatched = (m: Saved, episode: number) => {
    const next = nextEpisode(m, episode) ?? episode;
    setProgress((ps) => {
      const cur = ps.find((p) => p.id === m.id);
      if (cur && cur.episode > next) return ps;
      return [{ ...m, ...cur, episode: next, updatedAt: Date.now() }, ...ps.filter((p) => p.id !== m.id)].slice(0, 30);
    });
  };
  const notify = useCallback((text: string) => setToast(text), []);
  // a finished download being watched is not moved meanwhile
  const playingFile = session?.release.source === "offline" ? session.release.url : null;
  useEffect(() => {
    if (!playingFile) return;
    player.hold(playingFile);
    return () => player.unhold(playingFile);
  }, [playingFile]);
  const chooseLibrary = async () => {
    try {
      const dir = await pickFolder(t("Carpeta para tus descargas"), folders?.library);
      if (dir) setDownloads({ ...downloads, libraryDir: dir });
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);
  // a release chosen → play it (torrent + mpv); no release → just mark it
  const onPicked = (r: Ranked | null, start: number | null) => {
    if (!pick) return;
    if (r) {
      resume.rememberRelease(pick.media.id, r);
      setSession({ target: { ...pick, start, auto: false }, release: r, key: Date.now() });
    } else {
      watch(pick.media, pick.episode);
      notify(t("Episodio marcado como «viendo»"));
    }
    setPick(null);
  };

  // ---- watch together (rooms) ----------------------------------------------
  const [roomName, setRoomName] = useStored("roomName", "");
  const [drift, setDrift] = useState<number | null>(null);
  const local = useRef<{ pos: number | null; paused: boolean }>({ pos: null, paused: false });
  /** a guest: open what the host plays (from disk when downloaded) */
  const playFromRoom = (p: RoomPlay, at: number | null) => {
    const ready = offline.ready(p.media.id, p.episode);
    const release: Ranked = ready
      ? offlineRanked(ready)
      : { ...offlineRanked({ id: "", media: p.media, episode: p.episode, release: p.release, state: "done", addedAt: 0, path: null }), ...p.release, url: p.release.url };
    setPick(null);
    setSession({ target: { media: p.media, episode: p.episode, start: at && at > 1 ? at : 0 }, release, key: Date.now() });
  };
  const applySync = (s: HostSync) => {
    if (!sessionRef.current) return;
    const target = s.pos + (s.playing ? 0.2 : 0);
    const { pos, paused } = local.current;
    if (pos == null) return; // still loading: the start position comes from the host
    const d = pos - target;
    setDrift(d);
    if (Math.abs(d) > 1.5) player.cmd("seek", target, "absolute");
    if (s.playing === paused) player.cmd("set_property", "pause", !s.playing);
  };
  const room = useRoom({
    name: roomName.trim() || t("Invitado"),
    onPlay: (p) => playFromRoom(p, roomRef.current?.hostSync?.pos ?? null),
    onSync: (s) => applySync(s),
    notify,
  });
  const roomRef = useRef(room);
  roomRef.current = room;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const inRoom = !!room.room;
  const isHost = !!room.room?.host;

  // the host: what starts playing starts for everybody
  useEffect(() => {
    if (!isHost || !session) return;
    const { media, episode } = session.target;
    const saved = offline.ready(media.id, episode)?.release;
    const r = session.release;
    room.announce({
      media,
      episode,
      release: saved
        ? { ...saved, url: null }
        : { ...toOfflineRelease(r), url: r.url && /^https?:\/\//.test(r.url) ? r.url : null },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, session?.key]);

  // everybody: follow the player (position, pause) for sync and status
  useEffect(() => {
    if (!inRoom || !session) {
      room.setStatus("idle");
      local.current = { pos: null, paused: false };
      setDrift(null);
      return;
    }
    room.setStatus("loading");
    let lastSent = 0;
    const un = player.onMpv((e) => {
      if (e.event !== "property-change") return;
      if (e.name === "pause" && typeof e.data === "boolean") {
        local.current.paused = e.data;
        if (isHost && local.current.pos != null) room.sync(!e.data, local.current.pos);
      }
      if (e.name === "time-pos" && typeof e.data === "number") {
        const prev = local.current.pos;
        local.current.pos = e.data;
        room.setStatus("playing");
        // the host: a seek is sent at once, otherwise every 2 s
        if (isHost && (prev == null || Math.abs(e.data - prev) > 3 || Date.now() - lastSent > 2000)) {
          lastSent = Date.now();
          room.sync(!local.current.paused, e.data);
        }
        // a guest that just started: jump to the host
        if (!isHost && prev == null && roomRef.current.hostSync) applySync(roomRef.current.hostSync);
      }
    });
    return () => {
      un.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inRoom, isHost, session?.key]);

  // the embedded player's controls show the room (chat lines, reactions)
  useEffect(() => {
    if (!discord.inTauri) return;
    emitTo(player.OVERLAY, "room-overlay", {
      inRoom,
      host: isHost,
      drift,
      chat: room.chat.filter((c) => !c.system).slice(-4).map((c) => ({ key: c.key, name: c.name, text: c.text, mine: c.id === room.me })),
      reactions: room.reactions,
    }).catch(() => {});
  }, [inRoom, isHost, drift, room.chat, room.reactions, room.me]);
  useEffect(() => {
    if (!discord.inTauri) return;
    const un = listen<{ kind: "react" | "chat"; value: string }>("room-send", (e) => {
      if (e.payload.kind === "react") roomRef.current.react(e.payload.value);
      else roomRef.current.say(e.payload.value);
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  // speed limits follow what is happening: watching or only sharing
  const watching = !!session;
  useEffect(() => {
    player.limits(downloads.downloadKib, watching ? downloads.uploadKib : downloads.seed.uploadKib);
  }, [watching, downloads.downloadKib, downloads.uploadKib, downloads.seed.uploadKib]);

  // ---- library: playlists and the queue -----------------------------------
  const library = useLibrary();
  const [queueOpen, setQueueOpen] = useState(false);
  const [menu, setMenu] = useState<{
    target: EpisodeRef[];
    at: { x: number; y: number };
    fromPlaylist?: { id: string; itemId: string } | null;
    onPlay?: () => void;
  } | null>(null);
  /** play items[i], then the rest of the list from the queue */
  const playItems = (items: { media: Saved; episode: number }[], i: number) => {
    const [first, ...rest] = items.slice(Math.max(0, i));
    if (!first) return;
    library.setUpNext(rest);
    choose(first.media, first.episode);
  };

  // ---- render -----------------------------------------------------------
  /** a title known only by a note or a clip */
  const savedOf = (id: number, title: string, cover: string | null): Saved =>
    [...progress, ...favorites].find((x) => x.id === id) ?? {
      id, title, cover: cover ?? "", banner: null, episodes: null,
      siteUrl: "", year: null, format: kindOf(id) === "movie" ? "MOVIE" : null,
    };
  let content: ReactNode;
  switch (view.kind) {
    case "home":
      content = (
        <>
        <SectionTabs value={section} onChange={setSection} />
        {loadError ? (
        <Empty title={t("No se pudo cargar el catálogo")} text={t("{error}. Revisa tu conexión a internet.", { error: loadError })} />
      ) : (
        <>
          <Hero
            items={heroItems}
            badge={cat.badge}
            isFavorite={isFavorite}
            onWatch={(m) => choose(m)}
            onOpen={openDetail}
            onFavorite={toggleFavorite}
          />
          <Reveal>
            <SectionTitle title={t("Te puede gustar")} action={t("Ver todo")} onAction={() => go({ kind: "explore" })} />
            <WideRow items={rest.slice(0, 9)} onOpen={openDetail} onWatch={(m) => choose(m)} />
          </Reveal>
          <Reveal>
            <SectionTitle title={t("Más en {category}", { category: cat.label.toLowerCase() })} />
            <PosterGrid items={rest.slice(9)} onOpen={openDetail} loading={items.length === 0} />
          </Reveal>
        </>
        )}
        </>
      );
      break;
    case "explore":
      content = (
        <div className="fade-in">
          <h1 className="text-[26px] font-medium">{query.trim() ? t("Resultados para «{q}»", { q: query.trim() }) : t("Explorar")}</h1>
          <div className="mt-4">
            <SectionTabs value={section} onChange={setSection} />
          </div>
          <div className={`no-scrollbar mb-6 flex gap-2 overflow-x-auto ${genreFilter ? "" : "hidden"}`}>
            {[null, ...genresOf(section)].map((g) => (
              <button
                key={g ?? "all"}
                onClick={() => setGenre(g)}
                className={`h-10 shrink-0 rounded-full px-4 text-[14.5px] ${
                  shownGenre === g ? "bg-accent text-white" : "bg-panel hover:bg-panel-2"
                }`}
              >
                {g ? genreLabel(g) : t("Todos los géneros")}
              </button>
            ))}
          </div>
          {results && results.length === 0 ? (
            <Empty icon={<SearchX size={24} />} title={t("Sin resultados")} text={t("Prueba con el título original o en inglés, en otra sección o sin filtro de género.")} />
          ) : (
            <PosterGrid items={results ?? []} onOpen={openDetail} loading={results === null} />
          )}
        </div>
      );
      break;
    case "favorites":
      content = (
        <div className="fade-in">
          <h1 className="mb-6 text-[26px] font-medium">{t("Favoritos")}</h1>
          {favorites.length === 0 ? (
            <Empty icon={<Heart size={24} />} title={t("Aún no tienes favoritos")} text={t("Pulsa el corazón en un título para guardarlo aquí.")} />
          ) : (
            <PosterGrid items={favorites} onOpen={openDetail} />
          )}
        </div>
      );
      break;
    case "notes":
      content = (
        <NotesView
          notify={notify}
          onOpen={openDetail}
          onPlay={(n, time) => choose(savedOf(n.mediaId, n.series, n.cover), n.episode, time)}
        />
      );
      break;
    case "clips":
      content = (
        <ClipsView
          settings={downloads}
          notify={notify}
          onOpen={openDetail}
          onScene={(c) => choose(savedOf(c.mediaId, c.series, c.cover), c.episode, c.start)}
        />
      );
      break;
    case "playlist": {
      const pl = library.playlists.find((p) => p.id === view.pid);
      content = pl ? (
        <PlaylistView
          playlist={pl}
          library={library}
          watchedUpTo={(id) => progressOf(id)?.episode ?? 0}
          onPlay={playItems}
          onOpenSeries={openDetail}
          onMenu={(target, at, itemId) =>
            setMenu({
              target,
              at,
              fromPlaylist: itemId ? { id: pl.id, itemId } : null,
              onPlay: () => playItems(pl.items, pl.items.findIndex((x) => x.id === itemId)),
            })
          }
          onDeleted={() => {
            notify(t("Lista eliminada"));
            go({ kind: "home" });
          }}
        />
      ) : (
        <Empty title={t("Esta lista ya no existe")} />
      );
      break;
    }
    case "random":
      content = (
        <RandomView
          seenIds={[...progress, ...favorites].map((x) => x.id)}
          onWatch={(m) => choose(m)}
          onOpen={openDetail}
          onMenu={(m, at) => {
            const eps = allEpisodes(m);
            setMenu({ target: (eps.length ? eps : [firstEpisode(m)]).map((episode) => ({ media: toSaved(m), episode })), at });
          }}
          demo={DEMO}
        />
      );
      break;
    case "room":
      content = (
        <RoomView
          room={room}
          name={roomName}
          onName={setRoomName}
          notify={notify}
          drift={drift}
          onWatch={!isHost && room.current && !session ? () => playFromRoom(room.current!, room.hostSync?.pos ?? null) : null}
        />
      );
      break;
    case "stats":
      content = <StatsView onOpen={openDetail} notify={notify} />;
      break;
    case "downloads":
      content = <DownloadsView settings={downloads} onSettings={setDownloads} seeding={seeding} offline={offline} folders={folders} notify={notify} onExplore={() => go({ kind: "explore" })} onPlay={(m, ep) => choose(m, ep)} onOpen={openDetail} />;
      break;
    case "addons":
      content = <AddonsView sources={sources} onSources={setSources} catalogs={catalogs} onCatalogs={setCatalogs} notify={notify} />;
      break;
    case "settings":
      content = (
        <SettingsView
          theme={theme}
          onTheme={setTheme}
          colors={colors}
          onColors={setColors}
          notify={notify}
          discord={dsettings}
          onDiscord={setDsettings}
          status={dstatus}
          error={derror}
          onConnect={connectDiscord}
          sources={sources}
          onSources={setSources}
          prefs={prefs}
          onPrefs={setPrefs}
          look={look}
          onLook={setLook}
          playback={playback}
          onPlayback={setPlayback}
          customCursors={customCursors}
          onCustomCursors={setCustomCursors}
          cursorImages={cursorImages}
          onDisconnect={() => {
            discord.disconnect();
            setDstatus("off");
          }}
        />
      );
      break;
    case "detail": {
      const p = progressOf(view.id!);
      content = (
        <Details
          id={view.id!}
          watchedUpTo={p?.episode ?? 0}
          current={now && now.media.id === view.id ? now.episode : null}
          isFavorite={isFavorite(view.id!)}
          onBack={() => go(back)}
          onWatch={(m, ep) => choose(m, ep)}
          onFavorite={toggleFavorite}
          onMenu={(m, eps, at) => setMenu({ target: eps.map((episode) => ({ media: toSaved(m), episode })), at })}
          onDownload={setGetting}
          offlineState={(ep) => offline.items.find((x) => x.media.id === view.id && x.episode === ep)?.state ?? null}
        />
      );
      break;
    }
  }

  const playing = now;
  return (
    <div className="flex h-full flex-col gap-4 p-4">
      <div className="ambient" aria-hidden>
        <i />
        <i />
      </div>
      <TopBar
        query={query}
        onQuery={onQuery}
        categories={categories}
        active={view.kind === "home" ? cat.id : null}
        onCategory={(id) => {
          setCategory(id);
          go({ kind: "home" });
        }}
        onMore={() => go({ kind: "explore" })}
        theme={theme}
        onTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
        discord={dstatus}
        onDiscord={() => go({ kind: "settings" })}
        queueCount={library.queue.length}
        onQueue={() => setQueueOpen(true)}
      />
      <div className="flex min-h-0 flex-1 gap-5">
        <Sidebar
          view={view.kind}
          onView={(k) => go({ kind: k })}
          progress={progress.slice(0, 8)}
          pending={offline.items.filter((x) => x.state === "queued" || x.state === "downloading").length}
          onResume={(p) => choose(p, p.episode)}
          onOpen={openDetail}
          extra={
            <LibraryNav
              library={library}
              active={view.kind === "playlist" ? view.pid ?? null : null}
              onOpen={(pid) => go({ kind: "playlist", pid })}
              onCreate={() => {
                const p = library.create(t("Mi lista nº {n}", { n: library.playlists.length + 1 }));
                go({ kind: "playlist", pid: p.id });
              }}
            />
          }
        />
        <main id="main" className="min-w-0 flex-1 overflow-y-auto pr-1 max-md:pb-24">
          <div key={`${view.kind}-${view.id ?? ""}-${view.pid ?? ""}`} className="view-enter">
            {content}
          </div>
          {playing && !session && (
            <NowWatching
              now={playing}
              discord={dsettings.enabled ? dstatus : "off"}
              onOpen={openDetail}
              onEpisode={(ep) => choose(playing.media, ep)}
              onStop={() => setNow(null)}
            />
          )}
        </main>
      </div>
      <Dock view={view.kind} onView={(k) => go({ kind: k })} />
      <AnimeCursor kind={look.cursor as CursorKind} size={look.cursorSize} image={cursorImage} />
      {pick && (
        <Picker
          target={pick}
          sources={sources}
          prefs={prefs}
          onClose={() => setPick(null)}
          onPlay={onPicked}
          onDownload={(r) => {
            const n = offline.add([{ media: pick.media, episode: pick.episode, release: r }]);
            resume.rememberRelease(pick.media.id, r);
            notify(n ? t("Añadido a Descargas") : t("Ya está en Descargas"));
            if (pick.download) setPick(null);
          }}
          onSettings={() => {
            setPick(null);
            go({ kind: "settings" });
            setTimeout(() => document.getElementById("sources")?.scrollIntoView({ behavior: "smooth" }), 50);
          }}
          notify={notify}
        />
      )}
      {getting && (
        <DownloadDialog
          media={getting}
          watchedUpTo={progressOf(getting.id)?.episode ?? 0}
          hasSources={sources.some((x) => x.enabled)}
          usual={prefs.resolution}
          folder={folders?.library ?? null}
          state={(ep) => offline.items.find((x) => x.media.id === getting.id && x.episode === ep)?.state ?? null}
          onDownload={(eps, resolution) => {
            const n = offline.add(eps.map((episode) => ({ media: toSaved(getting), episode, resolution })));
            notify(tn(n, "Añadido a Descargas", "{n} episodios añadidos a Descargas"));
            setGetting(null);
          }}
          onChoose={(episode) => {
            setPick({ media: toSaved(getting), episode, download: true });
            setGetting(null);
          }}
          onFolder={chooseLibrary}
          onSources={() => {
            setGetting(null);
            go({ kind: "addons" });
          }}
          onClose={() => setGetting(null)}
        />
      )}
      {session && (
        <PlayerSession
          key={session.key}
          target={session.target}
          release={session.release}
          downloads={downloads}
          prefs={prefs}
          onPlaying={() => watch(session.target.media, session.target.episode)}
          onWatched={() => markWatched(session.target.media, session.target.episode)}
          nextEpisode={library.queue.length > 0 ? null : nextEpisode(session.target.media, session.target.episode)}
          onNext={
            // a guest follows the host: no next of its own
            inRoom && !isHost
              ? null
              : // the queue first (a playlist, "play next"), else the series' next episode
            library.queue.length > 0
              ? () => {
                  const q = library.shift();
                  if (q) choose(q.media, q.episode, null, playback.autoNext);
                }
              : nextEpisode(session.target.media, session.target.episode) != null
                ? () => choose(session.target.media, nextEpisode(session.target.media, session.target.episode)!, null, playback.autoNext)
                : null
          }
          onRepick={() => choose(session.target.media, session.target.episode)}
          onOpened={(o) => {
            player.hold(o.id);
            seeding.claim(o.id);
          }}
          onRelease={(o) => {
            player.unhold(o.id);
            seeding.release({
              id: o.id,
              fileIdx: o.fileIdx,
              mediaId: session.target.media.id,
              series: session.target.media.title,
              episode: session.target.episode,
              cover: session.target.media.cover,
            });
          }}
          onEnd={() => {
            setSession(null);
            setNow(null);
          }}
        />
      )}
      {queueOpen && (
        <QueuePanel
          library={library}
          now={session ? session.target : now ? { media: now.media, episode: now.episode } : null}
          onPlayQueued={(q) => {
            library.dequeue(q.id);
            setQueueOpen(false);
            choose(q.media, q.episode);
          }}
          onClose={() => setQueueOpen(false)}
        />
      )}
      {menu && (
        <AddMenu
          at={menu.at}
          target={menu.target}
          library={library}
          fromPlaylist={menu.fromPlaylist}
          onPlay={menu.onPlay}
          onDownload={download}
          onCreated={() => {}}
          notify={notify}
          onClose={() => setMenu(null)}
        />
      )}
      {toast && (
        <div className="fade-in fixed top-20 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-invert px-5 py-3 text-[14.5px] text-invert-ink shadow-soft">
          {toast}
        </div>
      )}
    </div>
  );
}
