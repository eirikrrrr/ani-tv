// "Aleatorio": an arcade machine inside the app. Pick some filters, press
// START (or ×5) and Kitsu summons a random series; the reveal and its
// effects depend on how special the pick is (random.ts). Pixel-art
// effects: PVFX Foundry (CC0).

import "@fontsource/press-start-2p/400.css";
import { Dices, Info, ListPlus, Play, RotateCcw, Star } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { formatLabel, genreLabel, GENRES, type Media, type RandomFilters } from "../anilist";
import { DEFAULT_FILTERS, history, rarityOf, RARITY_LABEL, remember, roll, type Pull, type Rarity } from "../random";
import { useStored } from "../store";
import { Fx, preloadFx } from "./Fx";
import { Kitsu, type KitsuMood } from "./Kitsu";
import { t, tErr } from "../i18n";

type Phase = "idle" | "charge" | "summon" | "reveal" | "result" | "empty" | "error";
type Saved = Omit<RandomFilters, "exclude"> & { unseen: boolean };

const DECADES = [1980, 1990, 2000, 2010, 2020];
const FORMATS: [string, string[]][] = [
  [t("Series"), ["TV", "TV_SHORT"]],
  [t("Películas"), ["MOVIE"]],
  [t("OVA / ONA"), ["OVA", "ONA", "SPECIAL"]],
];
const SCORES = [60, 70, 80];
/** The pixel font has no accented capitals or ¡¿: arcade text goes without, like old games. */
const px = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[¡¿]/g, "");
const NO_FILTERS: Saved = { ...DEFAULT_FILTERS, unseen: false };

preloadFx(["portal-idle", "magic-motes", "power-up-aura", "magic-circle", "portal-summon", "star-burst-pickup", "shockwave-ring", "lightning-strike", "firework-burst", "divine-beam", "holy-nova", "halo-crown", "blessed", "treasure-glint", "heart-pickup"]);

export function RandomView(props: {
  /** series already watched or saved (for "only new to me") */
  seenIds: number[];
  onWatch: (m: Media) => void;
  onOpen: (id: number) => void;
  onMenu: (m: Media, at: { x: number; y: number }) => void;
  /** screenshots / demos: start a roll at once with this many cards */
  demo?: { count: number; rarity: Rarity | null } | null;
}) {
  const [stored, setStored] = useStored<Saved>("randomFilters", NO_FILTERS);
  const f: Saved = { ...NO_FILTERS, ...stored };
  const set = (p: Partial<Saved>) => setStored({ ...f, ...p });
  const [phase, setPhase] = useState<Phase>("idle");
  const [cards, setCards] = useState<Media[]>([]);
  const [flipped, setFlipped] = useState(0);
  const [picked, setPicked] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pulls, setPulls] = useState<Pull[]>(history);
  const [flash, setFlash] = useState(0);
  const timers = useRef<number[]>([]);
  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const rarity = (m: Media): Rarity => props.demo?.rarity ?? rarityOf(m);
  const busy = phase === "charge" || phase === "summon" || phase === "reveal";

  const start = (n: number) => {
    if (busy) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setError(null);
    setCards([]);
    setFlipped(0);
    setPicked(0);
    setPhase("charge");
    const filters: RandomFilters = { ...f, exclude: f.unseen ? props.seenIds : [] };
    const got = roll(filters, n);
    const t0 = Date.now();
    later(1300, () => setPhase("summon"));
    got.then(
      (ms) => {
        const wait = Math.max(0, 2600 - (Date.now() - t0));
        later(wait, () => {
          if (ms.length === 0) {
            setPhase("empty");
            return;
          }
          remember(ms);
          setPulls(history());
          setCards(ms);
          setPhase("reveal");
          // flip one card after another
          ms.forEach((m, i) =>
            later(450 + i * (ms.length > 1 ? 520 : 0), () => {
              setFlipped(i + 1);
              if (rarity(m) === 5) setFlash((x) => x + 1);
            }),
          );
          later(450 + (ms.length - 1) * 520 + 1500, () => setPhase("result"));
        });
      },
      (e: Error) => {
        setError(tErr(e.message));
        setPhase("error");
      },
    );
  };

  // a demo starts by itself
  useEffect(() => {
    if (props.demo) later(600, () => start(props.demo!.count));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mood: KitsuMood = phase === "charge" ? "charge" : phase === "summon" ? "jump" : phase === "reveal" || phase === "result" ? "cheer" : "idle";
  const best = useMemo(() => (cards.length ? (Math.max(...cards.map(rarity)) as Rarity) : null), [cards]);
  const gems = pulls.filter((p) => p.rarity === 5).length;
  const current = cards[picked] ?? null;

  return (
    <div className="fade-in flex flex-col gap-5">
      <section className="arcade relative overflow-hidden rounded-[28px] p-5 text-white shadow-soft">
        {/* marquee */}
        <header className="relative mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-pixel arcade-title text-[22px] leading-none">★ {t("ALEATORIO")} ★</h1>
            <p className="mt-2 text-[14px] text-white/65">{t("Elige filtros, pulsa START y deja que Kitsu te sorprenda.")}</p>
          </div>
          <div className="font-pixel flex gap-4 text-[10px] text-white/80">
            <span>
              {t("TIRADAS")} <b className="text-[#7cf7ff]">{pulls.length}</b>
            </span>
            <span>
              {t("JOYAS")} <b className="text-[#ffd23f]">{gems}</b>
            </span>
          </div>
        </header>

        <div className="grid gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
          {/* ---- filters ---- */}
          <aside className="arcade-panel flex flex-col gap-4 p-4">
            <Group label={t("GÉNERO")}>
              {GENRES.map((g) => (
                <Chip key={g} on={f.genres.includes(g)} onClick={() => set({ genres: f.genres.includes(g) ? f.genres.filter((x) => x !== g) : [...f.genres, g] })}>
                  {genreLabel(g)}
                </Chip>
              ))}
            </Group>
            <Group label={t("ÉPOCA")}>
              {DECADES.map((d) => (
                <Chip key={d} on={f.decade === d} onClick={() => set({ decade: f.decade === d ? null : d })}>
                  {`'${String(d).slice(2)}s`}
                </Chip>
              ))}
            </Group>
            <Group label={t("FORMATO")}>
              {FORMATS.map(([label, list]) => {
                const on = list.every((x) => f.formats.includes(x));
                return (
                  <Chip key={label} on={on} onClick={() => set({ formats: on ? f.formats.filter((x) => !list.includes(x)) : [...f.formats, ...list] })}>
                    {label}
                  </Chip>
                );
              })}
            </Group>
            <Group label={t("DURACIÓN")}>
              <Chip on={f.length === "short"} onClick={() => set({ length: f.length === "short" ? null : "short" })}>
                {t("Corta (≤13)")}
              </Chip>
              <Chip on={f.length === "long"} onClick={() => set({ length: f.length === "long" ? null : "long" })}>
                {t("Larga (25+)")}
              </Chip>
            </Group>
            <Group label={t("NOTA MÍNIMA")}>
              {SCORES.map((s) => (
                <Chip key={s} on={f.minScore === s} onClick={() => set({ minScore: f.minScore === s ? null : s })}>
                  ★ {s / 10}+
                </Chip>
              ))}
            </Group>
            <Group label={t("EXTRA")}>
              <Chip on={f.airing} onClick={() => set({ airing: !f.airing })}>
                {t("En emisión")}
              </Chip>
              <Chip on={f.unseen} onClick={() => set({ unseen: !f.unseen })}>
                {t("Nuevo para mí")}
              </Chip>
            </Group>
            <button onClick={() => setStored(NO_FILTERS)} className="font-pixel mt-auto self-start text-[9px] text-white/50 hover:text-white">
              {px(t("BORRAR FILTROS"))}
            </button>
          </aside>

          {/* ---- the screen ---- */}
          <div className="flex min-w-0 flex-col gap-4">
            <div className={`crt relative h-[440px] overflow-hidden ${busy && phase !== "reveal" ? "crt-shake" : ""}`}>
              <Fx name="magic-motes" scale={5} className="absolute top-2 left-4 opacity-70" />
              <Fx name="magic-motes" scale={4} className="absolute right-6 bottom-24 opacity-60" delay={700} />
              {flash > 0 && <div key={flash} className="crt-flash absolute inset-0 z-20" />}

              {/* Kitsu on its portal */}
              {phase !== "reveal" && phase !== "result" && (
                <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 flex-col items-center">
                  {phase === "charge" && <Fx name="magic-circle" scale={4} className="absolute -bottom-2 left-1/2 -translate-x-1/2" />}
                  <div className="relative">
                    {phase === "charge" && <Fx name="power-up-aura" scale={5} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />}
                    <Kitsu mood={mood} px={7} onClick={() => start(1)} title={t("¡Tócame para tirar!")} />
                  </div>
                  <Fx name="portal-idle" scale={3} className="-mt-[200px] -z-10 opacity-90" />
                </div>
              )}

              {/* the summon */}
              {phase === "summon" && <Fx name="portal-summon" scale={3} className="absolute top-6 left-1/2 z-10 -translate-x-1/2" />}

              {/* the cards */}
              {(phase === "reveal" || phase === "result") && (
                <div className="absolute inset-0 flex items-center justify-center gap-3 px-4">
                  {cards.map((m, i) => (
                    <Card
                      key={m.id}
                      media={m}
                      rarity={rarity(m)}
                      small={cards.length > 1}
                      open={flipped > i}
                      selected={cards.length > 1 && picked === i && phase === "result"}
                      onClick={() => setPicked(i)}
                      index={i}
                    />
                  ))}
                </div>
              )}

              {phase === "idle" && (
                <p className="font-pixel blink absolute top-8 left-1/2 -translate-x-1/2 text-[13px] text-[#ffd23f]">{px(t("PULSA START"))}</p>
              )}
              {phase === "empty" && (
                <p className="font-pixel absolute top-8 left-1/2 w-[80%] -translate-x-1/2 text-center text-[11px] leading-5 text-[#ff8fb1]">
                  {px(t("NADA CON ESOS FILTROS. ¡QUITA ALGUNO!"))}
                </p>
              )}
              {phase === "error" && <p className="absolute top-8 left-1/2 w-[80%] -translate-x-1/2 text-center text-[14px] text-amber-300">{error}</p>}
              <div className="crt-lines pointer-events-none absolute inset-0 z-30" />
            </div>

            {/* controls */}
            <div className="flex flex-wrap items-center justify-center gap-4">
              <ArcadeButton color="red" disabled={busy} onClick={() => start(1)}>
                START
              </ArcadeButton>
              <ArcadeButton color="blue" disabled={busy} onClick={() => start(5)}>
                ×5
              </ArcadeButton>
            </div>
          </div>
        </div>
      </section>

      {/* ---- the result ---- */}
      {phase === "result" && current && (
        <section className="fade-in flex gap-5 rounded-[28px] bg-panel p-5 shadow-soft max-sm:flex-col">
          <img src={current.cover} alt="" className="h-[180px] w-[124px] shrink-0 rounded-2xl object-cover" />
          <div className="min-w-0 flex-1">
            <p className={`rarity-text-${rarity(current)} flex items-center gap-2`}>
              <span className="text-[17px] tracking-[0.15em]">{"★".repeat(rarity(current))}</span>
              <span className="font-pixel text-[11px]">{px(RARITY_LABEL[rarity(current)].toUpperCase())}</span>
            </p>
            <h2 className="mt-2 text-[24px] leading-tight font-semibold">{current.title}</h2>
            <p className="mt-1 text-[14.5px] text-muted">
              {[current.year, formatLabel(current.format), current.episodes ? t("{n} episodios", { n: current.episodes }) : null].filter(Boolean).join(" · ")}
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
              <button onClick={() => start(cards.length > 1 ? 5 : 1)} className="flex h-11 items-center gap-2 rounded-full bg-panel-2 px-5 hover:text-accent">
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
      {best === 5 && phase === "result" && <span className="sr-only">{t("¡Joya oculta!")}</span>}
    </div>
  );
}

function Card(props: { media: Media; rarity: Rarity; small: boolean; open: boolean; selected: boolean; index: number; onClick: () => void }) {
  const { rarity, small } = props;
  const scale = small ? 2 : 3;
  return (
    <button
      onClick={props.onClick}
      className={`rcard relative shrink-0 ${small ? "h-[195px] w-[130px]" : "h-[300px] w-[200px]"} ${props.selected ? "rcard-selected" : ""}`}
      style={{ "--i": props.index } as CSSProperties}
    >
      {/* effects behind and over the card, by rarity */}
      {props.open && rarity === 5 && (
        <>
          <Fx name="divine-beam" scale={small ? 3 : 5} className="absolute bottom-1/3 left-1/2 z-20 -translate-x-1/2" />
          <Fx name="holy-nova" scale={small ? 3 : 4} className="absolute top-1/2 left-1/2 z-20 -translate-x-1/2 -translate-y-1/2" delay={150} />
          <Fx name="halo-crown" scale={scale} className="absolute -top-[60px] left-1/2 z-10 -translate-x-1/2" />
          <Fx name="blessed" scale={scale} className="absolute -right-6 -bottom-4 z-10" />
        </>
      )}
      {props.open && rarity === 4 && (
        <>
          <Fx name="lightning-strike" scale={scale} className="absolute bottom-1/3 left-1/2 z-10 -translate-x-1/2" />
          <Fx name="firework-burst" scale={scale} className="absolute -top-10 -right-10 z-10" delay={250} />
        </>
      )}
      {props.open && rarity === 3 && (
        <>
          <Fx name="star-burst-pickup" scale={scale + 1} className="absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2" />
          <Fx name="shockwave-ring" scale={small ? 1 : 2} className="absolute -bottom-6 left-1/2 z-10 -translate-x-1/2" />
        </>
      )}
      <div className={`rcard-inner ${props.open ? "rcard-open" : ""}`}>
        <div className={`rcard-back rarity-back-${rarity}`}>
          <span className="font-pixel text-[20px]">?</span>
        </div>
        <div className={`rcard-front rarity-${rarity}`}>
          <img src={props.media.cover} alt="" className="size-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 pt-8 text-left">
            <p className={`rarity-text-${rarity} leading-none ${small ? "text-[12px]" : "text-[16px]"} tracking-[0.1em]`}>{"★".repeat(rarity)}</p>
            <p className={`mt-1 line-clamp-2 font-semibold text-white ${small ? "text-[11.5px]" : "text-[14px]"}`}>{props.media.title}</p>
          </div>
        </div>
      </div>
    </button>
  );
}

function Group(props: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="font-pixel mb-2 text-[9px] tracking-wider text-[#7cf7ff]">{px(props.label)}</p>
      <div className="flex flex-wrap gap-1.5">{props.children}</div>
    </div>
  );
}

function Chip(props: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={props.onClick} className={`pchip ${props.on ? "pchip-on" : ""}`}>
      {props.children}
    </button>
  );
}

function ArcadeButton(props: { color: "red" | "blue"; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={props.onClick} disabled={props.disabled} className={`arcade-btn arcade-btn-${props.color} font-pixel`}>
      <span>{props.children}</span>
    </button>
  );
}
