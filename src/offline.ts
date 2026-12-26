// Download queue and offline viewing (F3-B): episodes downloaded whole to
// the download folder, a few at a time and in queue order, that play from
// disk without a connection afterwards.
//
// The list lives in localStorage (`atv.offline`); the torrent engine does
// not remember torrents between runs, so an unfinished download is added
// again on the next start and carries on from what is already on disk.
// Episodes queued without a release (a whole season, a playlist) get one
// when their turn comes: the same group as last time, else the best match.

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { inTauri } from "./discord";
import * as player from "./player";
import type { DownloadSettings, EngineStatus } from "./player";
import * as stats from "./stats";
import { newId, type Ranked } from "./sources";
import { t } from "./i18n";
import type { Saved } from "./store";

/** What is needed to fetch a release again (a Ranked minus the ranking). */
export type OfflineRelease = Pick<Ranked, "source" | "title" | "magnet" | "torrentUrl" | "infoHash" | "fileIdx" | "size">;

export type OfflineState = "queued" | "downloading" | "paused" | "done" | "error" | "missing";

export type OfflineItem = {
  id: string;
  media: Saved;
  episode: number;
  /** null = choose one when its turn comes */
  release: OfflineRelease | null;
  state: OfflineState;
  error?: string | null;
  /** file on disk (known once the torrent opened) */
  path?: string | null;
  size?: number | null;
  /** bytes of the file already downloaded */
  done?: number;
  addedAt: number;
  finishedAt?: number | null;
};

/** Live numbers of a running download (not stored). */
export type OfflineLive = { torrentId: number; fileIdx: number; status: EngineStatus | null };

const KEY = "atv.offline";

function load(): OfflineItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as OfflineItem[];
    // nothing is running at start: what was downloading waits for its turn
    return Array.isArray(raw) ? raw.map((x) => (x.state === "downloading" ? { ...x, state: "queued" as const } : x)) : [];
  } catch {
    return [];
  }
}
function save(items: OfflineItem[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable */
  }
}

const sourcesOf = (r: OfflineRelease) => [r.torrentUrl, r.magnet].filter((s): s is string => !!s);
export const toOfflineRelease = (r: Ranked): OfflineRelease => ({
  source: r.source, title: r.title, magnet: r.magnet, torrentUrl: r.torrentUrl, infoHash: r.infoHash, fileIdx: r.fileIdx, size: r.size,
});

/** A downloaded episode as a release the player opens from disk. */
export function offlineRanked(item: OfflineItem): Ranked {
  return {
    source: "offline",
    title: item.release?.title ?? item.path ?? "",
    magnet: null,
    torrentUrl: null,
    infoHash: item.release?.infoHash ?? null,
    size: item.size ?? null,
    seeders: null,
    leechers: null,
    published: null,
    infoUrl: null,
    fileIdx: null,
    url: item.path ?? null,
    exact: true,
    parsed: {
      group: null, title: item.media.title, season: null, episode: item.episode, episodeEnd: null, batch: false,
      version: null, resolution: null, codec: null, audio: [], subs: [], raw: false,
    },
    score: 0,
    languageMatch: null,
  };
}

const localFile = (path: string) => (inTauri ? invoke<number | null>("local_file", { path }).catch(() => null) : Promise.resolve(null));
const pause = (id: number, paused: boolean) => invoke<void>("engine_pause", { id, paused });

export function useOffline(
  settings: DownloadSettings,
  /** a release for an episode queued without one (null = none found) */
  resolve: (media: Saved, episode: number) => Promise<OfflineRelease | null>,
) {
  const [items, setItems] = useState<OfflineItem[]>(load);
  const [live, setLive] = useState<Record<string, OfflineLive>>({});
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const liveRef = useRef(live);
  liveRef.current = live;
  const cfg = useRef(settings);
  cfg.current = settings;
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;
  const starting = useRef(new Set<string>());

  useEffect(() => {
    save(items);
    player.keepFiles(items.filter((x) => x.path && x.state !== "missing").map((x) => x.path!));
  }, [items]);

  const patch = useCallback((id: string, p: Partial<OfflineItem>) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x))), []);

  /** files of finished downloads that are no longer there */
  useEffect(() => {
    if (!inTauri) return;
    for (const x of itemsRef.current) {
      if (x.state !== "done" || !x.path) continue;
      localFile(x.path).then((size) => size == null && patch(x.id, { state: "missing" }));
    }
  }, [patch]);

  const stopTorrent = useCallback(async (id: string, deleteFiles: boolean) => {
    const l = liveRef.current[id];
    if (!l) return false;
    player.unpin(l.torrentId);
    stats.forgetTorrent(l.torrentId);
    setLive((m) => {
      const { [id]: _, ...rest } = m;
      return rest;
    });
    await player.close(l.torrentId, deleteFiles, true).catch(() => {});
    return true;
  }, []);

  // ---- the scheduler: start what fits, follow what runs --------------------
  useEffect(() => {
    if (!inTauri) return;
    let alive = true;
    const startOne = async (x: OfflineItem) => {
      starting.current.add(x.id);
      try {
        let rel = x.release;
        if (!rel) {
          rel = await resolveRef.current(x.media, x.episode);
          if (!rel) throw new Error(t("Ninguna fuente tiene este episodio"));
          patch(x.id, { release: rel });
        }
        const sources = sourcesOf(rel);
        if (sources.length === 0) throw new Error(t("Este resultado no tiene enlace descargable"));
        const o = await player.open(sources, rel.fileIdx, x.media.id, x.episode, cfg.current);
        if (o.direct) throw new Error(t("Este resultado es un vídeo en línea: no se puede descargar"));
        // removed or paused while it was opening
        const now = itemsRef.current.find((y) => y.id === x.id);
        if (!now || now.state !== "queued") {
          if (!now) await player.close(o.id, true).catch(() => {});
          else await pause(o.id, true).catch(() => {});
          if (now) setLive((m) => ({ ...m, [x.id]: { torrentId: o.id, fileIdx: o.fileIdx, status: null } }));
          return;
        }
        player.pin(o.id, o.path);
        setLive((m) => ({ ...m, [x.id]: { torrentId: o.id, fileIdx: o.fileIdx, status: null } }));
        patch(x.id, { state: "downloading", path: o.path, size: o.fileLen, error: null });
      } catch (e) {
        patch(x.id, { state: "error", error: e instanceof Error ? e.message : String(e) });
      } finally {
        starting.current.delete(x.id);
      }
    };
    const tick = async () => {
      const list = itemsRef.current;
      // start queued ones, in order, up to the limit
      const running = list.filter((x) => x.state === "downloading").length + starting.current.size;
      const room = Math.max(0, cfg.current.offlineAtOnce - running);
      list.filter((x) => x.state === "queued" && !starting.current.has(x.id)).slice(0, room).forEach(startOne);
      // progress of the running ones
      for (const x of list) {
        const l = liveRef.current[x.id];
        if (!l || x.state !== "downloading") continue;
        const st = await player.status(l.torrentId, l.fileIdx).catch(() => null);
        if (!alive) return;
        if (!st) {
          patch(x.id, { state: "queued" });
          setLive((m) => {
            const { [x.id]: _, ...rest } = m;
            return rest;
          });
          continue;
        }
        stats.recordTransfer(l.torrentId, { mediaId: x.media.id, series: x.media.title, cover: x.media.cover ?? null, episode: x.episode }, st.uploaded, st.downloaded);
        setLive((m) => (m[x.id] ? { ...m, [x.id]: { ...m[x.id], status: st } } : m));
        if (st.error) {
          patch(x.id, { state: "error", error: st.error });
          await stopTorrent(x.id, false);
        } else if (st.fileLen > 0 && st.fileDownloaded >= st.fileLen) {
          patch(x.id, { state: "done", done: st.fileLen, finishedAt: Date.now() });
          // the file stays on disk; the torrent leaves the engine
          await stopTorrent(x.id, false);
        } else {
          patch(x.id, { done: st.fileDownloaded });
        }
      }
    };
    tick();
    const timer = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [patch, stopTorrent]);

  // ---- actions --------------------------------------------------------------
  const has = (mediaId: number, episode: number) =>
    itemsRef.current.some((x) => x.media.id === mediaId && x.episode === episode && x.state !== "missing" && x.state !== "error");

  /** Adds episodes to the queue (skips those already there); returns how many. */
  const add = useCallback((eps: { media: Saved; episode: number; release?: Ranked | null }[]) => {
    const fresh = eps.filter((e) => !has(e.media.id, e.episode));
    if (fresh.length === 0) return 0;
    const now = Date.now();
    setItems((l) => [
      // an old failed attempt of the same episode is replaced
      ...l.filter((x) => !fresh.some((e) => e.media.id === x.media.id && e.episode === x.episode)),
      ...fresh.map((e, i) => ({
        id: newId(),
        media: e.media,
        episode: e.episode,
        release: e.release ? toOfflineRelease(e.release) : null,
        state: "queued" as const,
        addedAt: now + i,
      })),
    ]);
    return fresh.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setPaused = useCallback(async (id: string, paused: boolean) => {
    const x = itemsRef.current.find((y) => y.id === id);
    if (!x) return;
    const l = liveRef.current[id];
    if (paused) {
      if (x.state !== "downloading" && x.state !== "queued") return;
      patch(id, { state: "paused" });
      if (l) await pause(l.torrentId, true).catch(() => {});
    } else {
      if (x.state !== "paused") return;
      if (l) {
        await pause(l.torrentId, false).catch(() => {});
        patch(id, { state: "downloading" });
      } else {
        patch(id, { state: "queued" });
      }
    }
  }, [patch]);

  /** Removes an episode from the list and deletes its file. */
  const remove = useCallback(async (id: string) => {
    const x = itemsRef.current.find((y) => y.id === id);
    setItems((l) => l.filter((y) => y.id !== id));
    if (!x) return;
    const wasRunning = await stopTorrent(id, true);
    if (!wasRunning && x.path && inTauri) {
      await invoke("local_delete", {
        path: x.path,
        settings: { downloadDir: cfg.current.dir || null },
      }).catch(() => {});
    }
  }, [stopTorrent]);

  const retry = useCallback((id: string) => patch(id, { state: "queued", error: null }), [patch]);

  /** Moves an item up (-1) or down (+1) in the queue. */
  const move = useCallback((id: string, by: -1 | 1) => {
    setItems((l) => {
      const i = l.findIndex((x) => x.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= l.length) return l;
      const c = [...l];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  }, []);

  /** The downloaded file of an episode, if it is complete. */
  const ready = useCallback(
    (mediaId: number, episode: number) => items.find((x) => x.media.id === mediaId && x.episode === episode && x.state === "done" && x.path) ?? null,
    [items],
  );

  return { items, live, add, setPaused, remove, retry, move, ready };
}

export type Offline = ReturnType<typeof useOffline>;
