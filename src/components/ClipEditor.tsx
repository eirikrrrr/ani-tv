// The clip editor: a panel with the stretch to cut (a zoomed timeline with
// handles, exact times, a loop to check it) and how to save it. The player
// shows it over the video, and the gallery over a finished clip.

import {
  AudioLines, Captions, ChevronDown, Crop, Film, Image as ImageIcon, Music, Pause, Play, Repeat, Scissors, Sparkles, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_CLIP, estimate, parsePrecise, preciseTime, type Aspect, type ClipFormat, type ClipPrefs, type ClipSpec,
} from "../clips";
import { formatSize } from "../sources";
import { useStored } from "../store";
import { t } from "../i18n";

export type Range = { start: number; end: number };
export type TrackOption = { id: number; label: string };

const FORMATS: { id: ClipFormat; label: string; hint: string; icon: ReactNode }[] = [
  { id: "mp4", label: "MP4", hint: t("Vídeo que se abre en cualquier sitio"), icon: <Film size={15} /> },
  { id: "webm", label: "WebM", hint: t("Vídeo más ligero, tarda más en crearse"), icon: <Film size={15} /> },
  { id: "gif", label: "GIF", hint: t("Animación sin sonido, máximo 1 minuto"), icon: <ImageIcon size={15} /> },
  { id: "webp", label: "WebP", hint: t("Como un GIF, con mejor imagen y menos peso"), icon: <Sparkles size={15} /> },
  { id: "mp3", label: "MP3", hint: t("Solo el sonido"), icon: <Music size={15} /> },
];
const ASPECTS: { label: string; value: Aspect | null }[] = [
  { label: t("Original"), value: null },
  { label: "16:9", value: [16, 9] },
  { label: "1:1", value: [1, 1] },
  { label: "4:5", value: [4, 5] },
  { label: "9:16", value: [9, 16] },
];
const HEIGHTS = [null, 1080, 720, 480];
const ANIM_HEIGHTS = [null, 240, 480, 720];
const SIZES = [null, 8, 10, 25, 50];
const SPEEDS = [0.25, 0.5, 1, 1.5, 2];
export const MIN_CLIP = 0.2;
const MAX_CLIP = 30 * 60;
const sameAspect = (a: Aspect | null, b: Aspect | null) => a?.join() === b?.join();
const isAnim = (f: ClipFormat) => f === "gif" || f === "webp";

export const clampRange = (r: Range, duration: number | null): Range => {
  const max = duration ?? Infinity;
  const start = Math.max(0, Math.min(r.start, max - MIN_CLIP));
  return { start, end: Math.min(max, Math.max(start + MIN_CLIP, Math.min(r.end, start + MAX_CLIP))) };
};

/** The spec for a stretch, from the remembered choices. */
export function specFrom(p: ClipPrefs, r: Range, audio: number | null, subs: number | null, subDelay: number): ClipSpec {
  const { sound, withSubs, ...rest } = p;
  return {
    ...rest,
    ...r,
    audio: (sound || p.format === "mp3") && !isAnim(p.format) ? audio : null,
    subs: withSubs && p.format !== "mp3" ? subs : null,
    subDelay,
    aspect: p.format === "mp3" ? null : p.aspect,
  };
}
export const useClipPrefs = () => {
  const [p, set] = useStored<ClipPrefs>("clipPrefs", DEFAULT_CLIP);
  return [useMemo(() => ({ ...DEFAULT_CLIP, ...p }), [p]), set] as const;
};

export function ClipEditor(props: {
  prefs: ClipPrefs;
  onPrefs: (p: ClipPrefs) => void;
  range: Range;
  onRange: (r: Range) => void;
  now: number | null;
  duration: number | null;
  video: { w: number; h: number } | null;
  audios: TrackOption[];
  /** the ones playing now */
  audio: number | null;
  subs: number | null;
  subDelay: number;
  defaultName: string;
  /** move the video (dragging a handle shows that frame) */
  onSeek: (t: number) => void;
  /** loop the stretch; null = stop */
  onLoop: (r: Range | null) => void;
  paused: boolean;
  onPause: () => void;
  onSave: (spec: ClipSpec, name: string) => Promise<void>;
  onClose: () => void;
  className?: string;
  children?: ReactNode;
}) {
  const { prefs: p, range } = props;
  const set = (x: Partial<ClipPrefs>) => props.onPrefs({ ...p, ...x });
  const [looping, setLooping] = useState(false);
  const [name, setName] = useState("");
  const [audio, setAudio] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const anim = isAnim(p.format);
  const picture = p.format !== "mp3";
  const track = audio ?? props.audio;
  const spec = specFrom(p, range, track, props.subs, props.subDelay);
  const length = range.end - range.start;
  const result = length / p.speed;
  const tooLong = anim && result > 60;
  const noSound = p.format === "mp3" && track == null;

  const change = (r: Range, show?: number) => {
    const c = clampRange(r, props.duration);
    props.onRange(c);
    if (looping) props.onLoop(c);
    else if (show != null) props.onSeek(Math.min(Math.max(show, c.start), c.end));
  };
  const loop = (on: boolean) => {
    setLooping(on);
    props.onLoop(on ? range : null);
  };
  const stopLoop = useRef(props.onLoop);
  stopLoop.current = props.onLoop;
  useEffect(() => () => stopLoop.current(null), []);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await props.onSave(spec, name.trim() || props.defaultName);
      setName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`flex flex-col overflow-hidden rounded-3xl bg-neutral-950/85 text-white shadow-[0_24px_60px_rgb(0_0_0/0.55)] ring-1 ring-white/10 backdrop-blur-xl ${props.className ?? ""}`}
    >
      <header className="flex items-center gap-2 border-b border-white/10 px-5 py-3.5">
        <Scissors size={17} className="text-accent" />
        <h3 className="flex-1 text-[15.5px] font-semibold">{t("Crear clip")}</h3>
        <button onClick={props.onClose} title={t("Cerrar")} className="grid size-8 place-items-center rounded-full hover:bg-white/10">
          <X size={16} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <Timeline range={range} now={props.now} duration={props.duration} onChange={change} onSeek={props.onSeek} />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Edge label={t("Inicio (I)")} value={range.start} onChange={(v) => change({ start: v, end: Math.max(range.end, v + MIN_CLIP) }, v)} now={props.now} />
          <Edge label={t("Final (O)")} value={range.end} onChange={(v) => change({ start: Math.min(range.start, v - MIN_CLIP), end: v }, v)} now={props.now} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <button onClick={props.onPause} title={props.paused ? t("Reproducir (espacio)") : t("Pausa (espacio)")} className="grid size-9 place-items-center rounded-full bg-white/10 hover:bg-white/20">
            {props.paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
          </button>
          <button
            onClick={() => loop(!looping)}
            className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] ${looping ? "bg-accent" : "bg-white/10 hover:bg-white/20"}`}
          >
            <Repeat size={14} /> {looping ? t("Parar la prueba") : t("Probar en bucle")}
          </button>
          {props.now != null &&
            [15, 30, 60].map((n) => (
              <button
                key={n}
                onClick={() => change({ start: props.now! - n, end: props.now! })}
                title={t("Los últimos {n} segundos", { n })}
                className="h-9 rounded-full bg-white/10 px-3 text-[13px] tabular-nums hover:bg-white/20"
              >
                −{n} s
              </button>
            ))}
        </div>

        <Label>{t("Formato")}</Label>
        <Chips items={FORMATS.map((f) => ({ key: f.id, label: f.label, icon: f.icon, title: f.hint, on: p.format === f.id, pick: () => set({ format: f.id, height: isAnim(f.id) !== anim ? null : p.height }) }))} />
        <p className="mt-1.5 text-[12px] text-white/45">{FORMATS.find((f) => f.id === p.format)?.hint}</p>

        {picture && (
          <>
            <Label icon={<Crop size={13} />}>{t("Encuadre")}</Label>
            <Chips
              items={ASPECTS.map((a) => ({
                key: a.label,
                label: a.label,
                icon: a.value && <span className="block rounded-[2px] border-[1.5px] border-current" style={{ width: Math.min(14, 14 * (a.value[0] / a.value[1])), height: Math.min(14, 14 * (a.value[1] / a.value[0])) }} />,
                on: sameAspect(p.aspect, a.value),
                pick: () => set({ aspect: a.value }),
              }))}
            />
            {p.aspect && (
              <label className="mt-2 flex items-center gap-3 text-[12.5px] text-white/60">
                {t("Posición")}
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(p.focus * 100)}
                  onChange={(e) => set({ focus: Number(e.target.value) / 100 })}
                  className="player-range flex-1"
                  style={{ ["--fill" as string]: `${p.focus * 100}%` }}
                />
                <button onClick={() => set({ focus: 0.5 })} className="hover:text-white">
                  {t("Centrar")}
                </button>
              </label>
            )}
          </>
        )}

        <div className="mt-4 flex flex-col gap-1.5">
          {props.subs != null && picture && <Check icon={<Captions size={15} />} on={p.withSubs} onClick={() => set({ withSubs: !p.withSubs })} label={t("Incluir los subtítulos que ves")} />}
          {props.audio != null && picture && !anim && <Check icon={<AudioLines size={15} />} on={p.sound} onClick={() => set({ sound: !p.sound })} label={t("Con sonido")} />}
        </div>

        <button onClick={() => setMore((v) => !v)} className="mt-3 flex items-center gap-1.5 text-[13px] text-white/65 hover:text-white">
          <ChevronDown size={15} className={`transition-transform ${more ? "rotate-180" : ""}`} /> {t("Más opciones")}
        </button>
        {more && (
          <div className="fade-in">
            {picture && (
              <>
                <Label>{t("Tamaño de la imagen")}</Label>
                <Chips items={(anim ? ANIM_HEIGHTS : HEIGHTS).map((h) => ({ key: String(h), label: h == null ? (anim ? "360p" : t("Original")) : `${h}p`, on: p.height === h, pick: () => set({ height: h }) }))} />
              </>
            )}
            <Label>{t("Calidad")}</Label>
            <Chips
              items={([1, 2, 3] as const).map((q) => ({ key: String(q), label: [t("Ligera"), t("Buena"), t("Máxima")][q - 1], on: p.quality === q && (anim || p.maxMb == null), pick: () => set({ quality: q, maxMb: null }) }))}
            />
            {!anim && (
              <>
                <Label>{t("Que no pase de")}</Label>
                <Chips items={SIZES.map((m) => ({ key: String(m), label: m == null ? t("Sin límite") : `${m} MB`, on: p.maxMb === m, pick: () => set({ maxMb: m }) }))} />
                <p className="mt-1.5 text-[12px] text-white/45">{t("Útil para Discord, WhatsApp o el correo: ajusta la calidad al tamaño.")}</p>
              </>
            )}
            <Label>{t("Velocidad")}</Label>
            <Chips items={SPEEDS.map((v) => ({ key: String(v), label: `${v}×`, on: p.speed === v, pick: () => set({ speed: v }) }))} />
            {props.audios.length > 1 && !anim && (p.sound || !picture) && (
              <>
                <Label>{t("Pista de audio")}</Label>
                <Chips items={props.audios.map((a) => ({ key: String(a.id), label: a.label, on: track === a.id, pick: () => setAudio(a.id) }))} />
              </>
            )}
            <div className="mt-4">
              <Check on={p.fade} onClick={() => set({ fade: !p.fade })} label={t("Fundido al empezar y al terminar")} />
            </div>
          </div>
        )}
        {props.children}
      </div>

      <footer className="border-t border-white/10 p-4">
        {(error || tooLong || noSound) && (
          <p className="mb-2 text-[12.5px] text-amber-400">
            {error ?? (tooLong ? t("Un GIF o WebP no puede durar más de 1 minuto") : t("Este vídeo no tiene sonido"))}
          </p>
        )}
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !busy) save();
              else if (e.key === "Escape") (e.target as HTMLInputElement).blur();
            }}
            maxLength={100}
            placeholder={props.defaultName}
            aria-label={t("Nombre del clip")}
            className="h-10 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-[13.5px] outline-none placeholder:text-white/35 focus:ring-1 focus:ring-accent/70"
          />
          <button onClick={save} disabled={busy || tooLong || noSound} className="h-10 shrink-0 rounded-full bg-accent px-5 text-[14px] font-medium disabled:opacity-40">
            {t("Guardar clip")}
          </button>
        </div>
        <p className="mt-2 text-center text-[12px] text-white/45 tabular-nums">
          {preciseTime(result)} · ≈ {formatSize(estimate(spec, props.video))}
        </p>
      </footer>
    </aside>
  );
}

/** The stretch and its surroundings, with a handle at each end. */
function Timeline(props: { range: Range; now: number | null; duration: number | null; onChange: (r: Range, show?: number) => void; onSeek: (t: number) => void }) {
  const { range } = props;
  const ref = useRef<HTMLDivElement>(null);
  // the window does not move while dragging
  const fit = (r: Range): Range => {
    const pad = Math.max(4, (r.end - r.start) * 0.4);
    return { start: Math.max(0, r.start - pad), end: Math.min(props.duration ?? Infinity, r.end + pad) };
  };
  const [drag, setDrag] = useState<null | { what: "start" | "end" | "move"; view: Range; grab: number; from: Range }>(null);
  const view = drag?.view ?? fit(range);
  const span = Math.max(0.1, view.end - view.start);
  const pct = (v: number) => `${Math.min(100, Math.max(0, ((v - view.start) / span) * 100))}%`;
  const at = (x: number) => {
    const r = ref.current!.getBoundingClientRect();
    return view.start + (Math.min(1, Math.max(0, (x - r.left) / r.width)) * span);
  };
  const begin = (what: "start" | "end" | "move") => (e: React.PointerEvent) => {
    e.stopPropagation();
    ref.current!.setPointerCapture(e.pointerId);
    setDrag({ what, view, grab: at(e.clientX), from: range });
  };
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11.5px] text-white/45 tabular-nums">
        <span>{preciseTime(view.start, 0)}</span>
        <span className="font-semibold text-white">{t("{time} seleccionados", { time: preciseTime(range.end - range.start) })}</span>
        <span>{preciseTime(view.end, 0)}</span>
      </div>
      <div
        ref={ref}
        className="relative h-14 cursor-pointer touch-none overflow-hidden rounded-xl bg-white/[0.07] select-none"
        onPointerDown={(e) => props.onSeek(at(e.clientX))}
        onPointerMove={(e) => {
          if (!drag) return;
          const v = at(e.clientX);
          if (drag.what === "start") props.onChange({ start: Math.min(v, range.end - MIN_CLIP), end: range.end }, v);
          else if (drag.what === "end") props.onChange({ start: range.start, end: Math.max(v, range.start + MIN_CLIP) }, v);
          else {
            const len = drag.from.end - drag.from.start;
            const start = Math.max(0, Math.min(drag.from.start + v - drag.grab, (props.duration ?? Infinity) - len));
            props.onChange({ start, end: start + len }, start);
          }
        }}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
      >
        <div className="absolute inset-0 bg-[repeating-linear-gradient(90deg,rgb(255_255_255/0.09)_0_1px,transparent_1px_10%)]" />
        <div className="absolute inset-y-0 border-y-2 border-accent bg-accent/25" style={{ left: pct(range.start), right: `calc(100% - ${pct(range.end)})` }} />
        <button
          onPointerDown={begin("move")}
          title={t("Arrastra para mover el tramo entero")}
          className="absolute top-1/2 h-5 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full bg-accent px-2.5 text-[9px] tracking-[2px] active:cursor-grabbing"
          style={{ left: pct((range.start + range.end) / 2) }}
        >
          •••
        </button>
        {(["start", "end"] as const).map((k) => (
          <button
            key={k}
            onPointerDown={begin(k)}
            aria-label={k === "start" ? t("Inicio (I)") : t("Final (O)")}
            className={`absolute inset-y-0 grid w-3.5 cursor-ew-resize place-items-center bg-accent ${k === "start" ? "rounded-l-lg" : "-translate-x-full rounded-r-lg"}`}
            style={{ left: pct(range[k]) }}
          >
            <span className="h-5 w-0.5 rounded bg-white/90" />
          </button>
        ))}
        {props.now != null && props.now >= view.start && props.now <= view.end && (
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_6px_rgb(0_0_0/0.8)]" style={{ left: pct(props.now) }} />
        )}
      </div>
    </div>
  );
}

/** One end of the stretch: typed, nudged, or taken from the video. */
function Edge(props: { label: string; value: number; onChange: (v: number) => void; now: number | null }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const v = text == null ? null : parsePrecise(text);
    if (v != null) props.onChange(v);
    setText(null);
  };
  return (
    <div className="rounded-2xl bg-white/[0.06] p-2.5">
      <div className="flex items-center justify-between text-[11.5px] text-white/50">
        {props.label}
        <button disabled={props.now == null} onClick={() => props.now != null && props.onChange(props.now)} className="rounded-full bg-white/10 px-2 py-0.5 text-white/85 hover:bg-accent disabled:opacity-40">
          {t("Aquí")}
        </button>
      </div>
      <input
        value={text ?? preciseTime(props.value)}
        onFocus={(e) => {
          setText(preciseTime(props.value));
          e.target.select();
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && (e.target as HTMLInputElement).blur()}
        aria-label={props.label}
        className="my-1 w-full bg-transparent text-center text-[18px] font-semibold tabular-nums outline-none"
      />
      <div className="grid grid-cols-4 gap-1">
        {[-1, -0.1, 0.1, 1].map((d) => (
          <button key={d} onClick={() => props.onChange(Math.max(0, props.value + d))} className="h-7 rounded-lg bg-white/[0.07] text-[11.5px] tabular-nums hover:bg-white/20">
            {d > 0 ? "+" : "−"}
            {Math.abs(d)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Label(props: { children: ReactNode; icon?: ReactNode }) {
  return (
    <p className="mt-4 mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-white/55">
      {props.icon}
      {props.children}
    </p>
  );
}

function Chips(props: { items: { key: string; label: string; icon?: ReactNode; title?: string; on: boolean; pick: () => void }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {props.items.map((i) => (
        <button
          key={i.key}
          onClick={i.pick}
          title={i.title}
          aria-pressed={i.on}
          className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] ${i.on ? "bg-accent text-white" : "bg-white/[0.08] text-white/80 hover:bg-white/20"}`}
        >
          {i.icon}
          {i.label}
        </button>
      ))}
    </div>
  );
}

function Check(props: { on: boolean; onClick: () => void; label: string; icon?: ReactNode }) {
  return (
    <button onClick={props.onClick} role="switch" aria-checked={props.on} className="flex w-full items-center gap-2.5 py-1 text-left text-[13.5px] text-white/85">
      {props.icon}
      <span className="flex-1">{props.label}</span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${props.on ? "bg-accent" : "bg-white/20"}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-[left] ${props.on ? "left-[18px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

/** Darkens what the crop leaves out. Covers its parent, where a video of
 *  `video` size is shown whole and centred. */
export function CropFrame(props: { video: { w: number; h: number } | null; aspect: Aspect | null; focus: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  let frame: ReactNode = null;
  if (box && props.video && props.aspect && props.video.w > 0 && props.video.h > 0) {
    const k = Math.min(box.w / props.video.w, box.h / props.video.h);
    const [vw, vh] = [props.video.w * k, props.video.h * k];
    const a = props.aspect[0] / props.aspect[1];
    const [w, h] = [Math.min(vw, vh * a), Math.min(vh, vw / a)];
    frame = (
      <div
        className="absolute rounded-sm ring-2 ring-white/90 shadow-[0_0_0_200vmax_rgb(0_0_0/0.62)]"
        style={{ width: w, height: h, left: (box.w - vw) / 2 + (vw - w) * props.focus, top: (box.h - vh) / 2 + (vh - h) * props.focus }}
      />
    );
  }
  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 overflow-hidden">
      {frame}
    </div>
  );
}
