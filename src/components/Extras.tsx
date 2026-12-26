// Cast, facts and scores on a title's page (data: extras.ts).

import { openUrl } from "@tauri-apps/plugin-opener";
import { User } from "lucide-react";
import { useEffect, useState } from "react";
import { inTauri } from "../discord";
import { extrasOf, type BarRow, type Extras, type Person } from "../extras";
import { t } from "../i18n";
import { Reveal, SectionTitle } from "./Media";

const open = (url: string) => (inTauri ? openUrl(url).catch(() => {}) : void window.open(url, "_blank", "noopener"));

export function ExtrasSection(props: { id: number }) {
  // undefined = loading, null = nothing could be loaded
  const [x, setX] = useState<Extras | null | undefined>(undefined);
  useEffect(() => {
    let stale = false;
    setX(undefined);
    extrasOf(props.id).then(
      (v) => !stale && setX(v),
      () => !stale && setX(null),
    );
    return () => {
      stale = true;
    };
  }, [props.id]);

  if (x === undefined) return <div className="mt-7 h-[190px] animate-pulse rounded-[24px] bg-panel" />;
  if (!x || (x.cast.length === 0 && x.facts.length === 0 && !x.chart)) return null;
  return (
    <>
      {x.cast.length > 0 && (
        <Reveal>
          <SectionTitle title={x.voices ? t("Personajes y voces") : t("Reparto")} />
          <ul className="flex snap-x gap-4 overflow-x-auto pb-3">
            {x.cast.map((p, i) => (
              <PersonCard key={`${p.name}-${i}`} p={p} />
            ))}
          </ul>
        </Reveal>
      )}
      {(x.facts.length > 0 || x.chart) && (
        <Reveal>
          <SectionTitle title={t("Datos y estadísticas")} />
          <div className={`grid items-start gap-5 ${x.chart && x.facts.length ? "lg:grid-cols-2" : ""}`}>
            {x.facts.length > 0 && (
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-x-6 gap-y-5 rounded-[24px] bg-panel p-6 shadow-soft">
                {x.facts.map((f) => (
                  <div key={f.label} className="min-w-0">
                    <dt className="text-[13px] text-muted">{f.label}</dt>
                    <dd className="mt-0.5 text-[15.5px] leading-snug font-medium">{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {x.chart && <BarList title={x.chart.title} rows={x.chart.rows} />}
          </div>
        </Reveal>
      )}
      <p className="mt-4 text-[12.5px] text-muted">
        {t("Datos:")}{" "}
        {x.credits.map((c, i) => (
          <span key={c.name}>
            {i > 0 && " · "}
            <button onClick={() => open(c.url)} className="underline-offset-2 hover:text-accent hover:underline">
              {c.name}
            </button>
          </span>
        ))}
      </p>
    </>
  );
}

function PersonCard(props: { p: Person }) {
  const { p } = props;
  const [broken, setBroken] = useState(false);
  const body = (
    <>
      <span className="grid aspect-[3/4] place-items-center overflow-hidden rounded-2xl bg-panel text-muted shadow-soft">
        {p.photo && !broken ? (
          <img
            src={p.photo}
            alt=""
            loading="lazy"
            onError={() => setBroken(true)}
            className="size-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <User size={34} />
        )}
      </span>
      <span className="mt-2 line-clamp-2 block text-[14px] leading-snug font-medium group-hover:text-accent">{p.name}</span>
      {p.role && <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug text-muted">{p.role}</span>}
    </>
  );
  return (
    <li className="w-[112px] shrink-0 snap-start">
      {p.url ? (
        <button onClick={() => open(p.url!)} title={t("Ver más de {name}", { name: p.name })} className="group block w-full text-left">
          {body}
        </button>
      ) : (
        <div className="group">{body}</div>
      )}
    </li>
  );
}

/** One measure per row: name, thin bar, value (the values are the table). */
function BarList(props: { title: string; rows: BarRow[] }) {
  return (
    <div className="rounded-[24px] bg-panel p-6 shadow-soft">
      <h3 className="mb-3 text-[14px] text-muted">{props.title}</h3>
      <ul>
        {props.rows.map((r) => (
          <li key={r.label} title={`${r.label}: ${r.value}`} className="group flex items-center gap-3 py-1 text-[13.5px]">
            <span className="min-w-6 shrink-0 text-right whitespace-nowrap tabular-nums">{r.label}</span>
            <span className="block h-2 min-w-0 flex-1">
              <span className="grow-x block h-full rounded-r-[4px] bg-accent/80 group-hover:bg-accent" style={{ width: `${Math.max(r.share * 100, 0.5)}%` }} />
            </span>
            <span className="w-14 shrink-0 text-right tabular-nums">{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
