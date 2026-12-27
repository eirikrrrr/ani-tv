// Playback session: open the torrent (or the direct video), buffer, start
// mpv and clean up when the player is closed.
//
// While it prepares, a full-window "cinema" screen shows progress. On
// Windows mpv then plays inside this window and the controls live in the
// player-ui window (PlayerOverlay.tsx); here we only forward torrent stats
// and keys to it and react to its actions. Elsewhere mpv has its own window
// and a small card here offers to reopen it.

import { emitTo, listen } from "@tauri-apps/api/event";
import { epLabel } from "../episodes";
import { AlertTriangle, ArrowLeft, Cast as CastIcon, Check, Download, Loader2, MonitorPlay, Play, RefreshCw, SkipForward, Square, Upload, Users } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { inTauri } from "../discord";
import * as player from "../player";
import * as stats from "../stats";
import * as resume from "../resume";
import * as castApi from "../cast";
import type { Renderer } from "../cast";
import { CastPicker, CastScreen } from "./Cast";
import type { DownloadSettings, EngineStatus, Opened, PlayerAction } from "../player";
import { formatSize, type Prefs, type Ranked } from "../sources";
import type { PickTarget } from "./Picker";
import { t, tErr } from "../i18n";

type Phase = "opening" | "buffering" | "starting" | "playing" | "closed" | "error";

/** bytes to have before starting: 3% of the file, between 4 and 12 MB */
const bufferGoal = (len: number) => Math.min(len, Math.max(4 * 1048576, Math.min(12 * 1048576, len * 0.03)));

export function PlayerSession(props: {
  target: PickTarget;
  release: Ranked;
  downloads: DownloadSettings;
  prefs: Prefs;
  /** playback actually started (mark watching, Discord) */
  onPlaying: () => void;
  /** passed ~90% of the episode (once per session) */
  onWatched: () => void;
  onNext: (() => void) | null;
  /** what `onNext` plays, when it is this series' next episode */
  nextEpisode: number | null;
  /** back to the release list for this episode */
  onRepick: () => void;
  /** the torrent is open (it may be one that was being shared) */
  onOpened: (o: Opened) => void;
  /** the player is done with the torrent: share it or close it */
  onRelease: (o: Opened) => void;
  onEnd: () => void;
}) {
  const { media, episode } = props.target;
  const [phase, setPhase] = useState<Phase>("opening");
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [st, setSt] = useState<EngineStatus | null>(null);
  const [embedded, setEmbedded] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const launched = useRef(false);
  const ended = useRef(false);
  // sending to a TV: choosing one, or playing on it
  const [casting, setCasting] = useState<null | "pick" | Renderer>(null);
  const castRef = useRef(casting);
  castRef.current = casting;
  /** last playback position (s), here or on the TV */
  const posRef = useRef<number | null>(null);
  const title = `${media.title} · ${epLabel(media.id, episode)}`;
  const audio = props.prefs.languages.filter((l) => l.track === "audio").map((l) => l.lang);
  const subs = props.prefs.languages.filter((l) => l.track === "subs").map((l) => l.lang);

  const statCtx = { mediaId: media.id, series: media.title, cover: media.cover ?? null, episode };

  const fail = (e: unknown) => {
    setError(tErr(e instanceof Error ? e.message : String(e)));
    setPhase("error");
  };

  const launch = async (url: string, from?: number | null) => {
    setPhase("starting");
    try {
      // the first launch honours the note's moment or the "continue from"
      // choice (0 = from the beginning); reopening goes back where it was
      const want = launched.current ? null : props.target.start;
      const at = from !== undefined ? from : (want ?? resume.resumeAt(media.id, episode));
      const start = at && at > 0 ? at : null;
      const r = await player.launch(url, title, audio, subs, {
        mediaId: media.id,
        series: media.title,
        episode,
        release: props.release.title,
        cover: media.cover ?? null,
        banner: media.banner ?? null,
        hasNext: !!props.onNext,
        nextEpisode: props.nextEpisode,
      }, start);
      setEmbedded(r.embedded);
      if (!launched.current) props.onPlaying();
      launched.current = true;
      setPhase("playing");
    } catch (e) {
      fail(e);
    }
  };

  // open the torrent (or play a direct URL)
  useEffect(() => {
    let cancelled = false;
    const r = props.release;
    if (r.url && !r.magnet && !r.torrentUrl) {
      launch(r.url);
      return;
    }
    // a .torrent file carries the metadata and trackers: much faster than a
    // magnet built from a feed's info hash, so it goes first
    const sources = [r.torrentUrl, r.magnet].filter((s): s is string => !!s);
    if (sources.length === 0) {
      fail(t("Este resultado no tiene enlace descargable"));
      return;
    }
    player
      .open(sources, r.fileIdx, media.id, episode, props.downloads)
      .then((o) => {
        if (cancelled) return;
        if (o.direct) {
          launch(o.url);
          return;
        }
        props.onOpened(o);
        setOpened(o);
        setPhase("buffering");
      })
      .catch((e: Error) => !cancelled && fail(e));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // seconds spent preparing (hint when it is slow)
  useEffect(() => {
    if (phase !== "opening" && phase !== "buffering") return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // live stats; start once enough is buffered
  useEffect(() => {
    if (!opened || opened.direct) return;
    let alive = true;
    const tick = async () => {
      try {
        const s = await player.status(opened.id, opened.fileIdx);
        if (!alive) return;
        setSt(s);
        stats.recordTransfer(opened.id, statCtx, s.uploaded, s.downloaded);
        if (s.error) fail(s.error);
        else if (!launched.current && phase === "buffering" && player.readyToPlay(s)) launch(opened.url);
        if (launched.current && inTauri) {
          emitTo(player.OVERLAY, "player-stats", {
            downBps: s.downBps,
            upBps: s.upBps,
            peers: s.peers,
            progress: s.fileLen ? s.fileDownloaded / s.fileLen : 0,
            finished: s.fileLen > 0 && s.fileDownloaded >= s.fileLen,
          }).catch(() => {});
        }
      } catch {
        /* torrent gone */
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, phase]);

  const finish = async () => {
    if (ended.current) return;
    ended.current = true;
    const tv = castRef.current;
    if (tv && tv !== "pick") await castApi.stop(tv);
    await player.stop().catch(() => {});
    if (opened && !opened.direct) props.onRelease(opened);
    props.onEnd();
  };
  const next = async () => {
    await finish();
    props.onNext?.();
  };
  const repick = async () => {
    await finish();
    props.onRepick();
  };

  // time watched: playback position moving forward in small steps (a seek
  // is a jump, a pause is no change). The position is also saved every few
  // seconds and when the player goes away, to continue from there later.
  const watched = useRef(false);
  const onWatched = useRef(props.onWatched);
  onWatched.current = props.onWatched;
  useEffect(() => {
    if (phase !== "playing") return;
    let lastPos: number | null = null;
    let dur = 0;
    let savedAt = 0;
    const save = () => {
      if (lastPos != null && dur > 0) resume.savePosition(media.id, episode, lastPos, dur);
    };
    const un = player.onMpv((e) => {
      if (e.event !== "property-change") return;
      if (e.name === "duration" && typeof e.data === "number") dur = e.data;
      if (e.name === "eof-reached" && e.data === true && dur > 0) {
        lastPos = dur;
        save();
      }
      if (e.name !== "time-pos" || typeof e.data !== "number") return;
      if (lastPos != null) {
        const d = e.data - lastPos;
        if (d > 0 && d < 3) stats.recordWatch(statCtx, d);
      }
      lastPos = e.data;
      posRef.current = e.data;
      if (Math.abs(e.data - savedAt) >= 5) {
        savedAt = e.data;
        save();
      }
      if (!watched.current && dur > 0 && e.data / dur >= resume.WATCHED_AT) {
        watched.current = true;
        onWatched.current();
      }
    });
    return () => {
      un.then((f) => f());
      save();
      stats.flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // mpv went away (closed its window, or crashed)
  useEffect(() => {
    const un = player.onExited(() => setPhase((p) => (p === "playing" ? "closed" : p)));
    return () => {
      un.then((f) => f());
    };
  }, []);

  // ---- send to a TV -------------------------------------------------------
  /** what the TV fetches: the torrent's local URL, a downloaded file or a direct link */
  const castSource = opened && !opened.direct ? opened.url : (props.release.url ?? "");
  const startCast = async () => {
    await player.stop().catch(() => {});
    setCasting("pick");
  };
  const castTo = async (r: Renderer) => {
    setCasting(r);
    try {
      await castApi.play(
        r,
        castSource,
        title,
        opened?.fileName ?? props.release.title,
        opened?.fileLen ?? props.release.size ?? null,
        posRef.current ?? resume.resumeAt(media.id, episode),
        props.downloads,
      );
    } catch (e) {
      setCasting(null);
      fail(e);
    }
  };
  const backHere = async (pos: number | null) => {
    const tv = castRef.current;
    setCasting(null);
    if (tv && tv !== "pick") await castApi.stop(tv);
    launch(castSource, pos ?? posRef.current);
  };
  const castPos = useRef<number | null>(null);
  const onCastPosition = (pos: number, dur: number) => {
    const last = castPos.current;
    castPos.current = pos;
    posRef.current = pos;
    if (last != null && pos - last > 0 && pos - last < 5) stats.recordWatch(statCtx, pos - last);
    resume.savePosition(media.id, episode, pos, dur);
    if (!watched.current && pos / dur >= resume.WATCHED_AT) {
      watched.current = true;
      onWatched.current();
    }
  };

  // the embedded controls: their actions, and keys pressed while the main
  // window has the focus go to them
  const actions = useRef({ finish, next, startCast });
  actions.current = { finish, next, startCast };
  useEffect(() => {
    if (!inTauri || !embedded || phase !== "playing") return;
    const un = listen<PlayerAction>("player-action", (e) => {
      if (e.payload.kind === "next") actions.current.next();
      else if (e.payload.kind === "cast") actions.current.startCast();
      else actions.current.finish();
    });
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      emitTo(player.OVERLAY, "player-key", { key: e.key, shift: e.shiftKey }).catch(() => {});
    };
    window.addEventListener("keydown", onKey);
    return () => {
      un.then((f) => f());
      window.removeEventListener("keydown", onKey);
    };
  }, [embedded, phase]);

  // Escape while preparing = cancel
  useEffect(() => {
    if (phase === "playing" || phase === "closed") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && finish();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const progress = st && st.fileLen ? st.fileDownloaded / st.fileLen : 0;
  const buffer = st && st.fileLen ? Math.min(1, st.fileDownloaded / bufferGoal(st.fileLen)) : 0;

  if (casting === "pick") {
    return (
      <>
        {createPortal(<div className="fixed inset-0 z-50 bg-black" />, document.body)}
        <CastPicker onPick={castTo} onClose={() => backHere(null)} />
      </>
    );
  }
  if (casting) {
    return (
      <CastScreen
        renderer={casting}
        media={media}
        episode={episode}
        progress={opened && !opened.direct ? progress : null}
        onPosition={onCastPosition}
        onBackHere={backHere}
        onNext={props.onNext ? next : null}
        onStop={finish}
      />
    );
  }

  // embedded and playing: mpv covers this window; keep it black underneath
  if (phase === "playing" && embedded) {
    return createPortal(<div className="fixed inset-0 z-50 bg-black" />, document.body);
  }

  if (phase === "playing" || phase === "closed") {
    return createPortal(
      <MiniCard
        mediaId={media.id}
        cover={media.cover}
        series={media.title}
        episode={episode}
        playing={phase === "playing"}
        progress={opened && !opened.direct ? progress : null}
        stats={st}
        onReopen={() => launch(opened?.url ?? props.release.url ?? "")}
        onCast={startCast}
        onNext={props.onNext ? next : null}
        onEnd={finish}
      />,
      document.body,
    );
  }

  // ---- preparing / error: the cinema screen --------------------------------
  const step = phase === "opening" ? 0 : phase === "buffering" ? 1 : 2;
  const slow = phase === "opening" && elapsed >= 25;
  const pct = phase === "opening" ? 0 : phase === "starting" ? 1 : buffer;

  return createPortal(
    <div className="fixed inset-0 z-50 overflow-hidden bg-black text-white">
      <img src={media.banner ?? media.cover} alt="" className="cinema-backdrop absolute inset-0 size-full object-cover" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(0_0_0/0.35),rgb(0_0_0/0.92))]" />

      <button
        onClick={finish}
        className="absolute top-5 left-5 flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-[15px] backdrop-blur-md transition-colors hover:bg-white/20"
      >
        <ArrowLeft size={18} /> {t("Volver")}
      </button>

      <div className="relative grid h-full place-items-center p-6">
        <div className="fade-in flex w-full max-w-[760px] items-center gap-8 max-sm:flex-col max-sm:text-center">
          <div className="cinema-poster relative shrink-0">
            <div className="cinema-glow absolute -inset-6 rounded-[32px] bg-accent/40 blur-3xl" />
            <img
              src={media.cover}
              alt=""
              className="relative aspect-[2/3] w-[170px] rounded-2xl object-cover shadow-[0_25px_60px_rgb(0_0_0/0.6)] ring-1 ring-white/10 max-sm:w-[130px]"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold tracking-[0.18em] text-accent uppercase">{epLabel(media.id, episode)}</p>
            <h2 className="mt-1 line-clamp-2 text-[34px] leading-tight font-semibold max-sm:text-[26px]">{media.title}</h2>
            <p className="mt-2 truncate text-[13px] text-white/50" title={props.release.title}>
              {props.release.title}
            </p>

            {phase === "error" ? (
              <>
                <div className="mt-6 flex items-start gap-3 rounded-2xl bg-white/[0.07] p-4 ring-1 ring-white/10 backdrop-blur-md">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-amber-500/15 text-amber-400">
                    <AlertTriangle size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="font-medium">{t("No se pudo reproducir")}</p>
                    <p className="mt-0.5 text-[14px] break-words text-white/65">{error}</p>
                  </div>
                </div>
                <div className="mt-6 flex flex-wrap gap-3 max-sm:justify-center">
                  <PillButton accent onClick={repick} icon={<RefreshCw size={16} />}>
                    {t("Probar otro resultado")}
                  </PillButton>
                  <PillButton onClick={finish}>{t("Cerrar")}</PillButton>
                </div>
              </>
            ) : (
              <>
                <Steps step={step} />
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
                  {phase === "opening" ? (
                    <div className="cinema-indeterminate h-full w-1/3 rounded-full bg-accent" />
                  ) : (
                    <div
                      className="h-full rounded-full bg-accent shadow-[0_0_14px_var(--atv-accent)] transition-[width] duration-700"
                      style={{ width: `${Math.max(3, pct * 100)}%` }}
                    />
                  )}
                </div>
                <div className="mt-3 flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-white/60 max-sm:justify-center">
                  {st ? (
                    <>
                      <Stat icon={<Download size={13} />}>{player.formatSpeed(st.downBps)}</Stat>
                      <Stat icon={<Upload size={13} />}>{player.formatSpeed(st.upBps)}</Stat>
                      <Stat icon={<Users size={13} />}>{t("{n} peers", { n: st.peers })}</Stat>
                      <span>
                        {t("{done} de {total}", { done: formatSize(st.fileDownloaded) || "0 B", total: formatSize(st.fileLen) })}
                      </span>
                    </>
                  ) : (
                    <span>{elapsed > 0 ? `${elapsed} s` : " "}</span>
                  )}
                </div>
                {slow && (
                  <p className="mt-4 text-[13.5px] text-white/55">
                    {t("Tarda más de lo normal: puede que pocos compartan este archivo. Puedes esperar o")}{" "}
                    <button onClick={repick} className="text-accent underline-offset-2 hover:underline">
                      {t("elegir otro resultado")}
                    </button>
                    .
                  </p>
                )}
                <div className="mt-6 flex flex-wrap gap-3 max-sm:justify-center">
                  {phase === "buffering" && (
                    <PillButton accent onClick={() => opened && launch(opened.url)} icon={<Play size={15} fill="currentColor" />}>
                      {t("Ver ya")}
                    </PillButton>
                  )}
                  <PillButton onClick={finish}>{t("Cancelar")}</PillButton>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Steps(props: { step: number }) {
  const labels = [t("Conectando"), t("Cargando"), t("Abriendo")];
  return (
    <ol className="mt-6 flex flex-wrap items-center gap-2 max-sm:justify-center">
      {labels.map((l, i) => {
        const done = i < props.step;
        const active = i === props.step;
        return (
          <li key={l} className="flex items-center gap-2">
            <span
              className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ${
                active ? "bg-white text-black" : done ? "bg-white/15 text-white" : "bg-white/[0.06] text-white/40"
              }`}
            >
              {done ? <Check size={14} className="step-done" /> : active ? <Loader2 size={14} className="animate-spin" /> : <span className="size-1.5 rounded-full bg-current" />}
              {l}
            </span>
            {i < labels.length - 1 && <span className={`h-px w-5 ${done ? "bg-white/40" : "bg-white/15"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

function Stat(props: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      {props.icon}
      {props.children}
    </span>
  );
}

function PillButton(props: { onClick: () => void; children: ReactNode; icon?: ReactNode; accent?: boolean }) {
  return (
    <button
      onClick={props.onClick}
      className={`flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-medium transition-[transform,background-color] hover:scale-[1.03] active:scale-[0.98] ${
        props.accent ? "bg-accent text-white shadow-[0_8px_24px_color-mix(in_srgb,var(--atv-accent)_35%,transparent)]" : "bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
      }`}
    >
      {props.icon}
      {props.children}
    </button>
  );
}

/** mpv in its own window (not Windows): a small card to reopen / stop it. */
function MiniCard(props: {
  mediaId: number;
  cover: string;
  series: string;
  episode: number;
  playing: boolean;
  progress: number | null;
  stats: EngineStatus | null;
  onReopen: () => void;
  onCast: () => void;
  onNext: (() => void) | null;
  onEnd: () => void;
}) {
  return (
    <div className="fade-in fixed right-5 bottom-5 z-40 w-[380px] max-w-[calc(100vw-2.5rem)] overflow-hidden rounded-3xl bg-panel shadow-soft ring-1 ring-line max-md:bottom-24">
      <div className="flex items-center gap-3 p-4">
        <img src={props.cover} alt="" className="h-16 w-11 rounded-lg object-cover" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-accent uppercase">
            <MonitorPlay size={13} /> {props.playing ? t("Reproduciendo") : t("Reproductor cerrado")}
          </p>
          <p className="truncate text-[15px] font-medium">{props.series}</p>
          <p className="flex gap-3 text-[13px] text-muted">
            <span>{epLabel(props.mediaId, props.episode)}</span>
            {props.stats && <span>↓ {player.formatSpeed(props.stats.downBps)}</span>}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 px-4 pb-4">
        <button onClick={props.onReopen} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-panel-2 text-[14px] hover:text-accent">
          <Play size={14} fill="currentColor" /> {props.playing ? t("Reabrir") : t("Seguir viendo")}
        </button>
        <button onClick={props.onCast} title={t("Enviar a la TV")} className="grid size-10 place-items-center rounded-full bg-panel-2 hover:text-accent">
          <CastIcon size={16} />
        </button>
        {props.onNext && (
          <button onClick={props.onNext} title={t("Siguiente episodio")} className="grid size-10 place-items-center rounded-full bg-panel-2 hover:text-accent">
            <SkipForward size={16} />
          </button>
        )}
        <button onClick={props.onEnd} title={t("Terminar")} className="grid size-10 place-items-center rounded-full bg-accent text-white">
          <Square size={13} fill="currentColor" />
        </button>
      </div>
      {props.progress != null && (
        <div className="h-1 bg-panel-2">
          <div className="h-full bg-accent transition-[width] duration-700" style={{ width: `${props.progress * 100}%` }} />
        </div>
      )}
    </div>
  );
}
