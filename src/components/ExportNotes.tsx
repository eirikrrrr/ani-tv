// The "Exportar" dialog of the notes: which titles, in which form, where.

import { Check, FileArchive, FileText, FolderSearch, Globe, Loader2, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pickFolder, pickZip, reveal, useFolders } from "../folders";
import { t, tn } from "../i18n";
import type { Note } from "../notes";
import { exportName, exportNotes, openExport, type ExportKind, type ExportResult } from "../notesExport";
import { storedSettings } from "../clips";

const KINDS: { id: ExportKind; icon: ReactNode; title: string; text: string }[] = [
  { id: "site", icon: <Globe size={21} />, title: t("Sitio web"), text: t("Una página para leerlas en el navegador, con buscador, capturas a pantalla completa y modo oscuro. Funciona sin internet.") },
  { id: "markdown", icon: <FileText size={21} />, title: "Markdown", text: t("Un archivo por título con las capturas al lado, para Obsidian, Notion, GitHub…") },
  { id: "all", icon: <FileArchive size={21} />, title: t("Todo en un .zip"), text: t("El sitio, el Markdown y las capturas en un solo archivo, para guardarlo o enviarlo.") },
];

export function ExportNotes(props: { notes: Note[]; onClose: () => void }) {
  const [settings] = useState(storedSettings);
  const folders = useFolders(settings);
  const [kind, setKind] = useState<ExportKind>("site");
  const [zip, setZip] = useState(false);
  const titles = useMemo(() => [...new Map(props.notes.map((n) => [n.mediaId, n.series])).entries()].map(([id, name]) => ({ id, name, n: props.notes.filter((x) => x.mediaId === id).length })), [props.notes]);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ExportResult | null>(null);
  const notes = props.notes.filter((n) => !off.has(n.mediaId));
  const shots = notes.filter((n) => n.image).length;
  const packed = zip || kind === "all";

  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === "Escape" && !busy && props.onClose();
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [props, busy]);

  const run = async () => {
    setError(null);
    try {
      const base = folders?.documents ?? "";
      const sep = base.includes("\\") ? "\\" : "/";
      const dest = packed ? await pickZip(t("Guardar las notas"), `${base ? base + sep : ""}${exportName()}.zip`) : await pickFolder(t("¿Dónde guardo la carpeta con tus notas?"), base);
      if (!dest) return;
      setBusy(true);
      setDone(await exportNotes(notes, kind, dest, packed));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const attempt = (p: Promise<unknown>) => p.catch((e) => setError(e instanceof Error ? e.message : String(e)));

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-sm" onClick={() => !busy && props.onClose()}>
      <div role="dialog" aria-label={t("Exportar notas")} onClick={(e) => e.stopPropagation()} className="fade-in flex max-h-[90vh] w-full max-w-[620px] flex-col overflow-hidden rounded-[28px] bg-panel shadow-soft">
        <header className="flex items-center justify-between px-6 pt-5 pb-2">
          <h2 className="text-[21px] font-semibold">{done ? t("Notas exportadas") : t("Exportar notas")}</h2>
          <button onClick={props.onClose} title={t("Cerrar")} disabled={busy} className="grid size-9 place-items-center rounded-full hover:bg-panel-2">
            <X size={18} />
          </button>
        </header>

        {done ? (
          <div className="px-6 pt-2 pb-6">
            <p className="flex items-start gap-3 rounded-2xl bg-panel-2 p-4 text-[14px] break-all">
              <Check size={18} className="mt-0.5 shrink-0 text-emerald-500" /> {done.path}
            </p>
            {done.missing > 0 && <p className="mt-3 text-[13.5px] text-amber-500">{tn(done.missing, "{n} captura ya no estaba en el equipo.", "{n} capturas ya no estaban en el equipo.")}</p>}
            {error && <p className="mt-3 text-[13.5px] text-amber-500">{error}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <button onClick={() => attempt(reveal(done.path))} className="flex h-11 items-center gap-2 rounded-full bg-panel-2 px-5 text-[14.5px] hover:text-accent">
                <FolderSearch size={16} /> {t("Mostrar en la carpeta")}
              </button>
              <button onClick={() => attempt(openExport())} className="h-11 rounded-full bg-accent px-6 text-[15px] font-medium text-white">
                {kind === "site" && !packed ? t("Abrir el sitio") : t("Abrir")}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="min-h-0 overflow-y-auto px-6 pb-2">
              <div role="radiogroup" className="flex flex-col gap-2">
                {KINDS.map((k) => (
                  <button key={k.id} role="radio" aria-checked={kind === k.id} onClick={() => setKind(k.id)} className={`flex items-start gap-4 rounded-2xl p-4 text-left ${kind === k.id ? "bg-accent-soft ring-1 ring-accent" : "bg-panel-2"}`}>
                    <span className="mt-0.5 text-accent">{k.icon}</span>
                    <span>
                      <span className="block text-[15.5px] font-medium">{k.title}</span>
                      <span className="mt-0.5 block text-[13.5px] text-muted">{k.text}</span>
                    </span>
                  </button>
                ))}
              </div>
              {kind !== "all" && (
                <label className="mt-4 flex items-center gap-3 text-[14.5px]">
                  <input type="checkbox" checked={zip} onChange={(e) => setZip(e.target.checked)} className="size-4.5 accent-[var(--atv-accent)]" /> {t("Guardarlo comprimido en un .zip")}
                </label>
              )}
              {titles.length > 1 && (
                <>
                  <div className="mt-5 mb-2 flex items-center justify-between text-[13.5px]">
                    <span className="text-muted">{t("Títulos")}</span>
                    <button onClick={() => setOff(off.size ? new Set() : new Set(titles.map((x) => x.id)))} className="text-accent">
                      {off.size ? t("Elegir todos") : t("Quitar todos")}
                    </button>
                  </div>
                  <div className="max-h-44 overflow-y-auto rounded-2xl bg-panel-2 p-2">
                    {titles.map((x) => (
                      <label key={x.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5 text-[14.5px] hover:bg-panel">
                        <input
                          type="checkbox"
                          checked={!off.has(x.id)}
                          onChange={() => {
                            const o = new Set(off);
                            o.has(x.id) ? o.delete(x.id) : o.add(x.id);
                            setOff(o);
                          }}
                          className="size-4 accent-[var(--atv-accent)]"
                        />
                        <span className="min-w-0 flex-1 truncate">{x.name}</span>
                        <span className="text-[13px] text-muted">{x.n}</span>
                      </label>
                    ))}
                  </div>
                </>
              )}
              {error && <p className="mt-3 text-[13.5px] text-amber-500">{error}</p>}
            </div>
            <footer className="flex items-center justify-between gap-3 px-6 pt-3 pb-6">
              <span className="text-[13.5px] text-muted">
                {tn(notes.length, "{n} nota", "{n} notas")} · {tn(shots, "{n} captura", "{n} capturas")}
              </span>
              <button onClick={run} disabled={busy || notes.length === 0} className="flex h-11 items-center gap-2 rounded-full bg-accent px-6 text-[15px] font-medium text-white disabled:opacity-40">
                {busy && <Loader2 size={16} className="animate-spin" />} {busy ? t("Exportando…") : packed ? t("Guardar el .zip…") : t("Elegir carpeta…")}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
