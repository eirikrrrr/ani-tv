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

// AniList allows 30 requests a minute (X-RateLimit-Limit). Requests are
// spaced to stay under that, every request gives up after 15 s, and whoever
// listens (the Aleatorio view) is told when the app has to wait.
const LIMIT_PER_MIN = 25;
const sent: number[] = [];
const waitListeners = new Set<(seconds: number) => void>();
/** Called with the seconds left while requests wait for AniList; 0 when done. */
export function onAniListWait(cb: (seconds: number) => void): () => void {
  waitListeners.add(cb);
  return () => waitListeners.delete(cb);
}
async function waitWithCountdown(ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const left = Math.ceil((end - Date.now()) / 1000);
    waitListeners.forEach((f) => f(left));
    await sleep(Math.min(1000, end - Date.now()));
  }
  waitListeners.forEach((f) => f(0));
}
async function slot() {
  for (;;) {
    const now = Date.now();
    while (sent.length && now - sent[0] > 60_000) sent.shift();
    if (sent.length < LIMIT_PER_MIN) {
      sent.push(now);
      return;
    }
    await waitWithCountdown(60_000 - (now - sent[0]) + 250);
  }
}

async function post<T>(query: string, variables: Record<string, unknown>, retry = true): Promise<T> {
  await slot();
  let r: Response;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try {
    r = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query, variables }),
      signal: abort.signal,
    });
  } catch {
    throw new Error("AniList no responde");
  } finally {
    clearTimeout(timer);
  }
  if (r.status === 429 && retry) {
    const wait = Number(r.headers.get("Retry-After")) || 30;
    await waitWithCountdown(Math.min(wait, 60) * 1000);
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
// page asked for, up to 5000), so a random page could fall past the end of
// a filtered list. Instead of counting first (many requests: AniList allows
// 30 a minute), each roll asks random pages within what is known about the
// filter set and learns from the answers: an empty page lowers the upper
// bound, a short page is the last one. Bounds are kept for a day.
const pages = new Map<string, Promise<Raw[]>>();
const BOUNDS = "atv.randomBounds";
type Bounds = { hi: number; exact: boolean; at: number };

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

function loadBounds(key: string): Bounds {
  try {
    const all = JSON.parse(localStorage.getItem(BOUNDS) ?? "{}") as Record<string, Bounds>;
    const b = all[key];
    if (b && Date.now() - b.at < 86_400_000) return b;
  } catch {
    /* none */
  }
  return { hi: MAX_PAGES, exact: false, at: Date.now() };
}
function saveBounds(key: string, b: Bounds) {
  try {
    const all = JSON.parse(localStorage.getItem(BOUNDS) ?? "{}") as Record<string, Bounds>;
    all[key] = { ...b, at: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > 200) delete all[keys[0]];
    localStorage.setItem(BOUNDS, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

/** Up to `n` different random series matching the filters (none: []). */
export async function randomMedia(f: RandomFilters, n: number): Promise<Media[]> {
  const vars = randomVars(f);
  const key = JSON.stringify(vars);
  const b = loadBounds(key);
  const first = await page(vars, 1);
  if (first.length < PER_PAGE) {
    // everything fits in one page
    saveBounds(key, { hi: 1, exact: true, at: 0 });
    const pool = [...first];
    const out: Media[] = [];
    while (out.length < n && pool.length) out.push(toMedia(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]));
    return out;
  }
  const out: Media[] = [];
  const ids = new Set<number>();
  for (let round = 0; round < 6 && out.length < n; round++) {
    const want = n - out.length;
    const tries = Array.from({ length: want }, () => 1 + Math.floor(Math.random() * b.hi));
    const got = await Promise.all(tries.map((p) => page(vars, p).then((list) => ({ p, list }))));
    for (const { p, list } of got) {
      if (list.length === 0) {
        b.hi = Math.min(b.hi, p - 1);
        continue;
      }
      if (list.length < PER_PAGE) {
        b.hi = p;
        b.exact = true;
      }
      const m = list[Math.floor(Math.random() * list.length)];
      if (out.length < n && !ids.has(m.id)) {
        ids.add(m.id);
        out.push(toMedia(m));
      }
    }
    b.hi = Math.max(1, b.hi);
  }
  saveBounds(key, b);
  return out;
}
