// "Clips": everything cut from the player, to watch, rename, convert, join,
// find on disk or go back to that moment of the episode.

import {
  AlertTriangle, ChevronLeft, ChevronRight, FolderOpen, FolderSearch, Layers, Loader2, Music, Pencil, Play, Scissors, Search, Trash2, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clipFiles, clipUrl, preciseTime, useClips, type Clip } from "../clips";
import { inTauri } from "../discord";
import { epLabel, epShort } from "../episodes";
import { openFolder, reveal, useFolders } from "../folders";
import type { DownloadSettings } from "../player";
import { formatSize } from "../sources";
import { locale, t, tn } from "../i18n";
import { ClipEditor, CropFrame, useClipPrefs, type Range } from "./ClipEditor";
import { Empty } from "./Media";

const isVideo = (c: Clip) => c.format === "mp4" || c.format === "webm";
const isImage = (c: Clip) => c.format === "gif" || c.format === "webp";

export function ClipsView(props: {
  settings: DownloadSettings;
  /** play the episode at the clip's moment */
  onScene: (c: Clip) => void;
  onOpen: (mediaId: number) => void;
  notify: (text: string) => void;
}) {
  const api = useClips();
  const { clips, progress } = api;
  const folders = useFolders(props.settings);
  const [q, setQ] = useState("");
  const [title, setTitle] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  /** choosing clips to join, in order */
  const [picked, setPicked] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  // files seen on disk: until then they cannot be shown
  const [files, setFiles] = useState<Record<string, number | null>>({});

  const paths = clips.filter((c) => c.path).map((c) => c.path!);
  const key = paths.join("\n");
  useEffect(() => {
    if (!inTauri || paths.length === 0) return;
    let alive = true;
    clipFiles(paths).then((sizes) => alive && setFiles(Object.fromEntries(paths.map((p, i) => [p, sizes?.[i] ?? null]))), () => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const say = (e: unknown) => props.notify(e instanceof Error ? e.message : String(e));
  const titles = useMemo(() => [...new Map(clips.map((c) => [c.mediaId, c.series])).entries()], [clips]);
  const shown = clips.filter(
    (c) => (title == null || c.mediaId === title) && (!q.trim() || `${c.name} ${c.series}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const current = clips.find((c) => c.id === open) ?? null;
  const viewable = shown.filter((c) => c.state === "done");

  const remove = async (c: Clip) => {
    setDeleting(null);
    try {
      await api.remove(c);
      if (open === c.id) setOpen(null);
    } catch (e) {
      say(e);
    }
  };
  const join = async () => {
    const list = picked!.map((id) => clips.find((c) => c.id === id)!).filter(Boolean);
    try {
      const size = await videoSize(clipUrl(list[0].path!));
      await api.join(list, t("Montaje de {n} clips", { n: list.length }), size.w, size.h);
      setPicked(null);
    } catch (e) {
      say(e);
    }
  };

  if (clips.length === 0) {
    return (
      <Empty
        icon={<Scissors size={24} />}
        title={t("Aún no tienes clips")}
        text={t("Mientras ves algo, pulsa las tijeras (o la tecla R) para elegir un trozo y guardarlo como vídeo, GIF o audio. Con Mayús+R guardas al momento los últimos 30 segundos.")}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-[26px] font-medium">{t("Clips")}</h1>
        <label className="flex h-11 items-center gap-2 rounded-full bg-panel px-4 shadow-soft">
          <Search size={16} className="text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar un clip")} className="w-40 bg-transparent text-[14.5px] outline-none" />
        </label>
        {clips.filter((c) => c.state === "done" && isVideo(c)).length > 1 && (
          <Pill icon={<Layers size={16} />} onClick={() => setPicked(picked ? null : [])} on={!!picked}>
            {t("Unir clips")}
          </Pill>
        )}
        <Pill icon={<FolderOpen size={16} />} onClick={() => openFolder("clips", props.settings).catch(say)} title={folders?.clips}>
          {t("Abrir carpeta")}
        </Pill>
      </div>

      {titles.length > 1 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {[[null, t("Todos")] as const, ...titles].map(([id, name]) => (
            <button key={String(id)} onClick={() => setTitle(id)} className={`h-10 shrink-0 rounded-full px-4 text-[14.5px] ${title === id ? "bg-accent text-white" : "bg-panel hover:bg-panel-2"}`}>
              {name}
            </button>
          ))}
        </div>
      )}

      {picked && (
        <div className="fade-in sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-3xl bg-panel p-3 pl-5 shadow-soft">
          <p className="flex-1 text-[14.5px]">
            {picked.length === 0 ? t("Elige los clips en el orden en que quieres verlos.") : tn(picked.length, "{n} clip elegido", "{n} clips elegidos")}
          </p>
          <button onClick={() => setPicked(null)} className="h-10 rounded-full bg-panel-2 px-4 text-[14px]">
            {t("Cancelar")}
          </button>
          <button onClick={join} disabled={picked.length < 2} className="h-10 rounded-full bg-accent px-5 text-[14px] font-medium text-white disabled:opacity-40">
            {t("Unir en un vídeo")}
          </button>
        </div>
      )}

      {shown.length === 0 && <p className="text-muted">{t("Ningún clip coincide.")}</p>}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
        {shown.map((c) => {
          const gone = c.state === "done" && c.path != null && files[c.path] === null;
          const ready = c.state === "done" && c.path != null && files[c.path] != null;
          const order = picked?.indexOf(c.id) ?? -1;
          const canJoin = ready && isVideo(c);
          return (
            <article key={c.id} className={`group relative overflow-hidden rounded-[24px] bg-panel shadow-soft ${picked && !canJoin ? "opacity-40" : ""} ${order >= 0 ? "ring-2 ring-accent" : ""}`}>
              <button
                disabled={picked ? !canJoin : !ready}
                onClick={() => (picked ? setPicked(order >= 0 ? picked.filter((x) => x !== c.id) : [...picked, c.id]) : setOpen(c.id))}
                className="relative block aspect-video w-full overflow-hidden bg-black"
                aria-label={c.name}
              >
                {ready ? <Thumb clip={c} /> : c.cover ? <img src={c.cover} alt="" className="size-full object-cover opacity-35 blur-sm" /> : null}
                {c.state === "making" && (
                  <span className="absolute inset-0 grid place-items-center text-white">
                    <span className="flex flex-col items-center gap-2 text-[13px]">
                      <Loader2 size={24} className="animate-spin" />
                      {(progress[c.id] ?? -1) >= 0 ? `${Math.round(progress[c.id] * 100)}%` : t("Creando el clip…")}
                    </span>
                  </span>
                )}
                {(c.state === "error" || gone) && (
                  <span className="absolute inset-0 grid place-items-center p-4 text-center text-[13px] text-amber-400">
                    <span className="flex flex-col items-center gap-2">
                      <AlertTriangle size={20} />
                      <span className="line-clamp-3">{gone ? t("El archivo ya no está") : c.error}</span>
                    </span>
                  </span>
                )}
                <span className="absolute right-2 bottom-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[12px] font-medium text-white tabular-nums">{preciseTime(c.seconds, 0)}</span>
                <span className="absolute top-2 left-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white uppercase">{c.format}</span>
                {order >= 0 && <span className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-accent text-[13px] font-semibold text-white">{order + 1}</span>}
              </button>
              <div className="flex items-start gap-2 p-3.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14.5px] font-medium" title={c.name}>
                    {c.name}
                  </p>
                  <p className="truncate text-[12.5px] text-muted">
                    {c.series} · {epShort(c.mediaId, c.episode)}
                    {c.size ? ` · ${formatSize(c.size)}` : ""}
                  </p>
                </div>
                {!picked &&
                  (deleting === c.id ? (
                    <button onClick={() => (gone || c.state === "error" ? (api.forget(c.id), setDeleting(null)) : remove(c))} onBlur={() => setDeleting(null)} autoFocus className="h-8 shrink-0 rounded-full bg-accent px-3 text-[12.5px] font-medium text-white">
                      {t("¿Borrar?")}
                    </button>
                  ) : (
                    <button onClick={() => (c.state === "making" ? remove(c) : setDeleting(c.id))} title={c.state === "making" ? t("Cancelar") : t("Borrar")} className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-accent">
                      {c.state === "making" ? <X size={15} /> : <Trash2 size={15} />}
                    </button>
                  ))}
              </div>
            </article>
          );
        })}
      </div>

      {current && current.state === "done" && current.path && (
        <Viewer
          key={current.id}
          clip={current}
          api={api}
          onClose={() => setOpen(null)}
          onStep={(d) => {
            const i = viewable.findIndex((c) => c.id === current.id);
            const n = viewable[(i + d + viewable.length) % viewable.length];
            if (n) setOpen(n.id);
          }}
          onScene={() => props.onScene(current)}
          onOpen={() => props.onOpen(current.mediaId)}
          onDelete={() => remove(current)}
          notify={props.notify}
        />
      )}
    </div>
  );
}

const videoSize = (src: string) =>
  new Promise<{ w: number; h: number }>((done) => {
    const v = document.createElement("video");
    const end = () => done({ w: v.videoWidth || 1280, h: v.videoHeight || 720 });
    v.onloadedmetadata = end;
    v.onerror = end;
    v.preload = "metadata";
    v.src = src;
  });

/** A still that plays (muted) under the pointer. */
function Thumb(props: { clip: Clip }) {
  const c = props.clip;
  const src = clipUrl(c.path!);
  const ref = useRef<HTMLVideoElement>(null);
  if (c.format === "mp3")
    return (
      <span className="relative grid size-full place-items-center">
        {c.cover && <img src={c.cover} alt="" className="absolute inset-0 size-full object-cover opacity-40 blur-md" />}
        <Music size={34} className="relative text-white" />
      </span>
    );
  if (isImage(c)) return <img src={src} alt="" loading="lazy" className="size-full object-contain" />;
  return (
    <video
      ref={ref}
      src={`${src}#t=0.1`}
      muted
      loop
      playsInline
      preload="metadata"
      onMouseEnter={() => ref.current?.play().catch(() => {})}
      onMouseLeave={() => ref.current?.pause()}
      className="size-full object-contain"
    />
  );
}

function Viewer(props: {
  clip: Clip;
  api: ReturnType<typeof useClips>;
  onClose: () => void;
  onStep: (d: 1 | -1) => void;
  onScene: () => void;
  onOpen: () => void;
  onDelete: () => void;
  notify: (text: string) => void;
}) {
  const c = props.clip;
  const src = clipUrl(c.path!);
  const video = useRef<HTMLVideoElement>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  // cutting this clip again, or saving it in another format
  const [range, setRange] = useState<Range | null>(null);
  const [prefs, setPrefs] = useClipPrefs();
  const [st, setSt] = useState({ now: 0, duration: 0, w: 0, h: 0, paused: false });
  const loop = useRef<Range | null>(null);
  const say = (e: unknown) => props.notify(e instanceof Error ? e.message : String(e));

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const typing = (e.target as HTMLElement)?.tagName === "INPUT";
    if (typing) return;
    if (e.key === "Escape") range ? setRange(null) : props.onClose();
    else if (e.key === "ArrowLeft" && !range) props.onStep(-1);
    else if (e.key === "ArrowRight" && !range) props.onStep(1);
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const rename = async () => {
    const name = naming?.trim();
    setNaming(null);
    if (!name || name === c.name) return;
    // Windows does not rename a file that is being played
    const v = video.current;
    if (v) {
      v.removeAttribute("src");
      v.load();
      await new Promise((r) => setTimeout(r, 150));
    }
    try {
      await props.api.rename(c, name);
    } catch (e) {
      say(e);
      if (v) v.src = src;
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/85 p-5 text-white backdrop-blur-sm" onClick={props.onClose}>
      <div className="fade-in mx-auto flex h-full max-w-[1500px] gap-5 max-lg:flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-3 pb-3">
            <div className="min-w-0 flex-1">
              {naming != null ? (
                <input
                  autoFocus
                  value={naming}
                  maxLength={100}
                  onChange={(e) => setNaming(e.target.value)}
                  onBlur={rename}
                  onKeyDown={(e) => (e.key === "Enter" ? rename() : e.key === "Escape" && setNaming(null))}
                  className="w-full rounded-xl bg-white/10 px-3 py-1 text-[19px] font-medium outline-none ring-1 ring-accent/70"
                />
              ) : (
                <button onClick={() => setNaming(c.name)} title={t("Cambiar el nombre")} className="group flex max-w-full items-center gap-2 text-[19px] font-medium">
                  <span className="truncate">{c.name}</span> <Pencil size={14} className="shrink-0 opacity-40 group-hover:opacity-100" />
                </button>
              )}
              <p className="mt-0.5 truncate text-[13px] text-white/55">
                <button onClick={props.onOpen} className="hover:text-white">
                  {c.series}
                </button>{" "}
                · {epLabel(c.mediaId, c.episode)}
                {c.start != null && ` · ${preciseTime(c.start, 0)} – ${preciseTime(c.end!, 0)}`} · {formatSize(c.size)} · {new Date(c.createdAt).toLocaleDateString(locale)}
              </p>
            </div>
            <button onClick={props.onClose} title={t("Cerrar")} className="grid size-10 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20">
              <X size={18} />
            </button>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl bg-black">
            {isImage(c) ? (
              <img src={src} alt="" className="absolute inset-0 size-full object-contain" />
            ) : (
              <video
                ref={video}
                key={src}
                src={src}
                autoPlay
                controls={!range}
                loop={!range}
                poster={c.format === "mp3" ? (c.cover ?? undefined) : undefined}
                className="absolute inset-0 size-full object-contain"
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  const l = loop.current;
                  if (l && (v.currentTime >= l.end || v.currentTime < l.start - 0.3)) v.currentTime = l.start;
                  setSt((s) => ({ ...s, now: v.currentTime }));
                }}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  setSt({ now: 0, duration: v.duration, w: v.videoWidth, h: v.videoHeight, paused: v.paused });
                }}
                onPlay={() => setSt((s) => ({ ...s, paused: false }))}
                onPause={() => setSt((s) => ({ ...s, paused: true }))}
              />
            )}
            {range && prefs.format !== "mp3" && <CropFrame video={st.w ? st : null} aspect={prefs.aspect} focus={prefs.focus} />}
            {!range && (
              <>
                <Arrow side="left" onClick={() => props.onStep(-1)} />
                <Arrow side="right" onClick={() => props.onStep(1)} />
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3">
            {c.start != null && (
              <Act icon={<Play size={15} fill="currentColor" />} onClick={props.onScene}>
                {t("Ver la escena en el episodio")}
              </Act>
            )}
            {!isImage(c) && (
              <Act icon={<Scissors size={15} />} on={!!range} onClick={() => setRange(range ? null : { start: 0, end: st.duration || c.seconds })}>
                {t("Recortar o convertir")}
              </Act>
            )}
            <Act icon={<FolderSearch size={15} />} onClick={() => reveal(c.path!).catch(say)}>
              {t("Mostrar en la carpeta")}
            </Act>
            <span className="flex-1" />
            <Act icon={<Trash2 size={15} />} on={sure} onClick={() => (sure ? props.onDelete() : setSure(true))}>
              {sure ? t("Borrar para siempre") : t("Borrar")}
            </Act>
          </div>
        </div>

        {range && (
          <ClipEditor
            className="w-[380px] shrink-0 max-lg:w-full"
            prefs={prefs}
            onPrefs={setPrefs}
            range={range}
            onRange={setRange}
            now={st.now}
            duration={st.duration || null}
            video={st.w ? st : null}
            // a clip has a single track, and its subtitles are in the picture
            audios={[{ id: 1, label: "Audio" }]}
            audio={1}
            subs={null}
            subDelay={0}
            defaultName={`${c.name} (2)`}
            onSeek={(v) => {
              if (video.current) video.current.currentTime = v;
            }}
            onLoop={(r) => {
              loop.current = r;
              if (r && video.current) {
                video.current.currentTime = r.start;
                video.current.play().catch(() => {});
              }
            }}
            paused={st.paused}
            onPause={() => {
              const v = video.current;
              if (v) v.paused ? v.play().catch(() => {}) : v.pause();
            }}
            onSave={async (spec, name) => {
              await props.api.make(c, spec, name, c.path!);
              props.notify(t("Creando el clip…"));
              props.onClose();
            }}
            onClose={() => setRange(null)}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

function Arrow(props: { side: "left" | "right"; onClick: () => void }) {
  return (
    <button
      onClick={props.onClick}
      title={props.side === "left" ? t("Anterior") : t("Siguiente")}
      className={`absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 hover:bg-black/80 ${props.side === "left" ? "left-3" : "right-3"}`}
    >
      {props.side === "left" ? <ChevronLeft size={22} /> : <ChevronRight size={22} />}
    </button>
  );
}

function Act(props: { icon: ReactNode; onClick: () => void; children: ReactNode; on?: boolean }) {
  return (
    <button onClick={props.onClick} className={`flex h-10 items-center gap-2 rounded-full px-4 text-[14px] ${props.on ? "bg-accent" : "bg-white/10 hover:bg-white/20"}`}>
      {props.icon} {props.children}
    </button>
  );
}

function Pill(props: { icon: ReactNode; onClick: () => void; children: ReactNode; on?: boolean; title?: string }) {
  return (
    <button onClick={props.onClick} title={props.title} className={`flex h-11 items-center gap-2 rounded-full px-4 text-[14.5px] shadow-soft ${props.on ? "bg-accent text-white" : "bg-panel hover:text-accent"}`}>
      {props.icon} {props.children}
    </button>
  );
}

