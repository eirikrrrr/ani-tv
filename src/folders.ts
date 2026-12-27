// The user's folders (src-tauri/src/folders.rs): where finished downloads
// and clips are saved, choosing them with the system's dialog, opening them.

import { invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { inTauri } from "./discord";
import { splitEpisode, kindOf } from "./episodes";
import { t, tErr } from "./i18n";
import { engineSettings, type DownloadSettings } from "./player";
import type { Saved } from "./store";

export type Folders = { library: string; clips: string; downloads: string; documents: string };

const fail = (e: unknown) => new Error(tErr(typeof e === "string" ? e : e instanceof Error ? e.message : String(e)));

export async function native<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri) throw new Error(t("Solo en la app de escritorio"));
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw fail(e);
  }
}

/** The folders in use, with the defaults filled in (null while unknown). */
export function useFolders(s: DownloadSettings): Folders | null {
  const [f, setF] = useState<Folders | null>(null);
  useEffect(() => {
    let alive = true;
    native<Folders>("folders", { settings: engineSettings(s) }).then((x) => alive && setF(x), () => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.dir, s.libraryDir, s.clipsDir]);
  return f;
}

/** The system's folder chooser; null = cancelled. */
export async function pickFolder(title: string, from?: string): Promise<string | null> {
  if (!inTauri) throw new Error(t("Solo en la app de escritorio"));
  try {
    const p = await openDialog({ directory: true, multiple: false, title, defaultPath: from || undefined });
    return typeof p === "string" ? p : null;
  } catch (e) {
    throw fail(e);
  }
}

export async function pickZip(title: string, path: string): Promise<string | null> {
  if (!inTauri) throw new Error(t("Solo en la app de escritorio"));
  try {
    return await saveDialog({ title, defaultPath: path, filters: [{ name: "ZIP", extensions: ["zip"] }] });
  } catch (e) {
    throw fail(e);
  }
}

export const openFolder = (which: "library" | "clips", s: DownloadSettings) => native<void>("folder_open", { which, settings: engineSettings(s) });

/** Shows a file selected in the explorer. */
export async function reveal(path: string) {
  try {
    await revealItemInDir(path);
  } catch (e) {
    throw fail(e);
  }
}

const two = (n: number) => String(n).padStart(2, "0");

/** Where a finished download goes inside the user's folder: names people
 *  and media servers (Plex, Jellyfin) both understand. */
export function placeOf(m: Saved, episode: number): { folders: string[]; stem: string } {
  const film = m.year ? `${m.title} (${m.year})` : m.title;
  if (kindOf(m.id) === "movie" || m.format === "MOVIE") return { folders: [film], stem: film };
  const { season, n } = splitEpisode(m.id, episode);
  if (season == null) return { folders: [m.title], stem: `${m.title} - ${two(n)}` };
  return { folders: [m.title, t("Temporada {n}", { n: two(season) })], stem: `${m.title} - S${two(season)}E${two(n)}` };
}
