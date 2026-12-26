// The whole catalogue: anime (AniList) plus films and series (Cinemeta),
// behind the same `Media` type. "all" mixes the three.

import * as anilist from "./anilist";
import * as cinemeta from "./cinemeta";
import { currentSeason, type Media } from "./anilist";
import { kindOf } from "./episodes";
import { t } from "./i18n";

export type Section = "all" | "movie" | "series" | "anime";
export const SECTIONS: { id: Section; label: string }[] = [
  { id: "all", label: t("Todo") },
  { id: "movie", label: t("Películas") },
  { id: "series", label: t("Series") },
  { id: "anime", label: "Anime" },
];

export type Category = { id: string; label: string; badge: string };
const popular: Category = { id: "popular", label: t("Populares"), badge: t("Lo más popular") };
const recent: Category = { id: "season", label: t("Novedades"), badge: t("Novedad") };
const top: Category = { id: "top", label: t("Mejor valoradas"), badge: t("Mejor valorada") };
const ANIME: (Category & { q: anilist.ListQuery })[] = [
  { id: "trending", label: t("Tendencias"), badge: t("Tendencia ahora"), q: { sort: ["TRENDING_DESC", "POPULARITY_DESC"] } },
  { id: "season", label: t("Temporada"), badge: t("Esta temporada"), q: { ...currentSeason(), sort: ["POPULARITY_DESC"] } },
  { ...popular, q: { sort: ["POPULARITY_DESC"] } },
  { ...top, q: { sort: ["SCORE_DESC"] } },
  { id: "movies", label: t("Películas"), badge: t("Película destacada"), q: { format: "MOVIE", sort: ["TRENDING_DESC", "POPULARITY_DESC"] } },
];
export const categoriesOf = (s: Section): Category[] => (s === "anime" ? ANIME : [popular, recent, top]);

/** The genres both catalogues know, for "all". */
export const genresOf = (s: Section): string[] =>
  s === "anime" ? anilist.GENRES : s === "all" ? cinemeta.GENRES.filter((g) => anilist.GENRES.includes(g)) : cinemeta.GENRES;

/** One from each list in turn. */
function interleave(lists: Media[][]): Media[] {
  const out: Media[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Cinemeta has anime too: when AniList has the title, its entry stays
 *  (episodes numbered as releases do). A remake of another year is kept. */
function withoutRepeatedAnime(videos: Media[], anime: Media[]): Media[] {
  const years = new Map<string, (number | null)[]>();
  for (const m of anime) for (const k of new Set([norm(m.title), norm(m.romaji)])) years.set(k, [...(years.get(k) ?? []), m.year]);
  return videos.filter((m) => !years.get(norm(m.title))?.some((y) => y == null || m.year == null || Math.abs(y - m.year) <= 1));
}

/** The lists that loaded; fails only when none did. */
async function settle(jobs: Promise<Media[]>[]): Promise<Media[][]> {
  const rs = await Promise.allSettled(jobs);
  if (rs.every((r) => r.status === "rejected")) throw (rs[0] as PromiseRejectedResult).reason;
  return rs.map((r) => (r.status === "fulfilled" ? r.value : []));
}

async function mix(video: (k: cinemeta.VideoKind) => Promise<Media[]>, anime: Promise<Media[]>): Promise<Media[]> {
  const [movies, series, an] = await settle([video("movie"), video("series"), anime]);
  return interleave([withoutRepeatedAnime(movies, an), withoutRepeatedAnime(series, an), an]);
}

export async function browse(section: Section, category: string, n: number): Promise<Media[]> {
  const anime = () => anilist.list({ ...(ANIME.find((c) => c.id === category) ?? ANIME[0]).q, perPage: 30 });
  const video = async (k: cinemeta.VideoKind) => {
    if (category === "top") return cinemeta.topRated(k);
    if (category !== "season") return cinemeta.popular(k);
    // in January the new year's list is still short
    const y = new Date().getFullYear();
    const now = await cinemeta.fromYear(k, y);
    return now.length >= n ? now : [...now, ...(await cinemeta.fromYear(k, y - 1))];
  };
  const ms = section === "anime" ? await anime() : section === "all" ? await mix(video, anime()) : await video(section);
  return ms.slice(0, n);
}

/** Search by name, or the popular titles of a genre. */
export async function explore(section: Section, text: string, genre: string | null, n: number): Promise<Media[]> {
  const anime = () =>
    anilist.list({ search: text || undefined, genre: genre ?? undefined, sort: text ? ["SEARCH_MATCH"] : ["POPULARITY_DESC"], perPage: 36 });
  const video = (k: cinemeta.VideoKind) => (text ? cinemeta.search(k, text) : cinemeta.popular(k, genre ?? undefined));
  const ms = section === "anime" ? await anime() : section === "all" ? await mix(video, anime()) : await video(section);
  return ms.slice(0, n);
}

export const byId = (id: number): Promise<Media> => (kindOf(id) === "anime" ? anilist.byId(id) : cinemeta.byId(id));

/** Random films, series or a mix with anime. */
export async function randomMix(section: Exclude<Section, "anime">, f: anilist.RandomFilters, n: number): Promise<Media[]> {
  if (section !== "all") return cinemeta.randomVideos(section, f, n);
  const [an, ...videos] = await settle([
    // formats are AniList's (OVA…): they do not apply to a mix
    anilist.randomMedia({ ...f, formats: [], exclude: f.exclude.filter((id) => id >= 0) }, n),
    cinemeta.randomVideos("movie", { ...f, airing: false, finished: false, length: null }, f.airing || f.finished || f.length ? 0 : n),
    cinemeta.randomVideos("series", f, n),
  ]);
  // the same share of each kind, in random order
  const [movies, series] = videos.map((v) => withoutRepeatedAnime(v, an));
  return shuffle(interleave(shuffle([movies, series, an])).slice(0, n));
}

function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
