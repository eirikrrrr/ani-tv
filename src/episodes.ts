// Title ids and episode numbers, for every kind of title.
//
// Anime comes from AniList: positive ids, episodes 1, 2, 3… (each season is
// its own title). Films and series come from Cinemeta by IMDb id, kept as a
// negative number so favourites, progress, notes… work the same for both:
//   tt0111161 (film)   → -(111161 * 10 + 1)
//   tt0903747 (series) → -(903747 * 10 + 2)
// An episode of those series is `season * 10000 + number` (S2 E5 = 20005):
// it sorts in order and can be named without looking the series up. A film
// is always episode 1.

import { t } from "./i18n";

export type Kind = "anime" | "movie" | "series";
const SEASON = 10_000;

export const imdbToId = (imdb: string, kind: "movie" | "series") => -(Number(imdb.slice(2)) * 10 + (kind === "movie" ? 1 : 2));
export const kindOf = (id: number): Kind => (id >= 0 ? "anime" : -id % 10 === 1 ? "movie" : "series");
/** "tt0903747", or null for anime. */
export const imdbOf = (id: number) => (id < 0 ? `tt${String(Math.floor(-id / 10)).padStart(7, "0")}` : null);

export const episodeCode = (season: number, n: number) => season * SEASON + n;
/** The season (null: the title has none) and the number inside it. */
export function splitEpisode(id: number, ep: number): { season: number | null; n: number } {
  if (kindOf(id) !== "series" || ep < SEASON) return { season: null, n: ep };
  return { season: Math.floor(ep / SEASON), n: ep % SEASON };
}

/** What is needed to list a title's episodes. */
export type Numbered = {
  id: number;
  episodes: number | null;
  format: string | null;
  /** [season, episodes aired]; only for series that are not anime */
  seasons?: [number, number][];
};

/** A film, or a title with a single video: nothing to choose. */
export const isFilm = (m: Numbered) => kindOf(m.id) === "movie" || (kindOf(m.id) === "anime" && (m.format === "MOVIE" || m.episodes === 1));

const seasonEpisodes = (m: Numbered) => (m.seasons ?? []).flatMap(([s, n]) => Array.from({ length: n }, (_, k) => episodeCode(s, k + 1)));

export function firstEpisode(m: Numbered): number {
  return kindOf(m.id) === "series" ? (seasonEpisodes(m)[0] ?? episodeCode(1, 1)) : 1;
}

/** The episode `step` places away, or null when there is none. */
function neighbour(m: Numbered, ep: number, step: 1 | -1): number | null {
  if (kindOf(m.id) === "movie") return null;
  if (kindOf(m.id) === "series") {
    const all = seasonEpisodes(m);
    const i = all.indexOf(ep);
    return i < 0 ? null : (all[i + step] ?? null);
  }
  const x = ep + step;
  return x < 1 || (step === 1 && m.episodes && x > m.episodes) ? null : x;
}
export const nextEpisode = (m: Numbered, ep: number) => neighbour(m, ep, 1);
export const prevEpisode = (m: Numbered, ep: number) => neighbour(m, ep, -1);

/** Every episode that can be watched, in order. */
export function allEpisodes(m: Numbered & { nextEpisode: number | null }): number[] {
  if (kindOf(m.id) === "movie") return [1];
  if (kindOf(m.id) === "series") return seasonEpisodes(m);
  const n = m.nextEpisode ? Math.max(m.nextEpisode - 1, 0) : (m.episodes ?? 0);
  return Array.from({ length: n }, (_, k) => k + 1);
}

/** "Episodio 5", "Temporada 2 · Episodio 5", "Película". */
export function epLabel(id: number, ep: number): string {
  if (kindOf(id) === "movie") return t("Película");
  const { season, n } = splitEpisode(id, ep);
  return season == null ? t("Episodio {n}", { n }) : t("Temporada {s} · Episodio {n}", { s: season, n });
}
/** "EP 5", "T2 · E5", "Película". */
export function epShort(id: number, ep: number): string {
  if (kindOf(id) === "movie") return t("Película");
  const { season, n } = splitEpisode(id, ep);
  return season == null ? `EP ${n}` : t("T{s} · E{n}", { s: season, n });
}
export const watchLabel = (id: number, ep: number) => t("Ver: {episode}", { episode: epLabel(id, ep) });
