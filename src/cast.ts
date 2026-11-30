// Cast to a smart TV over DLNA (core/src/dlna.rs). The TV fetches the video
// from the app's LAN server, which only runs while something is being cast.

import { invoke } from "@tauri-apps/api/core";
import { inTauri } from "./discord";
import { t, tErr } from "./i18n";
import type { DownloadSettings } from "./player";

export type Renderer = {
  id: string;
  name: string;
  manufacturer: string | null;
  model: string | null;
  ip: string;
  avTransport: string;
  rendering: string | null;
};

export type CastStatus = {
  /** PLAYING, PAUSED_PLAYBACK, STOPPED, TRANSITIONING, NO_MEDIA_PRESENT */
  state: string;
  position: number | null;
  duration: number | null;
  volume: number | null;
};

const msg = (e: unknown) => tErr(typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri) throw new Error(t("Enviar a la TV solo funciona en la app de escritorio"));
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw new Error(msg(e));
  }
}

/** TVs on the local network (takes ~3 s). */
export const discover = () => call<Renderer[]>("cast_discover");

/**
 * Starts `source` on the TV: the player's local URL (a torrent being
 * streamed) or a downloaded file's path.
 */
export const play = (
  renderer: Renderer,
  source: string,
  title: string,
  fileName: string,
  size: number | null,
  start: number | null,
  settings: DownloadSettings,
) =>
  call<void>("cast_play", {
    renderer, source, title, fileName, size, start,
    settings: { downloadDir: settings.dir || null },
  });

export type CastCmd = { kind: "pause" } | { kind: "resume" } | { kind: "seek"; to: number } | { kind: "volume"; value: number };
export const command = (renderer: Renderer, c: CastCmd) => call<void>("cast_cmd", { renderer, cmd: c });
export const status = (renderer: Renderer) => call<CastStatus>("cast_status", { renderer });
/** Stops the TV and closes the LAN server. */
export const stop = (renderer: Renderer | null) => call<void>("cast_stop", { renderer }).catch(() => {});

export const isPlaying = (s: CastStatus | null) => s?.state === "PLAYING" || s?.state === "TRANSITIONING";
