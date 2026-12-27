// Clips: pieces cut from what is playing, saved as files. The native side
// (src-tauri/src/clips.rs) makes them one at a time and reports through
// `clip` events; the list lives in localStorage, shared by the main window
// and the player's controls (like the notes).

import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { inTauri } from "./discord";
import { epShort } from "./episodes";
import { native } from "./folders";
import { t } from "./i18n";
import { DEFAULT_DOWNLOADS, engineSettings, normalizeDownloads, type DownloadSettings } from "./player";
import { newId } from "./sources";

export type ClipFormat = "mp4" | "webm" | "gif" | "webp" | "mp3";
export type Aspect = [number, number];

/** What core::clip understands. */
export type ClipSpec = {
  start: number;
  end: number;
  format: ClipFormat;
  aspect: Aspect | null;
  focus: number;
  height: number | null;
  quality: 1 | 2 | 3;
  maxMb: number | null;
  speed: number;
  audio: number | null;
  subs: number | null;
  subDelay: number;
  fade: boolean;
};

/** The editor's choices, remembered for the next clip. */
export type ClipPrefs = Omit<ClipSpec, "start" | "end" | "audio" | "subs" | "subDelay"> & { sound: boolean; withSubs: boolean };
export const DEFAULT_CLIP: ClipPrefs = {
  format: "mp4", aspect: null, focus: 0.5, height: null, quality: 2, maxMb: null, speed: 1, fade: false, sound: true, withSubs: true,
};

export type Clip = {
  id: string;
  mediaId: number;
  series: string;
  cover: string | null;
  episode: number;
  name: string;
  /** the stretch of the episode; null for joined clips */
  start: number | null;
  end: number | null;
  /** seconds it lasts */
  seconds: number;
  format: ClipFormat;
  state: "making" | "done" | "error";
  error?: string | null;
  path: string | null;
  size: number | null;
  createdAt: number;
};
export type ClipContext = Pick<Clip, "mediaId" | "series" | "cover" | "episode">;

const KEY = "atv.clips";

function load(): Clip[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function save(l: Clip[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event("atv-clips"));
}
const patch = (id: string, p: Partial<Clip>) => save(load().map((c) => (c.id === id ? { ...c, ...p } : c)));

/** The download settings as stored (the controls window has no App). */
export function storedSettings(): DownloadSettings {
  try {
    return normalizeDownloads(JSON.parse(localStorage.getItem("atv.downloads") ?? "null"));
  } catch {
    return DEFAULT_DOWNLOADS;
  }
}

type ClipEvent = { id: string } & ({ state: "progress"; progress: number } | { state: "done"; path: string; size: number } | { state: "error"; error: string });

/** Keeps the list up to date with what the native side reports. Used once,
 *  in the main window: the controls window comes and goes. */
export function useClipKeeper(onEvent: (c: Clip, ok: boolean) => void) {
  useEffect(() => {
    // cut short by closing the app
    if (load().some((c) => c.state === "making")) {
      save(load().map((c) => (c.state === "making" ? { ...c, state: "error", error: t("La app se cerró antes de terminar") } : c)));
    }
    if (!inTauri) return;
    const un = listen<ClipEvent>("clip", ({ payload: e }) => {
      if (e.state === "progress") return;
      patch(e.id, e.state === "done" ? { state: "done", path: e.path, size: e.size, error: null } : { state: "error", error: e.error });
      const c = load().find((x) => x.id === e.id);
      if (c) onEvent(c, e.state === "done");
    });
    return () => {
      un.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function useClips() {
  const [clips, setClips] = useState<Clip[]>(load);
  /** 0–1 of those being made; -1 = unknown */
  const [progress, setProgress] = useState<Record<string, number>>({});
  useEffect(() => {
    const reload = () => setClips(load());
    const onStorage = (e: StorageEvent) => e.key === KEY && reload();
    window.addEventListener("storage", onStorage);
    window.addEventListener("atv-clips", reload);
    const un = inTauri
      ? listen<ClipEvent>("clip", ({ payload: e }) => e.state === "progress" && setProgress((p) => ({ ...p, [e.id]: e.progress })))
      : null;
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("atv-clips", reload);
      un?.then((f) => f());
    };
  }, []);

  /** Starts a clip of what is playing, or of the file `source`. */
  const make = useCallback(async (ctx: ClipContext, spec: ClipSpec, name: string, source?: string) => {
    const id = newId();
    save([{ ...ctx, id, name, start: source ? null : spec.start, end: source ? null : spec.end, seconds: (spec.end - spec.start) / spec.speed, format: spec.format, state: "making", path: null, size: null, createdAt: Date.now() }, ...load()]);
    await started(id, native("clip_make", { id, spec, source: source ?? null, folder: ctx.series, name, settings: engineSettings(storedSettings()) }));
  }, []);

  /** Joins clips, in the order given, into a new MP4. */
  const join = useCallback(async (list: Clip[], name: string, width: number, height: number) => {
    const id = newId();
    const { mediaId, series, cover, episode } = list[0];
    save([{ id, mediaId, series, cover, episode, name, start: null, end: null, seconds: list.reduce((n, c) => n + c.seconds, 0), format: "mp4", state: "making", path: null, size: null, createdAt: Date.now() }, ...load()]);
    await started(id, native("clip_join", { id, paths: list.map((c) => c.path), width, height, folder: series, name, settings: engineSettings(storedSettings()) }));
  }, []);

  /** Deletes the clip and its file (or cancels it while it is being made). */
  const remove = useCallback(async (c: Clip) => {
    if (c.state === "making") await native("clip_cancel", { id: c.id }).catch(() => {});
    else if (c.path) await native("clip_delete", { path: c.path, settings: engineSettings(storedSettings()) });
    save(load().filter((x) => x.id !== c.id));
  }, []);
  /** Takes it off the list; the file stays. */
  const forget = useCallback((id: string) => save(load().filter((x) => x.id !== id)), []);

  const rename = useCallback(async (c: Clip, name: string) => {
    const path = c.path ? await native<string>("clip_rename", { path: c.path, name, settings: engineSettings(storedSettings()) }) : null;
    patch(c.id, { name, path });
  }, []);

  return { clips, progress, make, join, remove, forget, rename };
}
export type ClipsApi = ReturnType<typeof useClips>;

async function started(id: string, call: Promise<unknown>) {
  try {
    await call;
  } catch (e) {
    patch(id, { state: "error", error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/** Sizes on disk (null = gone); also lets the gallery show the files. */
export const clipFiles = (paths: string[]) => native<(number | null)[]>("clip_files", { paths });
export const clipUrl = (path: string) => (inTauri ? convertFileSrc(path) : path);

/** "Frieren · EP 5 · 12.34" */
export const clipName = (c: ClipContext, at: number) => `${c.series} · ${epShort(c.mediaId, c.episode)} · ${preciseTime(at, 0).replace(/:/g, ".")}`;

/** "12:34.5" */
export function preciseTime(t: number, digits = 1): string {
  const k = 10 ** digits;
  const v = Math.max(0, Math.round(t * k));
  const s = Math.floor(v / k);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}${digits ? `.${String(v % k).padStart(digits, "0")}` : ""}`;
}

/** "12:34.5", "1:02:03", "75" → seconds. */
export function parsePrecise(s: string): number | null {
  const m = s.trim().replace(",", ".").match(/^(?:(?:(\d+):)?(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3]) : null;
}

/** A guess of the file's size in bytes. */
export function estimate(s: ClipSpec, video: { w: number; h: number } | null): number {
  const secs = (s.end - s.start) / s.speed;
  if (s.maxMb && s.format !== "gif" && s.format !== "webp") return Math.min(s.maxMb * 1048576, estimate({ ...s, maxMb: null }, video));
  const kbAudio = s.audio == null ? 0 : [128, 160, 256][s.quality - 1] / 8;
  if (s.format === "mp3") return secs * ([128, 192, 320][s.quality - 1] / 8) * 1000;
  const srcH = video?.h ?? 1080;
  const srcW = video?.w ?? 1920;
  const ratio = s.aspect ? s.aspect[0] / s.aspect[1] : srcW / srcH;
  const cropH = s.aspect ? Math.min(srcH, srcW / ratio) : srcH;
  const anim = s.format === "gif" || s.format === "webp";
  const h = Math.min(cropH, s.height ?? (anim ? 360 : cropH));
  const px = h * h * ratio;
  if (anim) return px * [10, 15, 20][s.quality - 1] * secs * (s.format === "gif" ? 0.35 : 0.06);
  return secs * ((px * 24 * [0.045, 0.09, 0.16][s.quality - 1] * (s.format === "webm" ? 0.7 : 1)) / 8 + kbAudio * 1000);
}
