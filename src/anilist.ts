// AniList public GraphQL API: catalogue, covers and banners. No key needed
// (rate limit ~90 requests/min), so results are cached per query.

import { lang, t } from "./i18n";

export type Media = {
  id: number;
  title: string;
  romaji: string;
  cover: string;
  color: string | null;
  banner: string | null;
  description: string;
  year: number | null;
  episodes: number | null;
  /** next episode to air (ongoing series) */
  nextEpisode: number | null;
  score: number | null;
  genres: string[];
  format: string | null;
  status: string | null;
  siteUrl: string;
  /** AniList users with it in a list (missing in old caches) */
  popularity?: number | null;
};

export type ListQuery = {
  sort?: string[];
  season?: string;
  seasonYear?: number;
  genre?: string;
  format?: string;
  search?: string;
  perPage?: number;
  /** include announced series with nothing aired yet (default: only when searching) */
  includeUnreleased?: boolean;
};

const FIELDS = `id siteUrl title { romaji english userPreferred }
  coverImage { extraLarge large color } bannerImage description(asHtml: false)
  seasonYear episodes averageScore genres format status
  nextAiringEpisode { episode } popularity`;

const LIST = `query ($perPage: Int, $sort: [MediaSort], $season: MediaSeason, $seasonYear: Int,
  $genre: String, $format: MediaFormat, $search: String, $statusNot: MediaStatus) {
  Page(page: 1, perPage: $perPage) {
    media(type: ANIME, isAdult: false, sort: $sort, season: $season, seasonYear: $seasonYear,
      genre: $genre, format: $format, search: $search, status_not: $statusNot, format_not: MUSIC) { ${FIELDS} }
  }
}`;

const ONE = `query ($id: Int) { Media(id: $id, type: ANIME) { ${FIELDS} } }`;

type Raw = {
  id: number;
  siteUrl: string;
  title: { romaji: string; english: string | null; userPreferred: string };
  coverImage: { extraLarge: string; large: string; color: string | null };
  bannerImage: string | null;
  description: string | null;
  seasonYear: number | null;
  episodes: number | null;
  averageScore: number | null;
  genres: string[];
  format: string | null;
  status: string | null;
  nextAiringEpisode: { episode: number } | null;
  popularity?: number | null;
};

function cleanDescription(s: string | null): string {
  if (!s) return "";
  const txt = new DOMParser().parseFromString(s.replace(/<br\s*\/?>/gi, "\n"), "text/html")
    .documentElement.textContent ?? "";
  return txt.replace(/\(Source:[^)]*\)/gi, "").replace(/\n{3,}/g, "\n\n").trim();
}

function toMedia(r: Raw): Media {
  return {
    id: r.id,
    title: r.title.english || r.title.userPreferred || r.title.romaji,
    romaji: r.title.romaji,
    cover: r.coverImage.extraLarge || r.coverImage.large,
    color: r.coverImage.color,
    banner: r.bannerImage,
    description: cleanDescription(r.description),
    year: r.seasonYear,
    episodes: r.episodes,
    nextEpisode: r.nextAiringEpisode?.episode ?? null,
    score: r.averageScore,
    genres: r.genres ?? [],
    format: r.format,
    status: r.status,
    siteUrl: r.siteUrl,
    popularity: r.popularity ?? null,
  };
}

// AniList may run in a degraded mode of 30 requests/min, so answers are kept in
// memory and in localStorage for an hour (the catalogue barely changes), and a
// 429 is retried once after the wait the server asks for.
const TTL_MS = 60 * 60 * 1000;
const memory = new Map<string, Promise<unknown>>();

function hashKey(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `atv.al.${(h >>> 0).toString(36)}`;
}

function fromDisk<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;
    const { at, data } = JSON.parse(raw) as { at: number; data: T };
    return Date.now() - at < TTL_MS ? data : undefined;
  } catch {
    return undefined;
  }
}

function toDisk(key: string, data: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* full or unavailable: memory cache still works */
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post<T>(query: string, variables: Record<string, unknown>, retry = true): Promise<T> {
  let r: Response;
  try {
    r = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new Error("AniList no responde");
  }
  if (r.status === 429 && retry) {
    const wait = Number(r.headers.get("Retry-After")) || 30;
    await sleep(Math.min(wait, 60) * 1000);
    return post<T>(query, variables, false);
  }
  const body = await r.json().catch(() => null);
  if (!r.ok || !body || body.errors) {
    const msg = r.status === 429 ? t("demasiadas peticiones, prueba en un minuto") : body?.errors?.[0]?.message ?? `HTTP ${r.status}`;
    throw new Error(`AniList: ${msg}`);
  }
  return body.data as T;
}

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const key = hashKey(query + JSON.stringify(variables));
  const hit = memory.get(key);
  if (hit) return hit as Promise<T>;
  const disk = fromDisk<T>(key);
  if (disk !== undefined) {
    const p = Promise.resolve(disk);
    memory.set(key, p);
    return p;
  }
  const p = post<T>(query, variables).then((data) => {
    toDisk(key, data);
    return data;
  });
  memory.set(key, p);
  p.catch(() => memory.delete(key)); // don't cache failures
  return p;
}

export async function list(q: ListQuery): Promise<Media[]> {
  // unset filters are left out, not sent as null: AniList returns nothing for
  // `format: null` combined with `format_not`
  const vars: Record<string, unknown> = {
    perPage: q.perPage ?? 20,
    sort: q.sort ?? ["TRENDING_DESC"],
    season: q.season,
    seasonYear: q.seasonYear,
    genre: q.genre,
    format: q.format,
    search: q.search || undefined,
    statusNot: (q.includeUnreleased ?? !!q.search) ? undefined : "NOT_YET_RELEASED",
  };
  for (const k of Object.keys(vars)) if (vars[k] === undefined) delete vars[k];
  const data = await gql<{ Page: { media: Raw[] } }>(LIST, vars);
  return data.Page.media.map(toMedia);
}

export async function byId(id: number): Promise<Media> {
  const data = await gql<{ Media: Raw }>(ONE, { id });
  return toMedia(data.Media);
}

export function currentSeason(d = new Date()): { season: string; seasonYear: number } {
  const m = d.getMonth();
  const season = m < 3 ? "WINTER" : m < 6 ? "SPRING" : m < 9 ? "SUMMER" : "FALL";
  return { season, seasonYear: d.getFullYear() };
}

/** Episodes that can be watched: the aired ones for an ongoing series. */
export function availableEpisodes(m: Media): number {
  if (m.nextEpisode) return Math.max(m.nextEpisode - 1, 0);
  return m.episodes ?? 0;
}

const FORMAT: Record<string, string> = {
  TV: "Serie", TV_SHORT: "Serie corta", MOVIE: "Película", OVA: "OVA", ONA: "ONA",
  SPECIAL: "Especial", MUSIC: "Música",
};
export const formatLabel = (f: string | null) => (f ? (FORMAT[f] ? t(FORMAT[f]) : f) : "");

const GENRE_ES: Record<string, string> = {
  Action: "Acción", Adventure: "Aventura", Comedy: "Comedia", Drama: "Drama",
  Fantasy: "Fantasía", Horror: "Terror", Mecha: "Mecha", Music: "Música",
  Mystery: "Misterio", Psychological: "Psicológico", Romance: "Romance",
  "Sci-Fi": "Ciencia ficción", "Slice of Life": "Recuentos de la vida", Sports: "Deportes",
  Supernatural: "Sobrenatural", Thriller: "Suspenso", Ecchi: "Ecchi", "Mahou Shoujo": "Mahou Shoujo",
};
/** AniList genres are English: the Spanish name only in Spanish. */
export const genreLabel = (g: string) => (lang === "es" ? GENRE_ES[g] ?? g : g);
export const GENRES = [
  "Action", "Adventure", "Comedy", "Drama", "Fantasy", "Romance", "Sci-Fi",
  "Slice of Life", "Mystery", "Psychological", "Sports", "Supernatural", "Horror", "Mecha",
];

// ---- random pick (the "Aleatorio" section) ----------------------------------

export type RandomFilters = {
  genres: string[];
  /** TV, MOVIE, OVA… (empty = any) */
  formats: string[];
  /** first year of the decade, e.g. 1990 */
  decade: number | null;
  /** minimum average score (0–100) */
  minScore: number | null;
  /** "short" = up to 13 episodes, "long" = 25 or more */
  length: "short" | "long" | null;
  airing: boolean;
  /** only finished series */
  finished?: boolean;
  /** AniList ids to leave out (already watched / favourites) */
  exclude: number[];
};

const RANDOM = `query ($page: Int, $genres: [String], $formats: [MediaFormat], $from: FuzzyDateInt,
  $to: FuzzyDateInt, $score: Int, $epsMax: Int, $epsMin: Int, $status: MediaStatus, $exclude: [Int]) {
  Page(page: $page, perPage: 50) {
    media(type: ANIME, isAdult: false, sort: POPULARITY_DESC, genre_in: $genres, format_in: $formats,
      startDate_greater: $from, startDate_lesser: $to, averageScore_greater: $score,
      episodes_lesser: $epsMax, episodes_greater: $epsMin, status: $status, id_not_in: $exclude,
      format_not: MUSIC, status_not: NOT_YET_RELEASED) { ${FIELDS} }
  }
}`;
const PER_PAGE = 50;
/** AniList serves at most 100 pages of 50 */
const MAX_PAGES = 100;

// AniList's pageInfo.total / lastPage are not real counts (they echo the
// page asked for, up to 5000), so a random page often fell past the end of a
// filtered list and came back empty. The size of each filter set is found
// with a binary search over pages instead, and kept for a day.
const pages = new Map<string, Promise<Raw[]>>();
const COUNTS = "atv.randomCounts";

function randomVars(f: RandomFilters): Record<string, unknown> {
  const vars: Record<string, unknown> = {
    genres: f.genres.length ? f.genres : undefined,
    formats: f.formats.length ? f.formats : undefined,
    from: f.decade != null ? f.decade * 10000 : undefined,
    to: f.decade != null ? (f.decade + 10) * 10000 : undefined,
    score: f.minScore ?? undefined,
    epsMax: f.length === "short" ? 14 : undefined,
    epsMin: f.length === "long" ? 24 : undefined,
    status: f.airing ? "RELEASING" : f.finished ? "FINISHED" : undefined,
    exclude: f.exclude.length ? f.exclude.slice(0, 500) : undefined,
  };
  for (const k of Object.keys(vars)) if (vars[k] === undefined) delete vars[k];
  return vars;
}

function page(vars: Record<string, unknown>, n: number): Promise<Raw[]> {
  const key = JSON.stringify(vars) + "#" + n;
  let p = pages.get(key);
  if (!p) {
    p = post<{ Page: { media: Raw[] } }>(RANDOM, { ...vars, page: n }).then((d) => d.Page.media);
    pages.set(key, p);
    p.catch(() => pages.delete(key));
  }
  return p;
}

async function countOf(vars: Record<string, unknown>): Promise<number> {
  const key = JSON.stringify(vars);
  let saved: Record<string, { n: number; at: number }> = {};
  try {
    saved = JSON.parse(localStorage.getItem(COUNTS) ?? "{}");
  } catch {
    /* none */
  }
  const hit = saved[key];
  if (hit && Date.now() - hit.at < 86_400_000) return hit.n;
  const first = await page(vars, 1);
  let n = first.length;
  if (first.length === PER_PAGE) {
    // the last page that still has results: each round asks four pages
    // between lo (has results) and hi at once and keeps the gap where the
    // results end, so ~3 rounds instead of 7 one by one
    let lo = 1;
    let hi = MAX_PAGES;
    while (lo < hi) {
      const step = Math.ceil((hi - lo) / 5);
      const probes: number[] = [];
      for (let k = 1; k <= 4 && lo + k * step <= hi; k++) probes.push(lo + k * step);
      const full = await Promise.all(probes.map((p) => page(vars, p).then((l) => l.length > 0)));
      let nextLo = lo;
      let nextHi = hi;
      for (let k = 0; k < probes.length; k++) {
        if (full[k]) nextLo = probes[k];
        else {
          nextHi = probes[k] - 1;
          break;
        }
      }
      lo = nextLo;
      hi = nextHi;
    }
    n = (lo - 1) * PER_PAGE + (await page(vars, lo)).length;
  }
  try {
    saved[key] = { n, at: Date.now() };
    const keys = Object.keys(saved);
    if (keys.length > 200) delete saved[keys[0]];
    localStorage.setItem(COUNTS, JSON.stringify(saved));
  } catch {
    /* storage unavailable */
  }
  return n;
}

/** Up to `n` different random series matching the filters (none: []). */
export async function randomMedia(f: RandomFilters, n: number): Promise<Media[]> {
  const vars = randomVars(f);
  const total = await countOf(vars);
  if (total === 0) return [];
  const picks = new Set<number>();
  while (picks.size < Math.min(n, total)) picks.add(Math.floor(Math.random() * total));
  // the pages the picks fall on, all at once
  const out: Media[] = [];
  const got = await Promise.all([...picks].map((i) => page(vars, Math.floor(i / PER_PAGE) + 1).then((list) => list[i % PER_PAGE] ?? list[list.length - 1])));
  for (const m of got) if (m && !out.some((x) => x.id === m.id)) out.push(toMedia(m));
  return out;
}
