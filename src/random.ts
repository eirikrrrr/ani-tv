// "Aleatorio": a random series from AniList with the user's filters, shown
// like a game draw. There is nothing to spend and no limit: the rarity is
// only a label for how special the pick is.

import { randomMedia, type Media, type RandomFilters } from "./anilist";
import { t } from "./i18n";

export type Rarity = 3 | 4 | 5;

/**
 * ★5 "hidden gem": loved by those who saw it, but few did (or simply
 * outstanding); ★4: very well rated; ★3: the rest.
 */
export function rarityOf(m: Media): Rarity {
  const score = m.score ?? 0;
  const pop = m.popularity ?? Infinity;
  if ((score >= 78 && pop < 40_000) || score >= 87) return 5;
  if (score >= 75) return 4;
  return 3;
}

export const RARITY_LABEL: Record<Rarity, string> = {
  5: t("Joya oculta"),
  4: t("Gran hallazgo"),
  3: t("Descubrimiento"),
};

export const DEFAULT_FILTERS: RandomFilters = {
  genres: [],
  formats: [],
  decade: null,
  minScore: null,
  length: null,
  airing: false,
  exclude: [],
};

/** A pull kept in the history. */
export type Pull = { id: number; title: string; cover: string; rarity: Rarity; at: number };

const HISTORY = "atv.randomHistory";
const MAX_HISTORY = 60;

export function history(): Pull[] {
  try {
    const v = JSON.parse(localStorage.getItem(HISTORY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function remember(ms: Media[]) {
  const now = Date.now();
  const add = ms.map((m, i) => ({ id: m.id, title: m.title, cover: m.cover, rarity: rarityOf(m), at: now + i }));
  try {
    localStorage.setItem(HISTORY, JSON.stringify([...add.reverse(), ...history()].slice(0, MAX_HISTORY)));
  } catch {
    /* storage unavailable */
  }
}

/** `n` different series (fewer when the filters leave fewer). */
export async function roll(f: RandomFilters, n: number): Promise<Media[]> {
  const out: Media[] = [];
  const seen = new Set<number>();
  for (let tries = 0; out.length < n && tries < n * 3; tries++) {
    const m = await randomMedia({ ...f, exclude: [...f.exclude, ...seen] });
    if (!m) break;
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out;
}
