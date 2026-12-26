// "Send to TV": the list of TVs on the network, and the remote control
// shown in the app while an episode plays on one.

import { ArrowLeft, Cast as CastIcon, Loader2, MonitorPlay, Pause, Play, RefreshCw, RotateCcw, RotateCw, SkipForward, Square, Tv, Volume2, X } from "lucide-react";
import { epLabel } from "../episodes";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as cast from "../cast";
import type { CastStatus, Renderer } from "../cast";
import { fmtTime } from "../resume";
import type { Saved } from "../store";
import { t } from "../i18n";

/** Modal: find TVs and pick one. */
export function CastPicker(props: { onPick: (r: Renderer) => void; onClose: () => void }) {
  const [list, setList] = useState<Renderer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scan = () => {
    setList(null);
    setError(null);
    cast.discover().then(setList, (e: Error) => setError(e.message));
  };
  useEffect(scan, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={props.onClose}>
      <div onClick={(e) => e.stopPropagation()} className="fade-in w-full max-w-[460px] overflow-hidden rounded-[28px] bg-panel text-text shadow-soft">
        <header className="flex items-center gap-3 border-b border-line p-4 pl-5">
          <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-accent">
            <CastIcon size={19} />
          </span>
          <h2 className="flex-1 text-[18px] font-medium">{t("Enviar a la TV")}</h2>
          <button onClick={scan} title={t("Buscar otra vez")} className="grid size-10 place-items-center rounded-full hover:bg-panel-2">
            <RefreshCw size={17} className={list === null && !error ? "animate-spin" : ""} />
          </button>
          <button onClick={props.onClose} title={t("Cerrar")} className="grid size-10 place-items-center rounded-full hover:bg-panel-2">
            <X size={19} />
          </button>
        </header>
        <div className="max-h-[50vh] overflow-y-auto p-2">
          {error ? (
            <p className="p-4 text-[14.5px] text-amber-500">{error}</p>
          ) : list === null ? (
            <p className="flex items-center gap-2 p-4 text-[14.5px] text-muted">
              <Loader2 size={16} className="animate-spin" /> {t("Buscando TVs en tu red…")}
            </p>
          ) : list.length === 0 ? (
            <div className="p-4 text-[14.5px] text-muted">
              <p className="font-medium text-text">{t("No se encontró ninguna TV")}</p>
              <p className="mt-1">
                {t("La TV debe estar encendida, en la misma red que este equipo y con DLNA / «compartir contenido» activado. Si Windows pregunta por el firewall, permite el acceso en redes privadas.")}
              </p>
            </div>
          ) : (
            list.map((r) => (
              <button key={r.id} onClick={() => props.onPick(r)} className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left hover:bg-panel-2">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-panel-2 text-accent">
                  <Tv size={19} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[15px]">{r.name}</span>
                  <span className="block truncate text-[13px] text-muted">
                    {[r.manufacturer, r.model].filter(Boolean).join(" · ") || r.ip}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
        <p className="border-t border-line px-5 py-3 text-[12.5px] text-muted">
          {t("La TV descarga el vídeo de este equipo mientras lo ves: deja la app abierta.")}
        </p>
      </div>
    </div>,
    document.body,
  );
}

/** Full-window remote control while the TV plays. */
export function CastScreen(props: {
  renderer: Renderer;
  media: Saved;
  episode: number;
  /** torrent download progress (0–1), null for a downloaded file */
  progress: number | null;
  onPosition: (pos: number, dur: number) => void;
  onBackHere: (pos: number | null) => void;
  onNext: (() => void) | null;
  onStop: () => void;
}) {
  const [st, setSt] = useState<CastStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const r = props.renderer;
  const onPos = useRef(props.onPosition);
  onPos.current = props.onPosition;

  useEffect(() => {
    let alive = true;
    let fails = 0;
    const tick = async () => {
      try {
        const s = await cast.status(r);
        if (!alive) return;
        fails = 0;
        setSt(s);
        setError(null);
        if (s.position != null && s.duration) onPos.current(s.position, s.duration);
      } catch (e) {
        if (++fails >= 3 && alive) setError((e as Error).message);
      }
    };
    tick();
    const timer = setInterval(tick, 1500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [r]);

  const run = (c: cast.CastCmd) => cast.command(r, c).catch((e: Error) => setError(e.message));
  const playing = cast.isPlaying(st);
  const pos = st?.position ?? 0;
  const dur = st?.duration ?? 0;
  const ended = st?.state === "STOPPED" && dur > 0 && pos / dur > 0.9;
  const shown = drag ?? pos;

  return createPortal(
    <div className="fixed inset-0 z-50 overflow-hidden bg-black text-white">
      <img src={props.media.banner ?? props.media.cover} alt="" className="cinema-backdrop absolute inset-0 size-full object-cover" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(0_0_0/0.45),rgb(0_0_0/0.94))]" />
      <button
        onClick={() => props.onBackHere(st?.position ?? null)}
        className="absolute top-5 left-5 flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-[15px] backdrop-blur-md hover:bg-white/20"
      >
        <ArrowLeft size={18} /> {t("Ver aquí")}
      </button>

      <div className="relative grid h-full place-items-center p-6">
        <div className="fade-in flex w-full max-w-[720px] flex-col items-center text-center">
          <div className="relative">
            <div className="cinema-glow absolute -inset-6 rounded-[32px] bg-accent/40 blur-3xl" />
            <img src={props.media.cover} alt="" className="relative aspect-[2/3] w-[150px] rounded-2xl object-cover shadow-[0_25px_60px_rgb(0_0_0/0.6)] ring-1 ring-white/10" />
          </div>
          <p className="mt-6 flex items-center gap-2 text-[13px] font-semibold tracking-[0.18em] text-accent uppercase">
            <CastIcon size={14} /> {t("Reproduciendo en {tv}", { tv: r.name })}
          </p>
          <h2 className="mt-1 line-clamp-2 text-[30px] leading-tight font-semibold">{props.media.title}</h2>
          <p className="text-white/60">{epLabel(props.media.id, props.episode)}</p>

          {/* seek bar */}
          <div className="mt-8 w-full">
            <input
              type="range"
              min={0}
              max={Math.max(1, dur)}
              step={1}
              value={Math.min(shown, Math.max(1, dur))}
              disabled={!dur}
              onChange={(e) => setDrag(Number(e.target.value))}
              onPointerUp={() => {
                if (drag != null) run({ kind: "seek", to: drag });
                setDrag(null);
              }}
              onKeyUp={() => {
                if (drag != null) run({ kind: "seek", to: drag });
                setDrag(null);
              }}
              className="cast-range w-full accent-[var(--atv-accent)]"
            />
            <div className="mt-1 flex justify-between text-[13px] text-white/55">
              <span>{fmtTime(shown)}</span>
              <span>{dur ? fmtTime(dur) : "--:--"}</span>
            </div>
            {props.progress != null && props.progress < 1 && (
              <p className="mt-1 text-[12.5px] text-white/45">{t("Descargado {n}%", { n: Math.round(props.progress * 100) })}</p>
            )}
          </div>

          <div className="mt-5 flex items-center gap-3">
            <Round title={t("Atrás 10 s")} onClick={() => run({ kind: "seek", to: Math.max(0, pos - 10) })}>
              <RotateCcw size={19} />
            </Round>
            <button
              onClick={() => run(playing ? { kind: "pause" } : { kind: "resume" })}
              title={playing ? t("Pausa") : t("Reproducir")}
              className="grid size-16 place-items-center rounded-full bg-white text-black transition-transform hover:scale-105"
            >
              {st == null ? <Loader2 size={24} className="animate-spin" /> : playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}
            </button>
            <Round title={t("Adelante 10 s")} onClick={() => run({ kind: "seek", to: pos + 10 })}>
              <RotateCw size={19} />
            </Round>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {st?.volume != null && (
              <label className="flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 backdrop-blur-md">
                <Volume2 size={17} />
                <input
                  type="range"
                  min={0}
                  max={100}
                  defaultValue={st.volume}
                  onPointerUp={(e) => run({ kind: "volume", value: Number((e.target as HTMLInputElement).value) })}
                  className="w-28 accent-[var(--atv-accent)]"
                />
              </label>
            )}
            {props.onNext && (
              <Pill onClick={props.onNext} accent={ended} icon={<SkipForward size={16} />}>
                {t("Siguiente episodio")}
              </Pill>
            )}
            <Pill onClick={() => props.onBackHere(st?.position ?? null)} icon={<MonitorPlay size={16} />}>
              {t("Ver en este equipo")}
            </Pill>
            <Pill onClick={props.onStop} icon={<Square size={14} fill="currentColor" />}>
              {t("Terminar")}
            </Pill>
          </div>
          {error && <p className="mt-5 text-[14px] text-amber-400">{error}</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Round(props: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={props.onClick} title={props.title} className="grid size-12 place-items-center rounded-full bg-white/10 backdrop-blur-md hover:bg-white/20">
      {props.children}
    </button>
  );
}

function Pill(props: { onClick: () => void; children: ReactNode; icon?: ReactNode; accent?: boolean }) {
  return (
    <button
      onClick={props.onClick}
      className={`flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-medium transition-transform hover:scale-[1.03] ${
        props.accent ? "bg-accent text-white" : "bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
      }`}
    >
      {props.icon}
      {props.children}
    </button>
  );
}
