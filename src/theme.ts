// The app's colours. A palette is five colours; everything else (lines,
// secondary panels, muted text, text on the accent…) is worked out from
// them, so any choice stays coherent. Each mode, dark and light, has its
// own. Applied as CSS variables on <html> (see index.css).

import type { Theme } from "./store";

export type Palette = {
  accent: string;
  /** the second glow of the background */
  glow: string;
  bg: string;
  panel: string;
  text: string;
};
export type SavedPalette = { id: string; name: string; mode: Theme; colors: Palette };
export type Colors = { dark: Palette; light: Palette; saved: SavedPalette[] };

/** The app's own look: what index.css has without any variable set. */
export const ORIGINAL: Record<Theme, Palette> = {
  dark: { accent: "#e5162a", glow: "#7c5cff", bg: "#0b0b0e", panel: "#15151a", text: "#f3f3f6" },
  light: { accent: "#e3101f", glow: "#7c5cff", bg: "#e9e9ec", panel: "#ffffff", text: "#141418" },
};
export const DEFAULT_COLORS: Colors = { ...ORIGINAL, saved: [] };

/** Names are translated where they are shown. */
export const PRESETS: Record<Theme, { name: string; colors: Palette }[]> = {
  dark: [
    { name: "Original", colors: ORIGINAL.dark },
    { name: "Negro puro", colors: { accent: "#e5162a", glow: "#e5162a", bg: "#000000", panel: "#0e0e10", text: "#f5f5f7" } },
    { name: "Océano", colors: { accent: "#2f8cff", glow: "#18d2c5", bg: "#08111d", panel: "#101d2e", text: "#e8f1fb" } },
    { name: "Bosque", colors: { accent: "#35b56a", glow: "#c9b23a", bg: "#0a120d", panel: "#142019", text: "#ebf4ed" } },
    { name: "Sakura", colors: { accent: "#ff6f9c", glow: "#b86bff", bg: "#160d13", panel: "#23161f", text: "#fbeff4" } },
    { name: "Violeta", colors: { accent: "#9b6bff", glow: "#ff5fa8", bg: "#0e0b18", panel: "#1a1529", text: "#f1edfc" } },
    { name: "Ámbar", colors: { accent: "#ffb020", glow: "#ff5a36", bg: "#120e08", panel: "#1f1910", text: "#f8f1e4" } },
    { name: "Grafito", colors: { accent: "#d7dae0", glow: "#5c6b80", bg: "#121316", panel: "#1d1f24", text: "#eceef2" } },
  ],
  light: [
    { name: "Original", colors: ORIGINAL.light },
    { name: "Papel", colors: { accent: "#a8431f", glow: "#d9a441", bg: "#ece4d6", panel: "#fbf7ef", text: "#2b2219" } },
    { name: "Océano", colors: { accent: "#0b66d8", glow: "#12a89d", bg: "#dfe9f3", panel: "#ffffff", text: "#0f1d2e" } },
    { name: "Bosque", colors: { accent: "#1d7a45", glow: "#b09a22", bg: "#e1eae2", panel: "#fbfefb", text: "#14231a" } },
    { name: "Sakura", colors: { accent: "#c92f66", glow: "#a35fe0", bg: "#f6e4eb", panel: "#fffafc", text: "#2e1420" } },
    { name: "Violeta", colors: { accent: "#6a3fe0", glow: "#e0559a", bg: "#e8e3f5", panel: "#ffffff", text: "#1e1633" } },
  ],
};

// ---- colour arithmetic ---------------------------------------------------------

export const isHex = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s);
/** "#abc", "ABCDEF", "#a1b2c3" → "#a1b2c3"; null if it is not a colour. */
export function toHex(s: string): string | null {
  const v = s.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(v)) return `#${[...v].map((c) => c + c).join("")}`;
  return /^[0-9a-f]{6}$/.test(v) ? `#${v}` : null;
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast, 1–21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** `t` of `b` over `a`. */
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
};
/** White, unless it could not be read on this colour. */
export const inkOn = (hex: string) => (contrast(hex, "#ffffff") >= 2.9 ? "#ffffff" : "#141418");

/** What makes a palette hard to use, if anything. */
export function problems(p: Palette): ("text" | "accent")[] {
  const out: ("text" | "accent")[] = [];
  if (Math.min(contrast(p.text, p.panel), contrast(p.text, p.bg)) < 4.5) out.push("text");
  if (contrast(p.accent, p.panel) < 2) out.push("accent");
  return out;
}

const same = (a: Palette, b: Palette) => (Object.keys(b) as (keyof Palette)[]).every((k) => a[k].toLowerCase() === b[k].toLowerCase());
export const samePalette = same;

function variables(p: Palette): Record<string, string> {
  return {
    "--atv-bg": p.bg,
    "--atv-panel": p.panel,
    "--atv-panel-2": mix(p.panel, p.text, 0.05),
    "--atv-line": mix(p.panel, p.text, 0.12),
    "--atv-text": p.text,
    "--atv-muted": mix(p.panel, p.text, 0.62),
    "--atv-accent": p.accent,
    "--atv-accent-soft": `color-mix(in srgb, ${p.accent} 14%, transparent)`,
    "--atv-on-accent": inkOn(p.accent),
    "--atv-glow": p.glow,
    "--atv-invert": p.text,
    "--atv-invert-ink": p.bg,
  };
}

/** Paints the app with the palette of this mode. */
export function applyColors(mode: Theme, c: Colors) {
  const p = c[mode];
  const style = document.documentElement.style;
  const own = same(p, ORIGINAL[mode]);
  for (const [k, v] of Object.entries(variables(p))) own ? style.removeProperty(k) : style.setProperty(k, v);
}

/** The player's controls sit over video and stay dark: they only take the
 *  accent. */
export function applyAccent(mode: Theme, c: Colors) {
  const p = c[mode];
  const style = document.documentElement.style;
  style.setProperty("--atv-accent", p.accent);
  style.setProperty("--atv-on-accent", inkOn(p.accent));
}

/** Stored or typed by hand: anything that is not a colour takes the default. */
export function normalizeColors(v: unknown): Colors {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof Colors, unknown>>;
  const palette = (x: unknown, mode: Theme): Palette => {
    const given = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const out = { ...ORIGINAL[mode] };
    for (const k of Object.keys(out) as (keyof Palette)[]) out[k] = (typeof given[k] === "string" && toHex(given[k] as string)) || out[k];
    return out;
  };
  const saved = Array.isArray(o.saved) ? o.saved : [];
  return {
    dark: palette(o.dark, "dark"),
    light: palette(o.light, "light"),
    saved: saved
      .filter((s) => s && typeof s === "object" && typeof s.name === "string" && (s.mode === "dark" || s.mode === "light"))
      .slice(0, 50)
      .map((s, i) => ({ id: typeof s.id === "string" ? s.id : `p${i}`, name: s.name.slice(0, 40), mode: s.mode, colors: palette(s.colors, s.mode) })),
  };
}

/** The theme and colours as stored (before React, and in the controls window). */
export function storedLook(): { mode: Theme; colors: Colors } {
  const get = (k: string) => {
    try {
      return JSON.parse(localStorage.getItem(k) ?? "null");
    } catch {
      return null;
    }
  };
  return { mode: get("atv.theme") === "light" ? "light" : "dark", colors: normalizeColors(get("atv.colors")) };
}

// ---- sharing a palette as text -----------------------------------------------------

/** "dark e5162a-7c5cff-0b0b0e-15151a-f3f3f6" */
export const toCode = (mode: Theme, p: Palette) => `${mode} ${[p.accent, p.glow, p.bg, p.panel, p.text].map((c) => c.slice(1)).join("-")}`;
export function fromCode(s: string): { mode: Theme; colors: Palette } | null {
  const m = s.trim().toLowerCase().match(/^(dark|light)\s+((?:[0-9a-f]{6}-){4}[0-9a-f]{6})$/);
  if (!m) return null;
  const [accent, glow, bg, panel, text] = m[2].split("-").map((c) => `#${c}`);
  return { mode: m[1] as Theme, colors: { accent, glow, bg, panel, text } };
}
