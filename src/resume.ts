// Where each episode was left, and which release the user picked for each
// series (so the next episode can be chosen without asking). Kept only on
// this machine, in localStorage, and synced across the app's windows.

import { useEffect, useState } from "react";
import type { Ranked } from "./sources";

/** One episode's playback position (seconds). */
export type Position = { pos: number; dur: number; updatedAt: number };

const POS_KEY = "atv.resume";
const REL_KEY = "atv.releasePick";
/** episodes remembered; the oldest go first */
const MAX_POSITIONS = 400;
/** below this nothing is worth resuming */
const MIN_RESUME = 15;
/** from this fraction on the episode counts as watched */
export const WATCHED_AT = 0.9;

const key = (mediaId: number, episode: number) => `${mediaId}:${episode}`;

function read<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(k);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
function write(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((f) => f());
}
const listeners = new Set<() => void>();

export const positions = () => read<Record<string, Position>>(POS_KEY, {});

export function positionOf(mediaId: number, episode: number): Position | null {
  return positions()[key(mediaId, episode)] ?? null;
}

/** Where to start this episode, or null for the beginning. */
export function resumeAt(mediaId: number, episode: number): number | null {
  const p = positionOf(mediaId, episode);
  if (!p || p.pos < MIN_RESUME) return null;
  if (p.dur > 0 && p.pos / p.dur >= WATCHED_AT) return null;
  return p.pos;
}

export function savePosition(mediaId: number, episode: number, pos: number, dur: number) {
  if (!(pos >= 0) || !(dur > 0)) return;
  const all = positions();
  all[key(mediaId, episode)] = { pos: Math.round(pos * 10) / 10, dur: Math.round(dur), updatedAt: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > MAX_POSITIONS) {
    keys.sort((a, b) => all[a].updatedAt - all[b].updatedAt);
    for (const k of keys.slice(0, keys.length - MAX_POSITIONS)) delete all[k];
  }
  write(POS_KEY, all);
}

export function clearPosition(mediaId: number, episode: number) {
  const all = positions();
  if (!(key(mediaId, episode) in all)) return;
  delete all[key(mediaId, episode)];
  write(POS_KEY, all);
}

/** Fraction watched (0–1), for progress bars. */
export const fraction = (p: Position | null) => (p && p.dur > 0 ? Math.min(1, p.pos / p.dur) : 0);

/** Re-renders when positions change (this window or another one). */
export function usePositions() {
  const [all, setAll] = useState(positions);
  useEffect(() => {
    const f = () => setAll(positions());
    listeners.add(f);
    const onStorage = (e: StorageEvent) => e.key === POS_KEY && f();
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(f);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return {
    of: (mediaId: number, episode: number) => all[key(mediaId, episode)] ?? null,
  };
}

/** "12:34" / "1:02:03". */
export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

// ---- the release the user chose for each series ---------------------------

/** What identifies "the same release" for the next episode. */
export type ReleasePick = {
  source: string;
  group: string | null;
  resolution: number | null;
  /** addon results (no release group): the start of the stream title */
  stem: string | null;
  updatedAt: number;
};

const stemOf = (r: Ranked) => (r.parsed.group ? null : r.title.split(/[\n\[(]/)[0].trim().toLowerCase().slice(0, 40) || null);

export function rememberRelease(mediaId: number, r: Ranked) {
  const all = read<Record<string, ReleasePick>>(REL_KEY, {});
  all[mediaId] = { source: r.source, group: r.parsed.group, resolution: r.parsed.resolution, stem: stemOf(r), updatedAt: Date.now() };
  const ids = Object.keys(all);
  if (ids.length > 300) {
    ids.sort((a, b) => all[a].updatedAt - all[b].updatedAt);
    for (const k of ids.slice(0, ids.length - 300)) delete all[k];
  }
  write(REL_KEY, all);
}

export const releasePickOf = (mediaId: number): ReleasePick | null => read<Record<string, ReleasePick>>(REL_KEY, {})[mediaId] ?? null;

/**
 * The best result for the next episode: the same group (and source and
 * resolution when possible) the user picked before; otherwise the top one.
 * Results come already ranked by the user's preferences. Packs and results
 * nobody shares are skipped.
 */
export function bestFor(results: Ranked[], pick: ReleasePick | null): Ranked | null {
  const usable = results.filter((r) => !r.parsed.batch && r.seeders !== 0);
  if (usable.length === 0) return null;
  if (pick) {
    const same = (r: Ranked) =>
      (pick.group != null && r.parsed.group != null && r.parsed.group.toLowerCase() === pick.group.toLowerCase()) ||
      (pick.stem != null && stemOf(r) === pick.stem);
    const score = (r: Ranked) => (same(r) ? 4 : 0) + (r.source === pick.source ? 2 : 0) + (r.parsed.resolution === pick.resolution ? 1 : 0);
    let best: Ranked | null = null;
    let bestScore = 0;
    for (const r of usable) {
      const s = score(r);
      if (s > bestScore) {
        best = r;
        bestScore = s;
      }
    }
    // only "the same group" counts as remembered; otherwise trust the ranking
    if (best && bestScore >= 4) return best;
  }
  return usable[0];
}
