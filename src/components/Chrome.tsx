// App chrome: top bar (search, categories, theme, Discord), sidebar with
// "continue watching", and the floating dock used on narrow windows.

import "@fontsource/dotgothic16/400.css";
import {
  Dices,
  Sparkles,
  Compass, Download, Heart, Home, Moon, Play, Puzzle, Scissors, Search, Settings, Sun, Tv, NotebookPen, BarChart3, ListVideo, Users } from "lucide-react";
import { epShort, watchLabel } from "../episodes";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fmtTime, fraction, usePositions, WATCHED_AT } from "../resume";
import type { DiscordStatus } from "../discord";
import type { Progress, Theme } from "../store";
import { t } from "../i18n";

export type ViewKind = "home" | "explore" | "favorites" | "notes" | "clips" | "stats" | "downloads" | "addons" | "settings" | "detail" | "playlist" | "room" | "random";

export function Logo() {
  return (
    <div className="flex items-center gap-2 select-none">
      <span className="logo-glint grid size-8 place-items-center rounded-xl bg-accent text-white">
        <Tv size={17} strokeWidth={2.4} />
      </span>
      <span className="text-[17px] font-bold tracking-tight">
        ANIME<span className="text-accent">TV</span>
      </span>
    </div>
  );
}

function DiscordGlyph({ size = 16 }: { size?: number }) {
  // simplified controller-shaped mark, not Discord's logo
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M7.5 5.5c1.4-.6 2.9-1 4.5-1s3.1.4 4.5 1c1.9 2.6 2.9 5.6 3 9-1.4 1.3-3 2.2-4.8 2.8l-.9-1.6c-1.1.3-1.8.4-1.8.4s-.7-.1-1.8-.4l-.9 1.6C7.5 16.7 5.9 15.8 4.5 14.5c.1-3.4 1.1-6.4 3-9Zm1.9 7.4a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Zm5.2 0a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Z" />
    </svg>
  );
}

const STATUS_TEXT: Record<DiscordStatus, string> = {
  off: t("Conectar Discord"),
  connecting: t("Conectando…"),
  on: "Discord",
  error: t("Discord sin conexión"),
};

/** Category chips with a pill that slides to the active one. */
function Chips(props: {
  categories: { id: string; label: string }[];
  active: string | null;
  onCategory: (id: string) => void;
  onMore: () => void;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const el = props.active ? refs.current[props.active] : null;
      setPill(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [props.active, props.categories]);
  return (
    <nav className="no-scrollbar relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto max-md:hidden">
      <span className="relative flex items-center gap-1">
        <span
          aria-hidden
          className="chip-pill"
          style={{ transform: `translateX(${pill?.x ?? 0}px)`, width: pill?.w ?? 0, opacity: pill ? 1 : 0 }}
        />
        {props.categories.map((c) => (
          <button
            key={c.id}
            ref={(el) => {
              refs.current[c.id] = el;
            }}
            onClick={() => props.onCategory(c.id)}
            className={`relative h-11 shrink-0 rounded-full px-5 text-[15px] font-medium transition-colors ${
              props.active === c.id ? "text-white" : "hover:bg-panel"
            }`}
          >
            {c.label}
          </button>
        ))}
      </span>
      <button onClick={props.onMore} className="h-11 shrink-0 rounded-full px-5 text-[15px] font-medium hover:bg-panel">
        {t("Más")}
      </button>
    </nav>
  );
}

export function TopBar(props: {
  query: string;
  onQuery: (q: string) => void;
  categories: { id: string; label: string }[];
  active: string | null;
  onCategory: (id: string) => void;
  onMore: () => void;
  theme: Theme;
  onTheme: () => void;
  discord: DiscordStatus;
  onDiscord: () => void;
  queueCount: number;
  onQueue: () => void;
}) {
  const dot =
    props.discord === "on" ? "bg-emerald-500" : props.discord === "error" ? "bg-amber-500" : "bg-muted";
  return (
    <header className="flex items-center gap-3">
      <label className="search-box flex h-12 w-full max-w-[270px] shrink-0 items-center gap-2.5 rounded-full bg-panel px-4 shadow-soft max-md:max-w-none max-md:flex-1">
        <Search size={18} className="text-muted" />
        <input
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
          placeholder={t("Buscar películas, series, anime…")}
          className="w-full bg-transparent text-[15px] outline-none placeholder:text-muted"
        />
      </label>

      <Chips categories={props.categories} active={props.active} onCategory={props.onCategory} onMore={props.onMore} />

      <button
        onClick={props.onTheme}
        title={props.theme === "dark" ? t("Tema claro") : t("Tema oscuro")}
        className="grid size-12 shrink-0 place-items-center rounded-full bg-panel shadow-soft hover:text-accent"
      >
        {props.theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
      </button>
      <button
        onClick={props.onQueue}
        title={t("Cola")}
        className="relative grid size-12 shrink-0 place-items-center rounded-full bg-panel shadow-soft hover:text-accent"
      >
        <ListVideo size={19} />
        {props.queueCount > 0 && (
          <span key={props.queueCount} className="heart-pop absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-semibold text-white">
            {props.queueCount}
          </span>
        )}
      </button>
      <button
        onClick={props.onDiscord}
        className="flex h-12 shrink-0 items-center gap-2.5 rounded-full bg-panel pr-5 pl-2 shadow-soft hover:text-accent max-sm:pr-2"
      >
        <span className="grid size-8 place-items-center rounded-full bg-[#5865f2] text-white">
          <DiscordGlyph />
        </span>
        <span className="text-[15px] font-medium max-sm:hidden">{STATUS_TEXT[props.discord]}</span>
        <span className="relative flex size-2 max-sm:hidden">
          {props.discord === "on" && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />}
          <span className={`relative size-2 rounded-full ${dot}`} />
        </span>
      </button>
    </header>
  );
}

const NAV: { kind: ViewKind; label: string; icon: ReactNode }[] = [
  { kind: "home", label: t("Inicio"), icon: <Home size={19} /> },
  { kind: "explore", label: t("Explorar"), icon: <Compass size={19} /> },
  { kind: "favorites", label: t("Favoritos"), icon: <Heart size={19} /> },
  { kind: "notes", label: t("Notas"), icon: <NotebookPen size={19} /> },
  { kind: "clips", label: t("Clips"), icon: <Scissors size={19} /> },
  { kind: "stats", label: t("Estadísticas"), icon: <BarChart3 size={19} /> },
  { kind: "room", label: t("Ver juntos"), icon: <Users size={19} /> },
];
const NAV2: { kind: ViewKind; label: string; icon: ReactNode }[] = [
  { kind: "addons", label: "Addons", icon: <Puzzle size={19} /> },
  { kind: "downloads", label: t("Descargas"), icon: <Download size={19} /> },
  { kind: "settings", label: t("Ajustes"), icon: <Settings size={19} /> },
];

export function Sidebar(props: {
  view: ViewKind;
  onView: (v: ViewKind) => void;
  progress: Progress[];
  onResume: (p: Progress) => void;
  onOpen: (id: number) => void;
  /** the library section */
  extra?: ReactNode;
  /** downloads waiting or running */
  pending?: number;
}) {
  const pos = usePositions();
  const item = (n: (typeof NAV)[number]) => {
    const on = props.view === n.kind;
    return (
      <button
        key={n.kind}
        onClick={() => props.onView(n.kind)}
        className={`nav-item flex h-12 items-center gap-3.5 rounded-2xl px-4 text-[16px] transition-colors ${
          on ? "font-medium text-accent" : "hover:bg-panel-2"
        }`}
      >
        {n.icon}
        {n.label}
        {n.kind === "downloads" && !!props.pending && (
          <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11.5px] font-semibold text-white">{props.pending}</span>
        )}
        {on && <span className="size-1.5 rounded-full bg-accent" />}
      </button>
    );
  };
  return (
    <aside className="flex w-[270px] shrink-0 flex-col overflow-y-auto rounded-[28px] bg-panel p-5 shadow-soft max-md:hidden">
      <div className="px-3 pt-2 pb-6">
        <Logo />
      </div>
      <nav className="flex flex-col gap-1">{NAV.map(item)}</nav>
      <h3 className="mt-5 mb-2.5 flex items-center gap-2 px-3 text-[15px] font-medium">
        <Sparkles size={17} className="text-accent" /> {t("Especial")}
      </h3>
      <RetroRandom on={props.view === "random"} onClick={() => props.onView("random")} />
      <div className="mx-4 my-4 h-px bg-gradient-to-r from-transparent via-line to-transparent" />
      <nav className="flex flex-col gap-1">{NAV2.map(item)}</nav>

      {props.extra}
      <h3 className="mt-6 mb-3 px-3 text-[15px] font-medium">{t("Continuar viendo")}</h3>
      <div className="-mr-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-2">
        {props.progress.length === 0 && (
          <p className="px-3 text-sm text-muted">{t("Lo que empieces a ver aparecerá aquí.")}</p>
        )}
        {props.progress.map((p) => {
          const at = pos.of(p.id, p.episode);
          const f = fraction(at);
          const partial = at != null && f > 0 && f < WATCHED_AT;
          return (
          <div key={p.id} className="group flex items-center gap-3 rounded-2xl p-2 hover:bg-panel-2">
            <button onClick={() => props.onOpen(p.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <img src={p.cover} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px]">{p.title}</span>
                <span className="text-sm text-muted">
                  {epShort(p.id, p.episode)}
                  {partial && ` · ${fmtTime(at.pos)}`}
                </span>
                {partial && (
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-panel-2 group-hover:bg-line">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${f * 100}%` }} />
                  </span>
                )}
              </span>
            </button>
            <button
              onClick={() => props.onResume(p)}
              title={watchLabel(p.id, p.episode)}
              className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-accent hover:text-white"
            >
              <Play size={15} fill="currentColor" />
            </button>
          </div>
          );
        })}
      </div>
    </aside>
  );
}

/** A small four-point pixel star (gold, with a light core) that twinkles. */
function PixelStar() {
  // 11×11: the long arms, a thicker middle and a white centre
  const gold = [[5, 0], [5, 1], [5, 2], [5, 3], [5, 7], [5, 8], [5, 9], [5, 10], [0, 5], [1, 5], [2, 5], [3, 5], [7, 5], [8, 5], [9, 5], [10, 5], [4, 4], [6, 4], [4, 6], [6, 6]];
  const light = [[5, 4], [4, 5], [6, 5], [5, 6]];
  return (
    <svg viewBox="0 0 11 11" width="22" height="22" className="pixel-star ml-auto shrink-0" shapeRendering="crispEdges" aria-hidden>
      {gold.map(([x, y]) => (
        <rect key={`g${x}-${y}`} x={x} y={y} width="1" height="1" fill="#ffc23d" />
      ))}
      {light.map(([x, y]) => (
        <rect key={`l${x}-${y}`} x={x} y={y} width="1" height="1" fill="#fff1b8" />
      ))}
      <rect x="5" y="5" width="1" height="1" fill="#ffffff" />
    </svg>
  );
}

/** The sidebar's way into the arcade: a nav row with a thin red frame and
 *  the arcade's pixel font, calm like the rest of the UI. */
function RetroRandom(props: { on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={props.onClick}
      className={`retro-nav flex h-11 shrink-0 items-center rounded-xl border border-accent bg-transparent pr-2 pl-4 ${props.on ? "retro-nav-on" : ""}`} title={t("Aleatorio: deja que el azar elija qué ver")}>
      <b className="font-pixel text-[16px] tracking-wider">{t("ALEATORIO")}</b>
      <PixelStar />
    </button>
  );
}

export function Dock(props: { view: ViewKind; onView: (v: ViewKind) => void }) {
  return (
    <nav className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 gap-1.5 rounded-full bg-[#1b1b20] p-2 shadow-soft md:hidden">
      {[{ kind: "random" as ViewKind, label: t("Aleatorio"), icon: <Dices size={19} /> }, ...NAV, ...NAV2].map((n) => (
        <button
          key={n.kind}
          onClick={() => props.onView(n.kind)}
          title={n.label}
          className={`grid size-12 place-items-center rounded-full transition-colors ${
            props.view === n.kind ? "bg-accent text-white" : "bg-white/8 text-white/85 hover:bg-white/15"
          }`}
        >
          {n.icon}
        </button>
      ))}
    </nav>
  );
}
