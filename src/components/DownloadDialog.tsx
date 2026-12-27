// "Descargar" on a title's page: which episodes, at which quality, into the
// queue. Nothing has to be played, and the app chooses the release on its
// own (or the user does, for a single episode).

import { ArrowDownToLine, Check, FolderOpen, HardDriveDownload, ListFilter, Rss, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Media } from "../anilist";
import { allEpisodes, isFilm, splitEpisode } from "../episodes";
import type { OfflineState } from "../offline";
import { t, tn } from "../i18n";

const RESOLUTIONS = [null, 2160, 1080, 720, 480];

export function DownloadDialog(props: {
  media: Media;
  watchedUpTo: number;
  hasSources: boolean;
  /** resolution chosen in Settings */
  usual: number | null;
  folder: string | null;
  state: (ep: number) => OfflineState | null;
  onDownload: (episodes: number[], resolution: number | null) => void;
  /** choose the release by hand */
  onChoose: (episode: number) => void;
  onFolder: () => void;
  onSources: () => void;
  onClose: () => void;
}) {
  const m = props.media;
  const all = allEpisodes(m);
  const film = isFilm(m);
  const have = (ep: number) => {
    const s = props.state(ep);
    return s != null && s !== "error" && s !== "missing";
  };
  const seasons = (m.seasons ?? []).map(([s]) => s);
  const next = all.find((ep) => ep >= props.watchedUpTo) ?? all[0];
  const [season, setSeason] = useState<number | null>(seasons.length > 1 ? splitEpisode(m.id, next).season : null);
  const shown = season == null ? all : all.filter((ep) => splitEpisode(m.id, ep).season === season);
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(film && !have(all[0]) ? all : []));
  const [res, setRes] = useState<number | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const free = shown.filter((ep) => !have(ep));
  const unseen = free.filter((ep) => ep >= props.watchedUpTo);
  const list = all.filter((ep) => chosen.has(ep));

  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [props]);

  const allOf = (eps: number[]) => eps.length > 0 && eps.every((e) => chosen.has(e));
  const toggleMany = (eps: number[]) => {
    const on = !allOf(eps);
    const c = new Set(chosen);
    eps.forEach((e) => (on ? c.add(e) : c.delete(e)));
    setChosen(c);
  };
  const click = (ep: number, shift: boolean) => {
    // Shift: everything between the last one and this one
    if (shift && last != null && shown.includes(last)) {
      const [a, b] = [shown.indexOf(last), shown.indexOf(ep)].sort((x, y) => x - y);
      setChosen(new Set([...chosen, ...shown.slice(a, b + 1).filter((e) => !have(e))]));
    } else toggleMany([ep]);
    setLast(ep);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-sm" onClick={props.onClose}>
      <div role="dialog" aria-label={t("Descargar")} onClick={(e) => e.stopPropagation()} className="fade-in flex max-h-[88vh] w-full max-w-[680px] flex-col overflow-hidden rounded-[28px] bg-panel shadow-soft">
        <header className="flex items-center gap-4 border-b border-line p-4 pl-5">
          <img src={m.cover} alt="" className="h-14 w-10 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-accent">{t("Descargar")}</p>
            <h2 className="truncate text-[18px] font-medium">{m.title}</h2>
          </div>
          <button onClick={props.onClose} title={t("Cerrar")} className="grid size-10 place-items-center rounded-full hover:bg-panel-2">
            <X size={19} />
          </button>
        </header>

        {!props.hasSources ? (
          <div className="grid place-items-center gap-3 px-6 py-12 text-center">
            <Rss size={26} className="text-accent" />
            <p className="max-w-[420px] text-[14.5px] text-muted">{t("Para descargar hace falta al menos una fuente o un addon activo.")}</p>
            <button onClick={props.onSources} className="h-11 rounded-full bg-accent px-6 font-medium text-white">
              {t("Ir a Fuentes")}
            </button>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {film ? (
                <p className="text-[14.5px] text-muted">
                  {have(all[0]) ? t("Ya está en Descargas") : t("Se descargará entera y aparecerá en tu carpeta. No hace falta que la reproduzcas ni que esperes aquí.")}
                </p>
              ) : (
                <>
                  {seasons.length > 1 && (
                    <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto">
                      {seasons.map((s) => (
                        <button key={s} onClick={() => setSeason(s)} className={`h-9 shrink-0 rounded-full px-3.5 text-[13.5px] ${season === s ? "bg-accent text-white" : "bg-panel-2"}`}>
                          {t("Temporada {n}", { n: s })}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="mb-3 flex flex-wrap items-center gap-2 text-[13.5px]">
                    <Quick on={allOf(free)} disabled={free.length === 0} onClick={() => toggleMany(free)}>
                      {seasons.length > 1 ? t("Toda la temporada") : t("Todos")}
                    </Quick>
                    {unseen.length < free.length && unseen.length > 0 && (
                      <Quick on={allOf(unseen)} onClick={() => toggleMany(unseen)}>
                        {t("Los que no he visto")}
                      </Quick>
                    )}
                    {seasons.length > 1 && (
                      <Quick on={allOf(all.filter((e) => !have(e)))} onClick={() => toggleMany(all.filter((e) => !have(e)))}>
                        {t("La serie entera")}
                      </Quick>
                    )}
                    <span className="text-muted">{t("Mayús + clic elige varios seguidos")}</span>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-2">
                    {shown.map((ep) => {
                      const there = have(ep);
                      const on = chosen.has(ep);
                      return (
                        <button
                          key={ep}
                          disabled={there}
                          aria-pressed={on}
                          onClick={(e) => click(ep, e.shiftKey)}
                          title={there ? t("Ya está en Descargas") : undefined}
                          className={`flex h-11 items-center justify-center gap-1 rounded-xl text-[14.5px] tabular-nums ${on ? "bg-accent text-white" : "bg-panel-2 hover:ring-1 hover:ring-accent"} disabled:opacity-45 disabled:hover:ring-0`}
                        >
                          {splitEpisode(m.id, ep).n}
                          {props.state(ep) === "done" ? <HardDriveDownload size={13} /> : there ? <ArrowDownToLine size={13} /> : on ? <Check size={13} /> : null}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <p className="mt-5 mb-2 text-[13.5px] text-muted">{t("Resolución")}</p>
              <div className="flex flex-wrap gap-1.5">
                {RESOLUTIONS.map((r) => (
                  <button key={String(r)} aria-pressed={res === r} onClick={() => setRes(r)} className={`h-9 rounded-full px-3.5 text-[13.5px] ${res === r ? "bg-accent text-white" : "bg-panel-2 hover:text-accent"}`}>
                    {r == null ? t("La de siempre ({r})", { r: props.usual ? `${props.usual}p` : t("cualquiera") }) : r === 2160 ? "4K" : `${r}p`}
                  </button>
                ))}
              </div>
              <button onClick={props.onFolder} className="mt-5 flex w-full items-center gap-3 rounded-2xl bg-panel-2 px-4 py-3 text-left text-[13.5px]">
                <FolderOpen size={17} className="shrink-0 text-accent" />
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-muted">{t("Se guarda en")}</span> {props.folder ?? "…"}
                </span>
                <span className="text-accent">{t("Cambiar")}</span>
              </button>
            </div>
            <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-line p-4">
              {list.length === 1 && (
                <button onClick={() => props.onChoose(list[0])} className="flex h-11 items-center gap-2 rounded-full bg-panel-2 px-5 text-[14.5px] hover:text-accent">
                  <ListFilter size={16} /> {t("Elegir la versión")}
                </button>
              )}
              <button disabled={list.length === 0} onClick={() => props.onDownload(list, res)} className="flex h-11 items-center gap-2 rounded-full bg-accent px-6 text-[15px] font-medium text-white disabled:opacity-40">
                <HardDriveDownload size={17} />
                {film ? t("Descargar") : list.length === 0 ? t("Elige episodios") : tn(list.length, "Descargar {n} episodio", "Descargar {n} episodios")}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Quick(props: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={props.onClick} disabled={props.disabled} aria-pressed={props.on} className={`h-9 rounded-full px-3.5 disabled:opacity-40 ${props.on ? "bg-accent text-white" : "bg-panel-2 hover:text-accent"}`}>
      {props.children}
    </button>
  );
}
