// settings.json: the user's settings as a file they can open, back up or
// edit (src-tauri/src/config.rs). The app works from localStorage and keeps
// the file up to date; when the file was changed by hand, its values are
// taken on the next start. Notes, history, favourites… are not settings and
// are not in it.

import { useSyncExternalStore } from "react";
import { DEFAULT_CLIP } from "./clips";
import { inTauri } from "./discord";
import { native } from "./folders";
import { t } from "./i18n";
import { DEFAULT_DOWNLOADS, normalizeDownloads } from "./player";
import { DEFAULT_CATALOGS, DEFAULT_PREFS } from "./sources";
import { DEFAULT_LOOK, DEFAULT_PLAYBACK } from "./store";
import { DEFAULT_COLORS, normalizeColors } from "./theme";

/** Each setting, with its default: the shape a value from the file must have. */
const SETTINGS: Record<string, unknown> = {
  theme: "dark",
  colors: DEFAULT_COLORS,
  look: DEFAULT_LOOK,
  playback: DEFAULT_PLAYBACK,
  prefs: DEFAULT_PREFS,
  downloads: DEFAULT_DOWNLOADS,
  clipPrefs: DEFAULT_CLIP,
  discord: { enabled: true, clientId: "" },
  sources: [],
  catalogs: DEFAULT_CATALOGS,
};
/** Stored as plain text, not JSON (i18n.ts). */
const LANG = "atv.uiLang";
/** the file as the app last wrote or read it: if it differs, someone edited it */
const SEEN = "atv.configSeen";

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The default with the file's values where they have the right type. */
function fit(base: unknown, v: unknown): unknown {
  if (Array.isArray(base)) return Array.isArray(v) ? v : base;
  if (isObject(base)) {
    if (!isObject(v)) return base;
    return Object.fromEntries(Object.entries(base).map(([k, b]) => [k, k in v ? fit(b, v[k]) : b]));
  }
  // a default of null says nothing about the type
  if (base === null) return v === undefined ? base : v;
  // null is "no limit" in many numbers
  return typeof v === typeof base || (typeof base === "number" && v === null) ? v : base;
}
const strings = (o: unknown, ...keys: string[]) => isObject(o) && keys.every((k) => typeof o[k] === "string");

function clean(key: string, v: unknown): unknown {
  switch (key) {
    case "theme":
      return v === "light" ? "light" : "dark";
    case "colors":
      return normalizeColors(v);
    case "downloads": {
      const d = normalizeDownloads(fit(DEFAULT_DOWNLOADS, v) as never);
      return { ...d, offlineAtOnce: Math.min(10, Math.max(1, Math.round(d.offlineAtOnce ?? 2))) };
    }
    case "sources":
      return Array.isArray(v) ? v.filter((s) => strings(s, "id", "name", "url", "kind")) : [];
    case "catalogs":
      return Array.isArray(v) ? v.filter((s) => strings(s, "id", "name", "url")) : DEFAULT_CATALOGS;
    case "prefs": {
      const p = fit(DEFAULT_PREFS, v) as typeof DEFAULT_PREFS;
      return { ...p, languages: p.languages.filter((l) => strings(l, "lang", "track")) };
    }
    default:
      return fit(SETTINGS[key], v);
  }
}

const read = (k: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(`atv.${k}`) ?? "null");
  } catch {
    return null;
  }
};

/** The settings in use, as the text of the file. */
function collect(): string {
  const settings: Record<string, unknown> = { language: localStorage.getItem(LANG) ?? "auto" };
  for (const [k, base] of Object.entries(SETTINGS)) settings[k] = read(k) ?? base;
  return `${JSON.stringify({ version: 1, ...settings }, null, 2)}\n`;
}

/** Takes the settings of a file; throws if it cannot be understood. */
function take(text: string) {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new Error(t("settings.json tiene un error: {error}", { error: e instanceof Error ? e.message : String(e) }));
  }
  if (!isObject(v)) throw new Error(t("settings.json tiene un error: {error}", { error: "{ … }" }));
  if (v.language === "es" || v.language === "en") localStorage.setItem(LANG, v.language);
  else if (v.language === "auto") localStorage.removeItem(LANG);
  // what the file does not mention stays as it is
  for (const k of Object.keys(SETTINGS)) if (k in v) localStorage.setItem(`atv.${k}`, JSON.stringify(clean(k, v[k])));
}

// ---- state for Settings ----------------------------------------------------------

export type ConfigStatus = { state: "ok" | "edited" | "error"; error?: string };
let status: ConfigStatus = { state: "ok" };
const listeners = new Set<() => void>();
const say = (s: ConfigStatus) => {
  status = s;
  listeners.forEach((f) => f());
};
export const useConfigStatus = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => status,
  );

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const seen = () => localStorage.getItem(SEEN);
const write = async (text: string) => {
  await native("config_write", { text });
  localStorage.setItem(SEEN, text);
};

/** Before the first render of the main window: the file wins if it was
 *  edited, or if the app's own storage is empty. */
export async function loadConfig() {
  if (!inTauri) return;
  try {
    const text = await native<string | null>("config_read");
    if (text == null || text === seen()) return;
    take(text);
    localStorage.setItem(SEEN, text);
  } catch (e) {
    // the app goes on with what it had, and leaves the file alone
    say({ state: "error", error: message(e) });
  }
}

let timer: number | undefined;
let busy: Promise<void> = Promise.resolve();
const sync = () => {
  busy = busy.then(async () => {
    if (status.state === "error") return;
    try {
      const text = await native<string | null>("config_read");
      // edited while the app is open: do not write over it
      if (text != null && text !== seen()) return say({ state: "edited" });
      if (status.state !== "ok") say({ state: "ok" });
      const now = collect();
      if (now !== text) await write(now);
    } catch (e) {
      console.warn("settings.json:", message(e));
    }
  });
};

/** Keeps the file up to date from now on (main window). */
export function watchConfig() {
  if (!inTauri) return;
  const soon = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(sync, 600);
  };
  window.addEventListener("atv-stored", soon);
  // the player's controls window
  window.addEventListener("storage", soon);
  // back from the editor
  window.addEventListener("focus", soon);
  soon();
}

export const configPath = () => native<string>("config_path");
export const openConfig = () => native<void>("config_open");
/** Uses the edited file now. */
export async function applyConfig() {
  const text = await native<string | null>("config_read");
  if (text != null) {
    take(text);
    localStorage.setItem(SEEN, text);
  }
  location.reload();
}
/** Writes the app's settings over the file. */
export async function resetConfigFile() {
  await write(collect());
  say({ state: "ok" });
}
