// Release picker: what the sources offer for one episode, best first by the
// user's language/resolution preferences.

import { AlertTriangle, Captions, Copy, HardDriveDownload, History, Play, Rss, RotateCcw, Sprout, Volume2, X } from "lucide-react";
import { epLabel, kindOf } from "../episodes";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as resume from "../resume";
import { inTauri } from "../discord";
import {
  formatSize, langShort, search, wantedFor, type Prefs, type Ranked, type SearchResult, type Source,
} from "../sources";
import type { Saved } from "../store";
import { t, tErr, tn } from "../i18n";

/**
 * What to play. `start` = second to start at (a note's moment; 0 = from the
 * beginning; missing = where it was left). `auto` = pick the release on its
 * own (the next episode): the same group as last time, else the best one.
 */
export type PickTarget = { media: Saved; episode: number; start?: number | null; auto?: boolean; /** choosing what to download, not to watch */ download?: boolean };

function Badge(props: { children: ReactNode; strong?: boolean; title?: string }) {
  return (
    <span
      title={props.title}
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium tracking-wide ${
        props.strong ? "bg-accent text-white" : "bg-panel-2 text-muted"
      }`}
    >
      {props.children}
    </span>
  );
}

function Row(props: { r: Ranked; sourceName: string; onPlay: (() => void) | null; onCopy: () => void; onDownload?: () => void }) {
  const { r } = props;
  const p = r.parsed;
  const subs = p.raw ? "RAW" : p.subs.length ? p.subs.map(langShort).join("·") : "?";
  return (
    <div className="flex items-center gap-4 rounded-2xl px-4 py-3 hover:bg-panel-2">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {r.languageMatch === 0 && <Badge strong>{t("Tu idioma")}</Badge>}
          {p.resolution && <Badge>{p.resolution === 2160 ? "4K" : `${p.resolution}p`}</Badge>}
          <Badge title="Audio">
            <Volume2 size={12} /> {p.audio.map(langShort).join("·") || "?"}
          </Badge>
          <Badge title={t("Subtítulos")}>
            <Captions size={12} /> {subs}
          </Badge>
          {p.batch && <Badge title={t("Pack de varios episodios")}>Pack {p.episode && p.episodeEnd ? `${p.episode}-${p.episodeEnd}` : p.season ? t("T{n}", { n: p.season }) : ""}</Badge>}
          {p.codec && <Badge>{p.codec}</Badge>}
        </div>
        <p className="mt-1.5 truncate text-[14px]" title={r.title}>
          {r.title}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-[12.5px] text-muted">
          {r.seeders != null && (
            <span className={r.seeders === 0 ? "text-amber-500" : "text-emerald-500"}>
              <Sprout size={12} className="mr-0.5 inline" />
              {r.seeders} seeders
            </span>
          )}
          {r.size ? <span>{formatSize(r.size)}</span> : null}
          {p.group && <span>{p.group}</span>}
          <span>{props.sourceName}</span>
        </p>
      </div>
      {props.onDownload && (
        <button
          onClick={props.onDownload}
          title={t("Descargar para ver sin conexión")}
          className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-panel hover:text-accent"
        >
          <HardDriveDownload size={17} />
        </button>
      )}
      <button
        onClick={props.onCopy}
        title={t("Copiar enlace magnet")}
        className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-panel hover:text-accent"
      >
        <Copy size={17} />
      </button>
      {props.onPlay && (
        <button
          onClick={props.onPlay}
          title={t("Ver este")}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-white transition-transform hover:scale-105"
        >
          <Play size={17} fill="currentColor" />
        </button>
      )}
    </div>
  );
}

export function Picker(props: {
  target: PickTarget;
  sources: Source[];
  prefs: Prefs;
  onClose: () => void;
  /** `start`: what to pass on as PickTarget.start */
  onPlay: (r: Ranked | null, start: number | null) => void;
  onSettings: () => void;
  notify: (text: string) => void;
  /** queue this release for offline viewing */
  onDownload?: (r: Ranked) => void;
}) {
  const { media, episode } = props.target;
  const enabled = props.sources.filter((s) => s.enabled);
  const [res, setRes] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // where this episode was left (not when a note asks for its own moment)
  const downloading = !!props.target.download;
  const resumable = props.target.start == null && !downloading ? resume.resumeAt(media.id, episode) : null;
  const [fromStart, setFromStart] = useState(false);
  const startFor = () => (resumable != null ? (fromStart ? 0 : null) : (props.target.start ?? null));
  const play = (r: Ranked | null) => props.onPlay(r, startFor());

  // the next episode: choose on our own as soon as the results arrive
  const autoDone = useRef(false);
  useEffect(() => {
    if (!props.target.auto || !res || autoDone.current) return;
    autoDone.current = true;
    const best = resume.bestFor(res.results, resume.releasePickOf(media.id));
    if (best) play(best);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res]);

  useEffect(() => {
    if (enabled.length === 0 || !inTauri) return;
    setRes(null);
    setError(null);
    search(enabled, wantedFor(media, episode), props.prefs).then(setRes, (e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.id, episode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  const nameOf = (id: string) => props.sources.find((s) => s.id === id)?.name ?? id;
  const copy = async (r: Ranked) => {
    const link = r.magnet ?? r.torrentUrl ?? "";
    try {
      await navigator.clipboard.writeText(link);
      props.notify(t("Enlace copiado"));
    } catch {
      props.notify(t("No se pudo copiar el enlace"));
    }
  };

  let body: ReactNode;
  if (!inTauri) {
    body = <p className="p-6 text-muted">{t("La búsqueda en fuentes solo funciona en la app de escritorio.")}</p>;
  } else if (enabled.length === 0) {
    body = (
      <div className="grid place-items-center gap-3 px-6 py-12 text-center">
        <div className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent">
          <Rss size={24} />
        </div>
        <h3 className="text-[18px] font-medium">{t("Aún no tienes fuentes")}</h3>
        <p className="max-w-[420px] text-[14.5px] text-muted">
          {t("Añade un indexador Torznab (Prowlarr, Jackett) o un feed RSS en Ajustes para buscar este episodio.")}
        </p>
        <button onClick={props.onSettings} className="mt-1 h-11 rounded-full bg-accent px-6 font-medium text-white">
          {t("Ir a Fuentes")}
        </button>
      </div>
    );
  } else if (error) {
    body = <p className="p-6 text-amber-500">{tErr(error)}</p>;
  } else if (!res) {
    body = (
      <div className="flex flex-col gap-2 p-3">
        <p className="px-2 pb-1 text-[14px] text-muted">{tn(enabled.length, "Buscando en {n} fuente…", "Buscando en {n} fuentes…")}</p>
        {[0, 1, 2, 3].map((k) => (
          <div key={k} className="h-[74px] animate-pulse rounded-2xl bg-panel-2" />
        ))}
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col p-2">
        {res.errors.map((e) => (
          <p key={e.source} className="mx-2 mb-2 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-[13.5px] text-amber-500">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>
              <b>{e.name}</b>: {tErr(e.error)}
            </span>
          </p>
        ))}
        {res.results.length === 0 ? (
          <p className="px-4 py-8 text-center text-muted">
            {kindOf(media.id) === "movie" ? t("Ninguna fuente tiene esta película") : t("Ninguna fuente tiene este episodio")}
            {res.total ? ` ${t("({total} resultados, ninguno coincide)", { total: res.total })}` : ""}.
          </p>
        ) : (
          res.results.map((r, i) => (
            <Row
              key={(r.infoHash ?? r.title) + i}
              r={r}
              sourceName={nameOf(r.source)}
              onPlay={downloading ? null : () => play(r)}
              onDownload={props.onDownload && (r.magnet || r.torrentUrl) ? () => props.onDownload!(r) : undefined}
              onCopy={() => copy(r)}
            />
          ))
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-sm" onClick={props.onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="fade-in flex max-h-[85vh] w-full max-w-[820px] flex-col overflow-hidden rounded-[28px] bg-panel shadow-soft"
      >
        <header className="flex items-center gap-4 border-b border-line p-4 pl-5">
          <img src={media.cover} alt="" className="h-14 w-10 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium tracking-wide text-accent uppercase">{epLabel(media.id, episode)}</p>
            <h2 className="truncate text-[18px] font-medium">{media.title}</h2>
          </div>
          <button onClick={props.onClose} title={t("Cerrar")} className="grid size-10 place-items-center rounded-full hover:bg-panel-2">
            <X size={19} />
          </button>
        </header>
        {props.target.auto && !error && !(res && res.results.length === 0) && (
          <p className="border-b border-line bg-accent-soft px-5 py-2.5 text-[13.5px] text-accent">
            {t("Eligiendo el siguiente episodio automáticamente…")}
          </p>
        )}
        {resumable != null && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
            <div className="flex gap-1 rounded-full bg-panel-2/70 p-1">
              <button
                onClick={() => setFromStart(false)}
                className={`flex h-9 items-center gap-1.5 rounded-full px-4 text-[14px] ${!fromStart ? "bg-accent text-white" : "hover:bg-panel-2"}`}
              >
                <History size={15} /> {t("Continuar desde {time}", { time: resume.fmtTime(resumable) })}
              </button>
              <button
                onClick={() => setFromStart(true)}
                className={`flex h-9 items-center gap-1.5 rounded-full px-4 text-[14px] ${fromStart ? "bg-accent text-white" : "hover:bg-panel-2"}`}
              >
                <RotateCcw size={14} /> {t("Desde el principio")}
              </button>
            </div>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px] text-muted">
          <span>{downloading ? t("Elige la versión que quieres: se añade a la cola y no hace falta que la veas.") : t("«Ver» descarga el episodio por partes y lo abre en el reproductor en cuanto hay suficiente.")}</span>
          {!downloading && (
            <button onClick={() => play(null)} className="shrink-0 hover:text-accent">
              {t("Marcar sin fuente")}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
