// Settings → Appearance: dark or light, ready-made palettes, each colour by
// hand, the user's own palettes, and sharing one as text.

import { Check, ClipboardPaste, Copy, Moon, RotateCcw, Save, Sun, TriangleAlert, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { newId } from "../sources";
import type { Look, Theme } from "../store";
import { fromCode, inkOn, ORIGINAL, PRESETS, problems, samePalette, toCode, toHex, type Colors, type Palette } from "../theme";
import { t } from "../i18n";

const NAMES: Record<string, string> = {
  Original: t("Original"), "Negro puro": t("Negro puro"), Océano: t("Océano"), Bosque: t("Bosque"), Sakura: t("Sakura"),
  Violeta: t("Violeta"), Ámbar: t("Ámbar"), Grafito: t("Grafito"), Papel: t("Papel"),
};
const FIELDS: { key: keyof Palette; label: string; hint: string }[] = [
  { key: "accent", label: t("Principal"), hint: t("Botones, selección y logo") },
  { key: "glow", label: t("Resplandor"), hint: t("La luz del fondo") },
  { key: "bg", label: t("Fondo"), hint: t("Detrás de todo") },
  { key: "panel", label: t("Paneles"), hint: t("Menú, tarjetas y ventanas") },
  { key: "text", label: t("Texto"), hint: t("Títulos y párrafos") },
];
const ACCENTS = ["#e5162a", "#ff6a1f", "#ffb020", "#35b56a", "#12b5a6", "#2f8cff", "#6a5cff", "#b05cff", "#ff5f9e"];

export function Appearance(props: {
  theme: Theme;
  onTheme: (t: Theme) => void;
  colors: Colors;
  onColors: (c: Colors) => void;
  look: Look;
  onLook: (l: Look) => void;
  notify: (text: string) => void;
}) {
  const { theme, colors } = props;
  const p = colors[theme];
  const [name, setName] = useState<string | null>(null);
  const set = (x: Palette) => props.onColors({ ...colors, [theme]: x });
  const mine = colors.saved.filter((s) => s.mode === theme);
  const known = [...PRESETS[theme], ...mine].some((x) => samePalette(p, x.colors));
  const bad = problems(p);

  const save = () => {
    const n = name?.trim();
    if (n) props.onColors({ ...colors, saved: [...colors.saved, { id: newId(), name: n.slice(0, 40), mode: theme, colors: p }] });
    setName(null);
  };
  const copy = () =>
    navigator.clipboard.writeText(toCode(theme, p)).then(
      () => props.notify(t("Colores copiados: pégalos donde quieras compartirlos")),
      () => props.notify(t("No se pudieron copiar")),
    );
  const paste = async () => {
    const c = fromCode(await navigator.clipboard.readText().catch(() => ""));
    if (!c) return props.notify(t("Lo que hay copiado no son unos colores de la app"));
    props.onColors({ ...colors, [c.mode]: c.colors });
    props.onTheme(c.mode);
  };

  return (
    <>
      <div className="flex w-fit gap-1 rounded-full bg-panel-2/60 p-1">
        {(
          [
            ["dark", t("Oscuro"), <Moon size={16} />],
            ["light", t("Claro"), <Sun size={16} />],
          ] as const
        ).map(([id, label, icon]) => (
          <button key={id} onClick={() => props.onTheme(id)} aria-pressed={theme === id} className={`flex h-11 items-center gap-2 rounded-full px-5 text-[15px] ${theme === id ? "bg-accent text-white" : "hover:bg-panel-2"}`}>
            {icon} {label}
          </button>
        ))}
      </div>

      <Title>{t("Temas")}</Title>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3">
        {PRESETS[theme].map((x) => (
          <Swatch key={x.name} name={NAMES[x.name] ?? x.name} colors={x.colors} on={samePalette(p, x.colors)} onClick={() => set(x.colors)} />
        ))}
        {mine.map((x) => (
          <Swatch key={x.id} name={x.name} colors={x.colors} on={samePalette(p, x.colors)} onClick={() => set(x.colors)} onRemove={() => props.onColors({ ...colors, saved: colors.saved.filter((s) => s.id !== x.id) })} />
        ))}
      </div>

      <Title>{t("Tus colores")}</Title>
      <div className="mb-3 flex flex-wrap gap-2">
        {ACCENTS.map((a) => (
          <button
            key={a}
            onClick={() => set({ ...p, accent: a })}
            title={a}
            aria-label={`${t("Principal")} ${a}`}
            aria-pressed={p.accent === a}
            className={`grid size-9 place-items-center rounded-full ring-offset-2 ring-offset-panel ${p.accent === a ? "ring-2 ring-text" : "hover:scale-110"}`}
            style={{ background: a, color: inkOn(a) }}
          >
            {p.accent === a && <Check size={15} strokeWidth={3} />}
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <ColorField key={f.key} label={f.label} hint={f.hint} value={p[f.key]} onChange={(v) => set({ ...p, [f.key]: v })} />
        ))}
      </div>
      {bad.length > 0 && (
        <p role="status" className="mt-3 flex items-start gap-2 text-[13.5px] text-amber-500">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          {bad.includes("text") ? t("El texto se lee mal sobre este fondo: aleja más un color del otro.") : t("El color principal casi no se distingue de los paneles.")}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {name != null ? (
          <>
            <input
              autoFocus
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => (e.key === "Enter" ? save() : e.key === "Escape" && setName(null))}
              placeholder={t("Nombre del tema")}
              className="h-10 w-48 rounded-full border border-line bg-panel-2 px-4 text-[14px] outline-none focus:border-accent"
            />
            <button onClick={save} disabled={!name.trim()} className="h-10 rounded-full bg-accent px-5 text-[14px] font-medium text-white disabled:opacity-40">
              {t("Guardar")}
            </button>
          </>
        ) : (
          !known && <Small icon={<Save size={15} />} onClick={() => setName("")}>{t("Guardar como tema")}</Small>
        )}
        <Small icon={<Copy size={15} />} onClick={copy}>{t("Copiar colores")}</Small>
        <Small icon={<ClipboardPaste size={15} />} onClick={paste}>{t("Pegar colores")}</Small>
        {!samePalette(p, ORIGINAL[theme]) && <Small icon={<RotateCcw size={15} />} onClick={() => set(ORIGINAL[theme])}>{t("Volver al original")}</Small>}
      </div>

      <label className="mt-6 flex items-center gap-3 text-[15px]">
        <input type="checkbox" checked={props.look.effects} onChange={(e) => props.onLook({ ...props.look, effects: e.target.checked })} className="size-5 accent-[var(--atv-accent)]" />
        {t("Efectos visuales (pétalos de sakura, zoom en la portada)")}
      </label>
    </>
  );
}

const Title = (props: { children: ReactNode }) => <h3 className="mt-6 mb-3 text-[14px] text-muted">{props.children}</h3>;

function Small(props: { icon: ReactNode; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={props.onClick} className="flex h-10 items-center gap-2 rounded-full bg-panel-2 px-4 text-[14px] hover:text-accent">
      {props.icon} {props.children}
    </button>
  );
}

/** A tiny app painted with the palette. */
function Swatch(props: { name: string; colors: Palette; on: boolean; onClick: () => void; onRemove?: () => void }) {
  const c = props.colors;
  return (
    <div className="group relative">
      <button onClick={props.onClick} aria-pressed={props.on} className={`w-full overflow-hidden rounded-2xl border-2 bg-panel-2 text-left ${props.on ? "border-accent" : "border-transparent hover:border-line"}`}>
        <span className="flex h-[70px] gap-1.5 p-2" style={{ background: `radial-gradient(circle at 100% 0, ${c.accent}55, transparent 60%), radial-gradient(circle at 0 100%, ${c.glow}44, transparent 60%), ${c.bg}` }}>
          <span className="flex w-7 flex-col gap-1 rounded-md p-1.5" style={{ background: c.panel }}>
            <i className="h-1 rounded" style={{ background: c.accent }} />
            <i className="h-1 rounded opacity-60" style={{ background: c.text }} />
            <i className="h-1 rounded opacity-60" style={{ background: c.text }} />
          </span>
          <span className="flex flex-1 flex-col justify-between rounded-md p-1.5" style={{ background: c.panel }}>
            <i className="h-1.5 w-3/4 rounded" style={{ background: c.text }} />
            <i className="h-3 w-1/2 rounded-full" style={{ background: c.accent }} />
          </span>
        </span>
        <span className="block truncate px-3 py-2 text-[13.5px]">{props.name}</span>
      </button>
      {props.onRemove && (
        <button onClick={props.onRemove} title={t("Borrar este tema")} className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-panel opacity-0 shadow-soft group-hover:opacity-100 hover:text-accent focus:opacity-100">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

function ColorField(props: { label: string; hint: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-panel-2 p-2.5 pr-3">
      <input type="color" value={props.value} onChange={(e) => props.onChange(e.target.value)} aria-label={props.label} className="color-well size-10 shrink-0 cursor-pointer" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px]">{props.label}</span>
        <span className="block truncate text-[12.5px] text-muted">{props.hint}</span>
      </span>
      <input
        value={text}
        spellCheck={false}
        maxLength={7}
        aria-label={`${props.label} (#)`}
        onChange={(e) => {
          setText(e.target.value);
          // complete as typed; short forms wait for Enter or leaving
          if (/^#?[0-9a-f]{6}$/i.test(e.target.value)) props.onChange(toHex(e.target.value)!);
        }}
        onBlur={() => {
          const v = toHex(text);
          v ? props.onChange(v) : setText(props.value);
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="w-[78px] rounded-lg bg-panel px-2 py-1.5 text-center text-[13px] tabular-nums outline-none focus:ring-1 focus:ring-accent"
      />
    </div>
  );
}
