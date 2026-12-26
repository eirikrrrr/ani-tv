// The extra facts of a title's page: cast with photos, credits, numbers.
// Everything is public and needs no key:
//   anime  → AniList (characters and their voice actors, studio, scores)
//   series → Cinemeta (credits, episode ratings) + TVmaze (cast, network)
//   films  → Cinemeta (credits) + Wikidata (cast, budget, box office; the
//            photos are Wikimedia Commons')
// Each source may fail on its own: what the others know is still shown.

import { query as anilist } from "./anilist";
import { cached } from "./cache";
import { imdbOf, kindOf } from "./episodes";
import { lang, locale, t, tn } from "./i18n";

export type Person = { name: string; /** the character played */ role: string | null; photo: string | null; url: string | null };
export type Fact = { label: string; value: string };
export type BarRow = { label: string; /** 0–1 */ share: number; value: string };
export type Extras = {
  cast: Person[];
  /** anime: characters (their photo) with the voice actor below */
  voices: boolean;
  facts: Fact[];
  chart: { title: string; rows: BarRow[] } | null;
  /** where the data comes from */
  credits: { name: string; url: string }[];
};

const MAX_CAST = 20;

async function getJson<T>(url: string): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try {
    const r = await fetch(url, { signal: abort.signal, headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const orNull = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
const num = (n: number, digits = 0) => n.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const money = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", notation: "compact", maximumFractionDigits: 1 }).format(n);
const date = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
function minutes(n: number): string {
  return n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ""}` : `${n} min`;
}
const https = (u: string) => u.replace(/^http:/, "https:");
/** Facts with something to say, in order. */
const facts = (rows: [string, string | 0 | null | undefined | false][]): Fact[] => rows.flatMap(([label, value]) => (value ? [{ label, value }] : []));

// ---- films and series -----------------------------------------------------

type CinemetaMeta = {
  cast?: string[] | null;
  director?: string[] | null;
  writer?: string[] | null;
  runtime?: string | null;
  country?: string | null;
  awards?: string | null;
  released?: string | null;
  status?: string | null;
  videos?: { season?: number; released?: string | null; rating?: string | number | null }[] | null;
};

/** "Won 4 Oscars. 42 wins & 52 nominations total" in the app's language. */
function awards(s: string | null | undefined): string | null {
  if (!s || s === "N/A") return null;
  if (lang === "en") return s.replace(/ total$/, "");
  const lead = /^(Won|Nominated for) (\d+) ([^.]+)\./.exec(s);
  const wins = Number(/(\d+) wins?\b/.exec(s)?.[1] ?? 0);
  const noms = Number(/(\d+) nominations?\b/.exec(s)?.[1] ?? 0);
  const out = [
    lead && `${lead[1] === "Won" ? "Ganó" : "Nominada a"} ${lead[2]} ${lead[3]}`,
    wins && tn(wins, "{n} premio", "{n} premios"),
    noms && tn(noms, "{n} nominación", "{n} nominaciones"),
  ].filter(Boolean);
  return out.length ? out.join(" · ") : s;
}

/** Average episode rating of each season (only seasons mostly rated). */
function seasonRatings(m: CinemetaMeta | null): Extras["chart"] {
  const by = new Map<number, number[]>();
  for (const v of m?.videos ?? []) if (v.season && v.season > 0) by.set(v.season, [...(by.get(v.season) ?? []), Number(v.rating) || 0]);
  const rows = [...by]
    .sort((a, b) => a[0] - b[0])
    .flatMap(([s, all]) => {
      const rated = all.filter((r) => r > 0);
      if (rated.length < all.length / 2) return [];
      const avg = rated.reduce((a, b) => a + b, 0) / rated.length;
      return [{ label: t("Temporada {n}", { n: s }), share: avg / 10, value: num(avg, 1) }];
    });
  return rows.length > 1 ? { title: t("Nota media de los episodios"), rows } : null;
}

type MazeShow = {
  id: number;
  url: string;
  averageRuntime: number | null;
  network: { name: string } | null;
  webChannel: { name: string } | null;
};
type MazeCast = { person: { name: string; url: string; image: { medium: string } | null }; character: { name: string } }[];

async function series(imdb: string): Promise<Extras> {
  const [meta, maze] = await Promise.all([
    orNull(getJson<{ meta?: CinemetaMeta }>(`https://v3-cinemeta.strem.io/meta/series/${imdb}.json`)),
    orNull(
      getJson<MazeShow>(`https://api.tvmaze.com/lookup/shows?imdb=${imdb}`).then(async (show) => ({
        show,
        cast: (await orNull(getJson<MazeCast>(`https://api.tvmaze.com/shows/${show.id}/cast`))) ?? [],
      })),
    ),
  ]);
  if (!meta && !maze) throw new Error("no data");
  const m = meta?.meta ?? null;
  const show = maze?.show;
  const people = (maze?.cast ?? []).map((c) => ({ name: c.person.name, role: c.character.name, photo: c.person.image?.medium ?? null, url: c.person.url }));
  // the last regular episode (TVmaze's date may be a later special's)
  const end = m?.status === "Ended" ? (m.videos ?? []).filter((v) => v.season && v.released).map((v) => v.released!).sort().pop() : null;
  const runtime = parseInt(m?.runtime ?? "", 10) || show?.averageRuntime;
  return {
    cast: mergePeople(people, m?.cast),
    voices: false,
    facts: facts([
      [t("Estreno"), m?.released && date(m.released)],
      [t("Final"), end && date(end)],
      [t("Duración por episodio"), runtime && minutes(runtime)],
      [t("Cadena"), show?.network?.name ?? show?.webChannel?.name],
      [t("Creación y guion"), m?.writer?.join(", ")],
      [t("País"), m?.country],
      [t("Premios"), awards(m?.awards)],
    ]),
    chart: seasonRatings(m),
    credits: [{ name: "Cinemeta", url: "https://www.strem.io" }, ...(show ? [{ name: "TVmaze", url: show.url }] : [])],
  };
}

type Sparql = { results: { bindings: Record<string, { value: string } | undefined>[] } };
const sparql = (q: string) => getJson<Sparql>(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`).then((r) => r.results.bindings);

async function film(imdb: string): Promise<Extras> {
  // the whole path in each branch: joined outside, the query takes >20 s
  const amount = (prop: string, kind: string) =>
    `?f wdt:P345 "${imdb}"; p:${prop} ?s. ?s psv:${prop} ?v. ?v wikibase:quantityAmount ?n; wikibase:quantityUnit wd:Q4917. BIND("${kind}" AS ?kind)`;
  const [meta, cast, amounts] = await Promise.all([
    orNull(getJson<{ meta?: CinemetaMeta }>(`https://v3-cinemeta.strem.io/meta/movie/${imdb}.json`)),
    orNull(
      sparql(`SELECT ?p ?pLabel ?img ?charLabel ?ord WHERE {
        ?f wdt:P345 "${imdb}"; p:P161 ?s. ?s ps:P161 ?p.
        OPTIONAL { ?s pq:P453 ?char } OPTIONAL { ?s pq:P1545 ?ord } OPTIONAL { ?p wdt:P18 ?img }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang},en,mul,es,fr,de,it,pt,ja". }
      } LIMIT 200`),
    ),
    // amounts in US dollars only (Q4917): others cannot be compared
    orNull(
      sparql(`SELECT ?kind ?n WHERE {
        { ${amount("P2130", "budget")} } UNION { ${amount("P2142", "box")} }
      }`),
    ),
  ]);
  if (!meta && !cast) throw new Error("no data");
  const m = meta?.meta ?? null;
  // one row per photo and character: keep the first of each person
  const people = new Map<string, Person & { ord: number }>();
  for (const b of cast ?? []) {
    const id = b.p?.value;
    const name = b.pLabel?.value;
    if (!id || !name || /^Q\d+$/.test(name) || people.has(id)) continue;
    const role = b.charLabel?.value ?? null;
    people.set(id, {
      name,
      role: role && !/^Q\d+$/.test(role) ? role : null,
      photo: b.img ? `${https(b.img.value)}?width=250` : null,
      url: https(id),
      ord: Number(b.ord?.value) || Infinity,
    });
  }
  // Wikidata rarely says the order: the leads Cinemeta names go first
  const leads = (m?.cast ?? []).map(norm);
  const lead = (p: Person) => (leads.includes(norm(p.name)) ? leads.indexOf(norm(p.name)) : leads.length);
  const sorted = [...people.values()].sort((a, b) => lead(a) - lead(b) || (a.ord === b.ord ? Number(!a.photo) - Number(!b.photo) : a.ord - b.ord));
  // box office comes split by country too: the worldwide figure is the largest
  const top = (kind: string) => Math.max(0, ...(amounts ?? []).filter((b) => b.kind?.value === kind).map((b) => Number(b.n?.value) || 0));
  const [budget, box] = [top("budget"), top("box")];
  const runtime = parseInt(m?.runtime ?? "", 10);
  return {
    cast: mergePeople(sorted.map(({ ord: _, ...p }) => p), m?.cast),
    voices: false,
    facts: facts([
      [t("Estreno"), m?.released && date(m.released)],
      [t("Duración"), runtime > 0 && minutes(runtime)],
      [t("Dirección"), m?.director?.join(", ")],
      [t("Guion"), m?.writer?.join(", ")],
      [t("País"), m?.country],
      [t("Presupuesto"), budget > 0 && money(budget)],
      [t("Recaudación"), box > 0 && money(box)],
      [t("Premios"), awards(m?.awards)],
    ]),
    chart: null,
    credits: [
      { name: "Cinemeta", url: "https://www.strem.io" },
      ...(people.size || amounts?.length ? [{ name: "Wikidata / Wikimedia Commons", url: "https://www.wikidata.org" }] : []),
    ],
  };
}

const norm = (s: string) => s.normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
/** The detailed cast, plus the names only Cinemeta knows. */
function mergePeople(people: Person[], names: string[] | null | undefined): Person[] {
  const have = new Set(people.map((p) => norm(p.name)));
  const extra = (names ?? []).filter((n) => !have.has(norm(n))).map((name) => ({ name, role: null, photo: null, url: null }));
  return [...people, ...extra].slice(0, MAX_CAST);
}

// ---- anime ------------------------------------------------------------------

const ANIME = `query ($id: Int) { Media(id: $id, type: ANIME) {
  duration source popularity favourites siteUrl
  startDate { year month day } endDate { year month day }
  studios(isMain: true) { nodes { name } }
  rankings { rank type allTime year season }
  stats { scoreDistribution { score amount } }
  staff(perPage: 15, sort: RELEVANCE) { edges { role node { name { full } } } }
  characters(perPage: ${MAX_CAST}, sort: [ROLE, RELEVANCE]) { edges {
    node { name { full } image { medium } siteUrl }
    voiceActors(language: JAPANESE, sort: RELEVANCE) { name { full } }
  } }
} }`;
type FuzzyDate = { year: number | null; month: number | null; day: number | null };
type AnimeRaw = {
  duration: number | null;
  source: string | null;
  popularity: number | null;
  favourites: number | null;
  siteUrl: string;
  startDate: FuzzyDate;
  endDate: FuzzyDate;
  studios: { nodes: { name: string }[] };
  rankings: { rank: number; type: string; allTime: boolean | null; year: number | null; season: string | null }[];
  stats: { scoreDistribution: { score: number; amount: number }[] | null } | null;
  staff: { edges: { role: string; node: { name: { full: string } } }[] };
  characters: { edges: { node: { name: { full: string }; image: { medium: string | null }; siteUrl: string }; voiceActors: { name: { full: string } }[] }[] };
};

const SOURCE: Record<string, string> = {
  ORIGINAL: t("Original"), MANGA: "Manga", LIGHT_NOVEL: t("Novela ligera"), VISUAL_NOVEL: t("Novela visual"),
  VIDEO_GAME: t("Videojuego"), NOVEL: t("Novela"), WEB_NOVEL: t("Novela web"), WEB_MANGA: "Web manga", ONE_SHOT: "One-shot",
};

function fuzzy(d: FuzzyDate): string | null {
  if (!d.year) return null;
  if (d.month && d.day) return date(new Date(Date.UTC(d.year, d.month - 1, d.day)).toISOString());
  return String(d.year);
}

async function anime(id: number): Promise<Extras> {
  const { Media: m } = await anilist<{ Media: AnimeRaw }>(ANIME, { id });
  const rank = (type: string) => {
    const rs = m.rankings.filter((r) => r.type === type && !r.season);
    const all = rs.find((r) => r.allTime);
    if (all) return t("N.º {n} de siempre", { n: all.rank });
    const year = rs.find((r) => r.year);
    return year ? t("N.º {n} de {year}", { n: year.rank, year: year.year! }) : null;
  };
  const dist = m.stats?.scoreDistribution ?? [];
  const votes = dist.reduce((a, b) => a + b.amount, 0);
  const max = Math.max(...dist.map((d) => d.amount), 1);
  const start = fuzzy(m.startDate);
  const end = fuzzy(m.endDate);
  return {
    cast: m.characters.edges.map((e) => ({
      name: e.node.name.full,
      role: e.voiceActors[0]?.name.full ?? null,
      photo: e.node.image.medium,
      url: e.node.siteUrl,
    })),
    voices: true,
    facts: facts([
      [t("Estreno"), start],
      [t("Final"), end !== start && end],
      [t("Duración por episodio"), m.duration && minutes(m.duration)],
      [t("Estudio"), m.studios.nodes.map((s) => s.name).join(", ")],
      [t("Dirección"), m.staff.edges.filter((e) => e.role === "Director").map((e) => e.node.name.full).join(", ")],
      [t("Basado en"), m.source && (SOURCE[m.source] ?? t("Otro"))],
      [t("Puesto por nota"), rank("RATED")],
      [t("Puesto por popularidad"), rank("POPULAR")],
      [t("Lo tienen en su lista"), m.popularity && num(m.popularity)],
      [t("Favorito de"), m.favourites && num(m.favourites)],
    ]),
    chart: votes >= 20
      ? {
          title: t("Reparto de notas · {n} votos", { n: num(votes) }),
          rows: [...dist].sort((a, b) => b.score - a.score).map((d) => ({ label: String(d.score / 10), share: d.amount / max, value: `${num((d.amount / votes) * 100, 1)} %` })),
        }
      : null,
    credits: [{ name: "AniList", url: m.siteUrl }],
  };
}

export function extrasOf(id: number): Promise<Extras> {
  const kind = kindOf(id);
  return cached(`extras/${lang}/${id}`, () => (kind === "anime" ? anime(id) : kind === "movie" ? film(imdbOf(id)!) : series(imdbOf(id)!)));
}
