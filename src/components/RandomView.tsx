// "Aleatorio": an arcade screen inside the app. Choose how many cards (1–5)
// and some filters, press COMENZAR and the cards flip to reveal random titles;
// their names land like a slot machine and the effects depend on how
// special each pick is (random.ts). Below: a pixel night city with the time.
// Pixel-art effects: PVFX Foundry (CC0). Fighters at the bottom: to come.

import "@fontsource/dotgothic16/400.css";
import { Check, ChevronDown, Dices, Info, ListPlus, Play, RotateCcw, Star } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { formatLabel, genreLabel, type Media, type RandomFilters } from "../anilist";
import { browse, genresOf, SECTIONS, type Section } from "../catalog";
import { kindOf } from "../episodes";
import { DEFAULT_FILTERS, history, rarityOf, RARITY_LABEL, remember, roll, type Pull, type Rarity } from "../random";
import { useStored } from "../store";
import { Fx, preloadFx } from "./Fx";
import { Clock, NightScene } from "./NightScene";
import { Reel } from "./Reel";
import { t, tErr } from "../i18n";

type Phase = "idle" | "rolling" | "reveal" | "result" | "empty" | "error";
type Saved = Omit<RandomFilters, "exclude"> & { unseen: boolean; count: number; section: Section };
/** The first line of the title, over "ALEATORIO". */
const HEADING: Record<Section, string> = { all: t("TODO"), movie: t("CINE"), series: t("SERIES"), anime: "ANIME" };

const DECADES = [1980, 1990, 2000, 2010, 2020];
const FORMATS: [string, string[]][] = [
  [t("Series"), ["TV", "TV_SHORT"]],
  [t("Películas"), ["MOVIE"]],
  [t("OVA / ONA"), ["OVA", "ONA", "SPECIAL"]],
];
const SCORES = [60, 70, 80];
const NO_FILTERS: Saved = { ...DEFAULT_FILTERS, unseen: false, finished: false, count: 5, section: "anime" };
/** The filters that make sense for a section (the others are dropped). */
const filtersFor = (f: Saved, section: Section): Saved => ({
  ...f,
  section,
  genres: f.genres.filter((g) => genresOf(section).includes(g)),
  formats: section === "anime" ? f.formats : [],
  ...(section === "movie" ? { length: null, airing: false, finished: false } : {}),
});
/** Arcade texts (DotGothic16 has accents, Ñ and ¡¿, and Japanese). */
const px = (s: string) => s;
/** Up to `n` characters, cut at a word when possible, with "…". */
const short = (s: string, n: number) => (s.length <= n ? s : `${(s.slice(0, n).match(/^(.*\S)\s/)?.[1] ?? s.slice(0, n - 1)).trim()}…`);
const SCENE = 230;

/** Rolls allowed per minute (each one asks AniList a few pages). */
const ROLLS_PER_MIN = 3;
const ROLLS = "atv.randomRolls";
function recentRolls(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(ROLLS) ?? "[]");
    return Array.isArray(v) ? v.filter((x: number) => Date.now() - x < 60_000) : [];
  } catch {
    return [];
  }
}
/** Seconds until the next roll is allowed (0 = now). */
function lockLeft(): number {
  const r = recentRolls();
  return r.length < ROLLS_PER_MIN ? 0 : Math.ceil((60_000 - (Date.now() - r[0])) / 1000);
}
function takeRoll() {
  try {
    localStorage.setItem(ROLLS, JSON.stringify([...recentRolls(), Date.now()]));
  } catch {
    /* storage unavailable: no limit */
  }
}

/** A pixel padlock. */
function PixelLock() {
  return (
    <svg viewBox="0 0 12 14" width="26" height="30" shapeRendering="crispEdges" aria-hidden className="shrink-0">
      <path d="M3 1h6v1h1v4H9V2H3v4H2V2h1z" fill="#c9bcff" />
      <rect x="1" y="6" width="10" height="7" fill="#ffd23f" />
      <rect x="1" y="12" width="10" height="1" fill="#c99a1e" />
      <rect x="5" y="8" width="2" height="3" fill="#5a3a0a" />
    </svg>
  );
}

preloadFx(["magic-motes", "power-up-aura", "magic-circle", "star-burst-pickup", "shockwave-ring", "lightning-strike", "firework-burst", "divine-beam", "holy-nova", "halo-crown", "blessed", "treasure-glint"]);

export function RandomView(props: {
  /** series already watched or saved (for "only new to me") */
  seenIds: number[];
  onWatch: (m: Media) => void;
  onOpen: (id: number) => void;
  onMenu: (m: Media, at: { x: number; y: number }) => void;
  /** screenshots / demos: start a roll at once */
  demo?: { count: number; rarity: Rarity | null } | null;
}) {
  const [stored, setStored] = useStored<Saved>("randomFilters", NO_FILTERS);
  const f: Saved = { ...NO_FILTERS, ...stored, ...(props.demo ? { count: props.demo.count } : {}) };
  const set = (p: Partial<Saved>) => setStored({ ...f, ...p });
  const [phase, setPhase] = useState<Phase>("idle");
  const [cards, setCards] = useState<Media[]>([]);
  const [flipped, setFlipped] = useState(0);
  const [picked, setPicked] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pulls, setPulls] = useState<Pull[]>(history);
  const [flash, setFlash] = useState(0);
  const [titleSpin, setTitleSpin] = useState(0);
  // real names for the reels while they spin
  const [names, setNames] = useState<string[]>(() => history().map((p) => short(p.title.toUpperCase(), 34)));
  useEffect(() => {
    let stale = false;
    browse(f.section, "popular", 50).then(
      (ms) => !stale && setNames(ms.map((m) => short(m.title.toUpperCase(), 34))),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [f.section]);
  // a few rolls a minute (AniList answers 30 requests a minute); past that
  // the button shows a padlock and the time until the next roll
  const [lockedFor, setLockedFor] = useState(() => lockLeft());
  useEffect(() => {
    if (lockedFor <= 0) return;
    const timer = setInterval(() => setLockedFor(lockLeft()), 1000);
    return () => clearInterval(timer);
  }, [lockedFor > 0]);
  /** each roll's id: a late answer of an old roll is ignored */
  const rollId = useRef(0);
  const timers = useRef<number[]>([]);
  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const rarity = (m: Media): Rarity => props.demo?.rarity ?? rarityOf(m);
  const busy = phase === "rolling" || phase === "reveal";
  const count = Math.min(5, Math.max(1, f.count));

  const start = () => {
    if (busy) return;
    if (!props.demo) {
      if (lockLeft() > 0) {
        setLockedFor(lockLeft());
        return;
      }
      takeRoll();
      setLockedFor(lockLeft());
    }
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setError(null);
    setCards([]);
    setFlipped(0);
    setPicked(0);
    setPhase("rolling");
    setTitleSpin((x) => x + 1);
    const filters: RandomFilters = { ...f, exclude: f.unseen ? props.seenIds : [] };
    const t0 = Date.now();
    const id = ++rollId.current;
    roll(f.section, filters, count).then(
      async (ms) => {
        // the cards keep spinning until their covers can be shown
        await coversReady(ms);
        if (id !== rollId.current) return;
        later(Math.max(0, 1700 - (Date.now() - t0)), () => {
          if (ms.length === 0) {
            setPhase("empty");
            return;
          }
          remember(ms);
          setPulls(history());
          setCards(ms);
          setPhase("reveal");
          ms.forEach((m, i) =>
            later(250 + i * 480, () => {
              setFlipped(i + 1);
              if (rarity(m) === 5) setFlash((x) => x + 1);
            }),
          );
          later(250 + (ms.length - 1) * 480 + 1600, () => setPhase("result"));
        });
      },
      (e: Error) => {
        if (id !== rollId.current) return;
        setError(tErr(e.message));
        setPhase("error");
      },
    );
  };

  useEffect(() => {
    if (props.demo) later(600, start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = cards[picked] ?? null;
  const gems = pulls.filter((p) => p.rarity === 5).length;
  const slots = Array.from({ length: phase === "reveal" || phase === "result" ? cards.length : count }, (_, i) => cards[i] ?? null);

  return (
    <div className="fade-in flex flex-col gap-5">
      <section className="arcade2 relative overflow-hidden rounded-[22px] text-white shadow-soft" style={{ paddingBottom: SCENE - 40 }}>
        <NightScene height={SCENE} />
        <Fx name="magic-motes" scale={4} className="absolute top-24 left-[30%] opacity-40" />
        {flash > 0 && <div key={flash} className="crt-flash absolute inset-0 z-40" />}

        {/* ---- header: title, number of cards, filters ---- */}
        <header className="relative z-10 flex flex-wrap items-start gap-5 p-6 pb-2">
          <div className="min-w-[260px] flex-1">
            <h1 className="font-pixel leading-[1.05]">
              <span className="block text-[48px] text-[#f1ecff] drop-shadow-[3px_3px_0_#000]">{px(HEADING[f.section])}</span>
              <span className="arcade2-title block text-[48px]">
                <Reel key={titleSpin} text={px(t("ALEATORIO"))} delay={titleSpin ? 900 : 200} stagger={70} />
              </span>
            </h1>
            <p className="font-pixel mt-3 flex items-center gap-2 text-[16px] leading-4 tracking-wider text-[#b9b0e8]">
              {px(t("PULSA Y DESCUBRE QUÉ VER"))} <span className="text-[#e5162a]">◆</span>
            </p>
            <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label={t("Qué buscar")}>
              {SECTIONS.map((s) => (
                <button
                  key={s.id}
                  role="radio"
                  aria-checked={f.section === s.id}
                  disabled={busy}
                  onClick={() => setStored(filtersFor(f, s.id))}
                  className={`count-btn kind-btn font-pixel ${f.section === s.id ? "count-on" : ""}`}
                >
                  {px(s.label.toUpperCase())}
                </button>
              ))}
            </div>
            <p className="font-pixel mt-3 flex gap-4 text-[16px] text-white/60">
              <span>
                {px(t("TIRADAS"))} <b className="text-[#7cf7ff]">{pulls.length}</b>
              </span>
              <span>
                {px(t("JOYAS"))} <b className="text-[#ffd23f]">{gems}</b>
              </span>
            </p>
          </div>

          <div className="dash-panel p-4">
            <p className="font-pixel mb-3 text-[16px] tracking-wider text-[#d9d2ff]">{px(t("Nº DE CARTAS:"))}</p>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} disabled={busy} onClick={() => set({ count: n })} className={`count-btn font-pixel ${count === n ? "count-on" : ""}`}>
                  {n}
                </button>
              ))}
            </div>
          </div>

          <Filters f={f} set={set} disabled={busy} onClear={() => setStored({ ...NO_FILTERS, count: f.count, section: f.section })} />
        </header>

        {/* ---- the cards ---- */}
        <div className="relative z-10 grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-6 pt-4">
          {/* the time, level with the cards */}
          <Clock className="justify-self-center max-xl:hidden" />
          <div className={`flex justify-center gap-4 ${phase === "rolling" ? "cards-rolling" : ""}`}>
          {slots.map((m, i) => (
            <div key={i} className="flex w-[160px] flex-col items-center gap-7" style={{ "--i": i } as CSSProperties}>
              <p className="font-pixel relative z-30 flex h-[44px] items-end justify-center overflow-hidden text-center text-[16px] leading-[20px] text-[#e9e4ff]">
                {m && flipped > i ? (
                  <Reel text={short(m.title.toUpperCase(), 34)} delay={150} stagger={28} className="line-clamp-2" pool={names} />
                ) : phase === "rolling" || (phase === "reveal" && flipped <= i) ? (
                  <Reel text="" spinning length={9} pool={names} />
                ) : (
                  <span className="text-white/35">? ? ?</span>
                )}
              </p>
              <Card media={m} rarity={m ? rarity(m) : 3} open={!!m && flipped > i} selected={phase === "result" && cards.length > 1 && picked === i} onClick={() => m && setPicked(i)} rolling={phase === "rolling"} index={i} />
            </div>
          ))}
          </div>
          <span aria-hidden />
        </div>

        {/* messages */}
        {phase === "empty" && (
          <p className="font-pixel relative z-10 mx-auto mt-4 w-[80%] text-center text-[16px] leading-5 text-[#ff8fb1]">{px(t("NADA CON ESOS FILTROS. ¡QUITA ALGUNO!"))}</p>
        )}
        {phase === "error" && <p className="relative z-10 mx-auto mt-4 w-[80%] text-center text-[14px] text-amber-300">{error}</p>}


        {/* ---- the big button ---- */}
        <div className="relative z-20 mt-10 flex justify-center">
          {phase === "rolling" && <Fx name="magic-circle" scale={5} loop className="absolute top-[45%] left-1/2 -z-10 -translate-x-1/2 opacity-90" />}
          <button
            onClick={start}
            disabled={busy || lockedFor > 0}
            className={`gen-btn font-pixel ${lockedFor > 0 ? "gen-locked" : ""}`}
            title={lockedFor > 0 ? t("Límite de {n} tiradas por minuto", { n: ROLLS_PER_MIN }) : undefined}
          >
            {lockedFor > 0 ? (
              <span>
                <PixelLock />
                {`${Math.floor(lockedFor / 60)}:${String(lockedFor % 60).padStart(2, "0")}`}
              </span>
            ) : (
              <span>
                <i className="gen-arrows">{">>"}</i>
                <Dices size={26} />
                {px(t("COMENZAR"))}
                <i className="gen-arrows">{"<<"}</i>
              </span>
            )}
          </button>
        </div>
      </section>

      {/* ---- the result ---- */}
      {phase === "result" && current && (
        <section className="fade-in flex gap-5 rounded-[28px] bg-panel p-5 shadow-soft max-sm:flex-col">
          <img src={current.cover} alt="" className="h-[180px] w-[124px] shrink-0 rounded-2xl object-cover" />
          <div className="min-w-0 flex-1">
            <p className={`rarity-text-${rarity(current)} flex items-center gap-2`}>
              <span className="text-[17px] tracking-[0.15em]">{"★".repeat(rarity(current))}</span>
              <span className="font-pixel text-[16px]">{px(RARITY_LABEL[rarity(current)].toUpperCase())}</span>
            </p>
            <h2 className="mt-2 text-[24px] leading-tight font-semibold">{current.title}</h2>
            <p className="mt-1 text-[14.5px] text-muted">
              {[current.year, formatLabel(current.format), current.episodes && kindOf(current.id) !== "movie" ? t("{n} episodios", { n: current.episodes }) : null].filter(Boolean).join(" · ")}
              {current.score != null && (
                <span className="ml-2 inline-flex items-center gap-1">
                  <Star size={13} className="text-amber-400" fill="currentColor" /> {(current.score / 10).toFixed(1)}
                </span>
              )}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {current.genres.slice(0, 5).map((g) => (
                <span key={g} className="rounded-full bg-panel-2 px-2.5 py-0.5 text-[12.5px]">
                  {genreLabel(g)}
                </span>
              ))}
            </div>
            <p className="mt-3 line-clamp-3 text-[14px] text-muted">{current.description}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={() => props.onWatch(current)} className="flex h-11 items-center gap-2 rounded-full bg-accent px-5 font-medium text-white">
                <Play size={16} fill="currentColor" /> {t("Ver")}
              </button>
              <button onClick={() => props.onOpen(current.id)} className="flex h-11 items-center gap-2 rounded-full bg-panel-2 px-5 hover:text-accent">
                <Info size={16} /> {t("Ficha")}
              </button>
              <button onClick={(e) => props.onMenu(current, { x: e.clientX, y: e.clientY })} className="flex h-11 items-center gap-2 rounded-full bg-panel-2 px-5 hover:text-accent">
                <ListPlus size={16} /> {t("Añadir a lista")}
              </button>
              <button onClick={start} className="flex h-11 items-center gap-2 rounded-full bg-panel-2 px-5 hover:text-accent">
                <RotateCcw size={16} /> {t("Otra tirada")}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ---- history ---- */}
      {pulls.length > 0 && (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-[17px] font-medium">
            <Dices size={18} className="text-accent" /> {t("Mis tiradas")}
          </h2>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-2">
            {pulls.slice(0, 24).map((p) => (
              <button key={`${p.id}-${p.at}`} onClick={() => props.onOpen(p.id)} title={p.title} className={`pull-thumb rarity-${p.rarity} shrink-0`}>
                <img src={p.cover} alt="" className="h-[105px] w-[72px] object-cover" />
              </button>
            ))}
          </div>
        </section>
      )}

    </div>
  );
}

/** Genre / era / status / more: rows with a check (on when something is
 *  chosen; click to clear) and a menu with the options. */
function Filters(props: { f: Saved; set: (p: Partial<Saved>) => void; disabled: boolean; onClear: () => void }) {
  const { f, set } = props;
  const [open, setOpen] = useState<null | "genre" | "era" | "status" | "more">(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const rows: { id: "genre" | "era" | "status" | "more"; label: string; value: string; on: boolean; clear: () => void }[] = [
    {
      id: "genre",
      label: t("Género"),
      value: f.genres.length ? f.genres.map(genreLabel).join(", ") : t("opcional"),
      on: f.genres.length > 0,
      clear: () => set({ genres: [] }),
    },
    { id: "era", label: t("Época"), value: f.decade != null ? `'${String(f.decade).slice(2)}s` : t("opcional"), on: f.decade != null, clear: () => set({ decade: null }) },
    {
      id: "status",
      label: t("Estado"),
      value: f.airing ? t("En emisión") : f.finished ? t("Finalizado") : t("opcional"),
      on: f.airing || !!f.finished,
      clear: () => set({ airing: false, finished: false }),
    },
    {
      id: "more",
      label: t("Más"),
      value: [f.formats.length ? t("formato") : "", f.length ? t("duración") : "", f.minScore ? `★${f.minScore / 10}+` : "", f.unseen ? t("nuevo") : ""].filter(Boolean).join(", ") || t("opcional"),
      on: f.formats.length > 0 || !!f.length || !!f.minScore || f.unseen,
      clear: () => set({ formats: [], length: null, minScore: null, unseen: false }),
    },
  ];
  const shown = f.section === "movie" ? rows.filter((r) => r.id !== "status") : rows;
  return (
    <div className="dash-panel flex w-[330px] max-w-full flex-col gap-1 p-3">
      {shown.map((r) => (
        <div key={r.id} className="flex items-center gap-2">
          <button
            disabled={props.disabled}
            onClick={r.on ? r.clear : (e) => (setAt({ x: e.currentTarget.getBoundingClientRect().left, y: e.currentTarget.getBoundingClientRect().bottom + 6 }), setOpen(r.id))}
            className={`px-check ${r.on ? "px-check-on" : ""}`}
            title={r.on ? t("Quitar") : r.label}
          >
            {r.on && <Check size={12} strokeWidth={4} />}
          </button>
          <button
            disabled={props.disabled}
            onClick={(e) => {
              const b = e.currentTarget.getBoundingClientRect();
              setAt({ x: b.left, y: b.bottom + 6 });
              setOpen(open === r.id ? null : r.id);
            }}
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded px-2 text-left hover:bg-white/5"
          >
            <span className="font-pixel shrink-0 text-[16px] tracking-wider text-[#d9d2ff]">{px(r.label.toUpperCase())}</span>
            <span className={`min-w-0 flex-1 truncate text-[12.5px] ${r.on ? "text-white" : "text-white/40"}`}>({r.value})</span>
            <ChevronDown size={15} className="shrink-0 text-white/60" />
          </button>
        </div>
      ))}
      {open && at && (
        <Popover at={at} onClose={() => setOpen(null)}>
          {open === "genre" &&
            genresOf(f.section).map((g) => (
              <Opt key={g} on={f.genres.includes(g)} onClick={() => set({ genres: f.genres.includes(g) ? f.genres.filter((x) => x !== g) : [...f.genres, g] })}>
                {genreLabel(g)}
              </Opt>
            ))}
          {open === "era" &&
            DECADES.map((d) => (
              <Opt key={d} on={f.decade === d} onClick={() => (set({ decade: f.decade === d ? null : d }), setOpen(null))}>
                {t("Años {d}", { d: `${d}` })}
              </Opt>
            ))}
          {open === "status" && (
            <>
              <Opt on={f.airing} onClick={() => (set({ airing: !f.airing, finished: false }), setOpen(null))}>
                {t("En emisión")}
              </Opt>
              <Opt on={!!f.finished} onClick={() => (set({ finished: !f.finished, airing: false }), setOpen(null))}>
                {t("Finalizado")}
              </Opt>
            </>
          )}
          {open === "more" && (
            <>
              {f.section === "anime" && <p className="font-pixel px-3 pt-2 pb-1 text-[16px] text-[#7cf7ff]">{px(t("FORMATO"))}</p>}
              {f.section === "anime" && FORMATS.map(([label, list]) => {
                const on = list.every((x) => f.formats.includes(x));
                return (
                  <Opt key={label} on={on} onClick={() => set({ formats: on ? f.formats.filter((x) => !list.includes(x)) : [...f.formats, ...list] })}>
                    {label}
                  </Opt>
                );
              })}
              {f.section !== "movie" && (
              <>
              <p className="font-pixel px-3 pt-3 pb-1 text-[16px] text-[#7cf7ff]">{px(t("DURACIÓN"))}</p>
              <Opt on={f.length === "short"} onClick={() => set({ length: f.length === "short" ? null : "short" })}>
                {t("Corta (≤13)")}
              </Opt>
              <Opt on={f.length === "long"} onClick={() => set({ length: f.length === "long" ? null : "long" })}>
                {t("Larga (25+)")}
              </Opt>
              </>
              )}
              <p className="font-pixel px-3 pt-3 pb-1 text-[16px] text-[#7cf7ff]">{px(t("NOTA MÍNIMA"))}</p>
              {SCORES.map((sc) => (
                <Opt key={sc} on={f.minScore === sc} onClick={() => set({ minScore: f.minScore === sc ? null : sc })}>
                  ★ {sc / 10}+
                </Opt>
              ))}
              <div className="my-1 h-px bg-white/10" />
              <Opt on={f.unseen} onClick={() => set({ unseen: !f.unseen })}>
                {t("Nuevo para mí")}
              </Opt>
            </>
          )}
        </Popover>
      )}
      <button onClick={props.onClear} disabled={props.disabled} className="font-pixel mt-1 self-end px-2 text-[16px] text-white/40 hover:text-white">
        {px(t("BORRAR FILTROS"))}
      </button>
    </div>
  );
}

function Popover(props: { at: { x: number; y: number }; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);
  return createPortal(
    <div className="fixed inset-0 z-[60]" onClick={props.onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="menu-pop arcade-menu absolute max-h-[60vh] w-[260px] overflow-y-auto py-1.5"
        style={{ left: Math.min(props.at.x, window.innerWidth - 270), top: Math.min(props.at.y, window.innerHeight - 200) }}
      >
        {props.children}
      </div>
    </div>,
    document.body,
  );
}

function Opt(props: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={props.onClick} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[14px] text-white/85 hover:bg-white/8 hover:text-white">
      <span className={`px-check ${props.on ? "px-check-on" : ""}`}>{props.on && <Check size={12} strokeWidth={4} />}</span>
      {props.children}
    </button>
  );
}

/** Covers downloaded and decoded, so no card turns over to black. A slow or
 *  broken one does not hold the roll for more than 5 s. */
function coversReady(ms: Media[]): Promise<unknown> {
  const load = (src: string) => {
    const img = new Image();
    img.src = src;
    return img.decode().catch(() => {});
  };
  return Promise.race([Promise.all(ms.filter((m) => m.cover).map((m) => load(m.cover))), new Promise((r) => setTimeout(r, 5000))]);
}

function Card(props: { media: Media | null; rarity: Rarity; open: boolean; selected: boolean; rolling: boolean; index: number; onClick: () => void }) {
  const { rarity, media } = props;
  return (
    <button
      onClick={props.onClick}
      className={`rcard relative h-[240px] w-[160px] shrink-0 ${props.selected ? "rcard-selected" : ""} ${props.rolling ? "rcard-rolling" : ""}`}
      style={{ "--i": props.index } as CSSProperties}
    >
      {props.rolling && <Fx name="power-up-aura" scale={3} className="absolute top-[calc(100%-138px)] left-1/2 z-10 -translate-x-1/2 opacity-90" delay={props.index * 90} />}
      {props.open && rarity === 5 && (
        <>
          <Fx name="divine-beam" scale={4} className="absolute bottom-1/3 left-1/2 z-20 -translate-x-1/2" />
          <Fx name="holy-nova" scale={3} className="absolute top-1/2 left-1/2 z-20 -translate-x-1/2 -translate-y-1/2" delay={150} />
          <Fx name="halo-crown" scale={2} className="absolute -top-[30px] left-1/2 z-10 -translate-x-1/2" />
          <Fx name="blessed" scale={2} className="absolute -right-5 -bottom-3 z-10" />
        </>
      )}
      {props.open && rarity === 4 && (
        <>
          <Fx name="lightning-strike" scale={2} className="absolute bottom-1/3 left-1/2 z-20 -translate-x-1/2" />
          <Fx name="firework-burst" scale={2} className="absolute -top-8 -right-8 z-20" delay={250} />
        </>
      )}
      {props.open && rarity === 3 && (
        <>
          <Fx name="star-burst-pickup" scale={4} className="absolute top-1/2 left-1/2 z-20 -translate-x-1/2 -translate-y-1/2" />
          <Fx name="shockwave-ring" scale={1} className="absolute -bottom-5 left-1/2 z-20 -translate-x-1/2" />
        </>
      )}
      <div className={`rcard-inner ${props.open ? "rcard-open" : ""}`}>
        <div className="rcard-back2">
          <i className="corner tl" />
          <i className="corner tr" />
          <i className="corner bl" />
          <i className="corner br" />
          <span className="rcard-ring">
            <span className="font-pixel text-[48px] text-[#d8d2f0] drop-shadow-[3px_3px_0_#000]">?</span>
          </span>
        </div>
        <div className={`rcard-front rarity-${rarity}`}>
          {media && <img src={media.cover} alt="" className="size-full object-cover" />}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 pt-8 text-left">
            <p className={`rarity-text-${rarity} text-[14px] leading-none tracking-[0.1em]`}>{"★".repeat(rarity)}</p>
          </div>
        </div>
      </div>
    </button>
  );
}
