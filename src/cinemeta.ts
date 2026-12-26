// Cinemeta, Stremio's public catalogue: films and series by IMDb id. No key
// needed; answers are kept for an hour, already reduced to what the app uses
// (a page of series with all its episodes weighs ~600 KB).

import { episodeCode, imdbOf, imdbToId, kindOf } from "./episodes";
import type { Media } from "./anilist";
import { cached } from "./cache";

const BASE = "https://v3-cinemeta.strem.io";
const PAGE = 50;

export type VideoKind = "movie" | "series";

type Raw = {
  id: string;
  name: string;
  poster?: string | null;
  background?: string | null;
  description?: string | null;
  releaseInfo?: string | null;
  year?: string | null;
  released?: string | null;
  imdbRating?: string | null;
  genres?: string[] | null;
  status?: string | null;
  popularities?: { trakt?: number } | null;
  videos?: { season?: number; episode?: number; number?: number; released?: string | null; firstAired?: string | null }[] | null;
};

const aired = (d: string | null | undefined, now: number) => !!d && Date.parse(d) <= now;

function toMedia(r: Raw, kind: VideoKind): Media {
  const now = Date.now();
  // specials (season 0) are left out; a season counts up to its last aired
  // episode
  const seasons = new Map<number, number>();
  let upcoming = false;
  for (const v of r.videos ?? []) {
    const n = v.episode ?? v.number ?? 0;
    if (!v.season || v.season < 1 || n < 1) continue;
    if (aired(v.released ?? v.firstAired, now)) seasons.set(v.season, Math.max(seasons.get(v.season) ?? 0, n));
    else upcoming = true;
  }
  const list = [...seasons].sort((a, b) => a[0] - b[0]);
  const score = Number(r.imdbRating);
  const id = imdbToId(r.id, kind);
  const last = list[list.length - 1];
  return {
    id,
    title: r.name,
    romaji: r.name,
    cover: r.poster ?? "",
    color: null,
    banner: r.background ?? null,
    description: r.description ?? "",
    year: Number((r.releaseInfo ?? r.year ?? "").slice(0, 4)) || null,
    episodes: kind === "movie" ? 1 : r.videos?.length ? list.reduce((n, [, c]) => n + c, 0) : null,
    nextEpisode: upcoming && last ? episodeCode(last[0], last[1] + 1) : null,
    score: score > 0 ? Math.round(score * 10) : null,
    genres: r.genres ?? [],
    format: kind === "movie" ? "MOVIE" : "TV",
    status: kind === "movie" ? null : r.status === "Ended" ? "FINISHED" : r.status ? "RELEASING" : null,
    siteUrl: `https://www.imdb.com/title/${r.id}/`,
    popularity: null,
    ...(kind === "series" && r.videos?.length ? { seasons: list } : {}),
  };
}

async function get<T>(path: string): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try {
    const r = await fetch(`${BASE}/${path}`, { signal: abort.signal });
    if (!r.ok) throw new Error(`Cinemeta: HTTP ${r.status}`);
    return (await r.json()) as T;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Cinemeta:")) throw e;
    throw new Error("Cinemeta no responde");
  } finally {
    clearTimeout(timer);
  }
}

const valid = (r: Raw) => /^tt\d+$/.test(r.id) && !!r.name;

function catalog(kind: VideoKind, id: string, extra: Record<string, string | number | undefined>): Promise<Media[]> {
  const args = Object.entries(extra).filter(([, v]) => v !== undefined && v !== 0).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
  const path = `catalog/${kind}/${id}${args ? `/${args}` : ""}.json`;
  return cached(path, async () => {
    const { metas } = await get<{ metas?: Raw[] }>(path);
    const now = Date.now();
    return (metas ?? [])
      .filter(valid)
      // announced titles only show up when searching
      .filter((r) => extra.search !== undefined || (kind === "movie" ? aired(r.released, now) : (r.videos ?? []).some((v) => aired(v.released ?? v.firstAired, now))))
      .map((r) => toMedia(r, kind));
  });
}

export const popular = (kind: VideoKind, genre?: string, skip = 0) => catalog(kind, "top", { genre, skip });
export const search = (kind: VideoKind, text: string) => catalog(kind, "top", { search: text });
export const fromYear = (kind: VideoKind, year: number, skip = 0) => catalog(kind, "year", { genre: String(year), skip });

/** The best rated among the popular ones (Cinemeta has no list by rating). */
export async function topRated(kind: VideoKind): Promise<Media[]> {
  const pages = await Promise.all([0, 1, 2, 3].map((p) => popular(kind, undefined, p * PAGE)));
  const seen = new Set<number>();
  return pages
    .flat()
    .filter((m) => m.score != null && !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => b.score! - a.score!);
}

export async function byId(id: number): Promise<Media> {
  const kind = kindOf(id) as VideoKind;
  const path = `meta/${kind}/${imdbOf(id)}.json`;
  return cached(path, async () => {
    const { meta } = await get<{ meta?: Raw }>(path);
    if (!meta?.name) throw new Error("Cinemeta no conoce este título");
    return toMedia(meta, kind);
  });
}

export const GENRES = [
  "Action", "Adventure", "Animation", "Biography", "Comedy", "Crime", "Documentary", "Drama", "Family",
  "Fantasy", "History", "Horror", "Mystery", "Romance", "Sci-Fi", "Sport", "Thriller", "War", "Western",
];

// ---- random pick --------------------------------------------------------

export type RandomVideoFilters = {
  genres: string[];
  decade: number | null;
  minScore: number | null;
  length: "short" | "long" | null;
  airing: boolean;
  finished?: boolean;
  exclude: number[];
};

const matches = (m: Media, f: RandomVideoFilters, kind: VideoKind) =>
  f.genres.every((g) => m.genres.includes(g)) &&
  (f.decade == null || (m.year != null && m.year >= f.decade && m.year < f.decade + 10)) &&
  (f.minScore == null || (m.score ?? 0) >= f.minScore) &&
  (kind === "movie" ||
    ((f.length == null || (f.length === "short" ? (m.episodes ?? 0) <= 13 : (m.episodes ?? 0) >= 25)) &&
      (!f.airing || m.status === "RELEASING") &&
      (!f.finished || m.status === "FINISHED"))) &&
  !f.exclude.includes(m.id);

/** Up to `n` random titles: random pages of the popular list (by year when a
 *  decade is chosen), keeping what the filters allow. */
export async function randomVideos(kind: VideoKind, f: RandomVideoFilters, n: number): Promise<Media[]> {
  const pool = new Map<number, Media>();
  const tried = new Set<string>();
  // the list for a genre is shorter than the whole one: an empty page lowers
  // the limit
  let maxPage = f.genres.length ? 12 : 30;
  for (let round = 0; round < 5 && pool.size < n; round++) {
    const picks = Array.from({ length: 3 }, () => {
      if (f.decade != null) {
        const years = Math.min(10, new Date().getFullYear() - f.decade + 1);
        return { year: f.decade + Math.floor(Math.random() * years), page: Math.floor(Math.random() * 4) };
      }
      return { year: null, page: Math.floor(Math.random() * maxPage) };
    }).filter((p) => {
      const key = `${p.year}#${p.page}`;
      return !tried.has(key) && tried.add(key);
    });
    const pages = await Promise.all(
      picks.map((p) => (p.year != null ? fromYear(kind, p.year, p.page * PAGE) : popular(kind, f.genres[0], p.page * PAGE))),
    );
    pages.forEach((ms, i) => {
      if (ms.length === 0 && picks[i].year == null) maxPage = Math.max(1, Math.min(maxPage, picks[i].page));
      for (const m of ms) if (matches(m, f, kind)) pool.set(m.id, m);
    });
  }
  const all = [...pool.values()];
  const out: Media[] = [];
  while (out.length < n && all.length) out.push(all.splice(Math.floor(Math.random() * all.length), 1)[0]);
  return out;
}
