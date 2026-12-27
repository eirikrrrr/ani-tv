// Downloads & sharing: speed limits, sharing after watching (with the
// user's explicit consent), incoming connections, storage, and what is
// being shared right now.

import {
  AlertTriangle, ArrowDown, ArrowUp, ChevronsUp, FolderOpen, FolderSearch, Gauge, HardDriveDownload, ListX, Pause, Play, RotateCw, Router, Share2, ShieldAlert, Square, Trash2, Upload, Users, X,
} from "lucide-react";
import { epShort } from "../episodes";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as player from "../player";
import type { DownloadSettings, SeedSettings } from "../player";
import type { useSeeding } from "../seeding";
import { formatSize } from "../sources";
import { locale, t, tErr, tn } from "../i18n";
import type { Offline, OfflineItem } from "../offline";
import type { Saved } from "../store";
import { openFolder, pickFolder, reveal, type Folders } from "../folders";

type Seeding = ReturnType<typeof useSeeding>;

const DOWN = [null, 10240, 5120, 2048, 1024];
const UP_WATCHING = [0, 100, 500, 2048, null];
const UP_SEEDING = [100, 500, 2048, 5120, null];
const RATIOS: (number | null)[] = [0.5, 1, 2, null];
const HOURS: (number | null)[] = [0.5, 2, 12, null];
const AT_ONCE = [1, 3, 5, 10];

const hoursLabel = (h: number | null) => (h == null ? t("Sin límite") : h < 1 ? `${h * 60} min` : `${h} h`);
const ratioLabel = (r: number | null) => (r == null ? t("Sin límite") : `${r}×`);

export function DownloadsView(props: {
  settings: DownloadSettings;
  onSettings: (s: DownloadSettings) => void;
  seeding: Seeding;
  offline: Offline;
  folders: Folders | null;
  notify: (text: string) => void;
  onExplore: () => void;
  onPlay: (m: Saved, episode: number) => void;
  onOpen: (id: number) => void;
}) {
  const s = props.settings;
  const set = (p: Partial<DownloadSettings>) => props.onSettings({ ...s, ...p });
  const setSeed = (p: Partial<SeedSettings>) => set({ seed: { ...s.seed, ...p } });
  // what to switch on once the user agrees to share
  const [asking, setAsking] = useState<Partial<DownloadSettings> | null>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    player.engineStarted().then(setStarted);
  }, []);
  const allowed = player.sharingAllowed(s);

  /** apply `patch` once the user has agreed to share */
  const withConsent = (patch: Partial<DownloadSettings>) => (allowed ? set(patch) : setAsking(patch));

  const say = (e: unknown) => props.notify(e instanceof Error ? e.message : String(e));
  const choose = async (key: "libraryDir" | "clipsDir" | "dir", title: string, from?: string) => {
    try {
      const dir = await pickFolder(title, from);
      if (dir) set({ [key]: dir });
    } catch (e) {
      say(e);
    }
  };

  return (
    <div className="flex max-w-[820px] flex-col gap-5">
      <h1 className="text-[26px] font-medium">{t("Descargas y compartir")}</h1>

      {/* ---- offline ---- */}
      <Card icon={<HardDriveDownload size={20} />} title={t("Cola de descargas")}>
        <OfflineList offline={props.offline} onPlay={props.onPlay} onOpen={props.onOpen} onExplore={props.onExplore} say={say} />
        <Field label={t("Descargas a la vez")} hint={t("Las demás esperan su turno en este orden.")}>
          <Choice values={[1, 2, 3, 5]} value={s.offlineAtOnce} label={(v) => String(v)} onPick={(v) => set({ offlineAtOnce: v })} />
        </Field>
      </Card>

      {/* ---- folders ---- */}
      <Card icon={<FolderOpen size={20} />} title={t("Tus carpetas")}>
        <FolderRow
          label={t("Descargas terminadas")}
          hint={t("Cada título en su carpeta y con su nombre, listo para abrirlo con cualquier reproductor o llevarlo a otro equipo. Lo que ya habías descargado se queda donde está.")}
          path={props.folders?.library}
          custom={!!s.libraryDir}
          onChange={() => choose("libraryDir", t("Carpeta para tus descargas"), props.folders?.library)}
          onReset={() => set({ libraryDir: "" })}
          onOpen={() => openFolder("library", s).catch(say)}
        />
        <FolderRow
          label={t("Clips")}
          path={props.folders?.clips}
          custom={!!s.clipsDir}
          onChange={() => choose("clipsDir", t("Carpeta para tus clips"), props.folders?.clips)}
          onReset={() => set({ clipsDir: "" })}
          onOpen={() => openFolder("clips", s).catch(say)}
        />
      </Card>

      {/* ---- speed ---- */}
      <Card icon={<Gauge size={20} />} title={t("Velocidad")}>
        <p className="text-[14.5px] text-muted">
          {t("La app no limita la descarga: por defecto usa toda tu conexión. La velocidad real depende de cuántas personas comparten el episodio (peers); con muchos, un episodio de 1,4 GB puede bajar en un par de minutos en una conexión de 100 Mb/s. El reproductor arranca con los primeros ~12 MB y el resto sigue descargándose mientras ves.")}
        </p>
        <Field label={t("Descarga")}>
          <Choice values={DOWN} value={s.downloadKib} label={player.formatLimit} onPick={(v) => set({ downloadKib: v })} custom />
        </Field>
        <Field
          label={t("Subida mientras ves")}
          hint={t("Mientras descargas, BitTorrent siempre comparte algo. «Mínimo» lo reduce casi a cero, pero otros peers suelen darte menos velocidad a cambio.")}
        >
          <Choice values={UP_WATCHING} value={s.uploadKib} label={player.formatLimit} onPick={(v) => set({ uploadKib: v })} custom />
        </Field>
      </Card>

      {/* ---- sharing after watching ---- */}
      <Card icon={<Share2 size={20} />} title={t("Compartir después de ver")}>
        <Toggle
          checked={s.seed.enabled && allowed}
          onChange={(on) => (on ? withConsent({ seed: { ...s.seed, enabled: true } }) : setSeed({ enabled: false }))}
          label={t("Seguir compartiendo los episodios que termines")}
          text={t("Ayudas a que otros los vean más rápido. Solo mientras la app está abierta y dentro de los límites que elijas.")}
        />
        {s.seed.enabled && allowed && (
          <div className="fade-in">
            <Field label={t("Subida al compartir")}>
              <Choice values={UP_SEEDING} value={s.seed.uploadKib} label={player.formatLimit} onPick={(v) => setSeed({ uploadKib: v })} custom />
            </Field>
            <Field label={t("Dejar de compartir al subir")} hint={t("Proporción respecto al tamaño del episodio: 1× = has subido tanto como pesa.")}>
              <Choice values={RATIOS} value={s.seed.ratio} label={ratioLabel} onPick={(v) => setSeed({ ratio: v })} />
            </Field>
            <Field label={t("O después de")}>
              <Choice values={HOURS} value={s.seed.hours} label={hoursLabel} onPick={(v) => setSeed({ hours: v })} />
            </Field>
            <Field label={t("Episodios a la vez")}>
              <Choice values={AT_ONCE} value={s.seed.maxTorrents} label={String} onPick={(v) => setSeed({ maxTorrents: v ?? 3 })} />
            </Field>
          </div>
        )}
        <SharingNow seeding={props.seeding} />
      </Card>

      {/* ---- incoming connections ---- */}
      <Card icon={<Router size={20} />} title={t("Conexiones entrantes")}>
        <Toggle
          checked={s.incoming && allowed}
          onChange={(on) => (on ? withConsent({ incoming: true }) : set({ incoming: false, upnp: false }))}
          label={t("Aceptar conexiones de otros peers")}
          text={t("Por defecto la app solo hace conexiones salientes. Abrir un puerto permite que más gente se conecte contigo: descargas y compartes mejor.")}
        />
        {s.incoming && allowed && (
          <Toggle
            checked={s.upnp}
            onChange={(on) => set({ upnp: on })}
            label={t("Abrir el puerto en el router automáticamente (UPnP)")}
            text={t("Solo si tu router lo permite. Puedes dejarlo apagado y abrir el puerto a mano.")}
          />
        )}
        {started && <p className="mt-4 text-[13.5px] text-amber-500">{t("Los cambios de esta sección se aplican al reiniciar la app.")}</p>}
      </Card>

      {/* ---- storage ---- */}
      <Card icon={<HardDriveDownload size={20} />} title={t("Almacenamiento")}>
        <FolderRow
          label={t("Carpeta temporal (se aplica al reiniciar la app)")}
          hint={t("Aquí se guarda lo que estás viendo y lo que aún se está descargando.")}
          path={props.folders?.downloads}
          custom={!!s.dir}
          onChange={() => choose("dir", t("Carpeta temporal"), props.folders?.downloads)}
          // the finished downloads followed this folder until now: keep them there
          onReset={() => set({ dir: "", libraryDir: s.libraryDir || s.dir })}
        />
        <Toggle
          checked={s.deleteAfter}
          onChange={(on) => set({ deleteAfter: on })}
          label={t("Borrar el episodio cuando ya no se usa")}
          text={t("Al cerrar el reproductor o, si lo compartes, cuando deja de compartirse.")}
        />
      </Card>

      {/* ---- consent ---- */}
      <section className="flex gap-3 rounded-[28px] bg-panel p-6 text-[14px] text-muted shadow-soft">
        <ShieldAlert size={20} className="mt-0.5 shrink-0 text-amber-500" />
        <div>
          <p>
            {t("Con torrent, tu IP es visible para las personas que descargan el mismo episodio, y lo que compartes sale de tu conexión. Usa solo contenido que tengas derecho a ver y compartir.")}
          </p>
          {allowed && (
            <p className="mt-2">
              {t("Aceptaste compartir el {date}.", { date: new Date(s.consent!).toLocaleDateString(locale) })}{" "}
              <button
                onClick={() => {
                  props.seeding.stopAll();
                  set({ consent: null, incoming: false, upnp: false, seed: { ...s.seed, enabled: false } });
                }}
                className="text-accent hover:underline"
              >
                {t("Retirar el permiso")}
              </button>
            </p>
          )}
        </div>
      </section>

      {asking && (
        <Consent
          onCancel={() => setAsking(null)}
          onAccept={() => {
            set({ ...asking, consent: new Date().toISOString() });
            setAsking(null);
          }}
        />
      )}
    </div>
  );
}

const STATE_LABEL: Record<OfflineItem["state"], string> = {
  queued: t("En cola"),
  downloading: t("Descargando"),
  paused: t("En pausa"),
  done: t("Descargado"),
  error: t("Error"),
  missing: t("El archivo ya no está"),
};

function FolderRow(props: { label: string; hint?: string; path?: string; custom: boolean; onChange: () => void; onReset: () => void; onOpen?: () => void }) {
  return (
    <div className="mt-4">
      <p className="text-[14px] text-muted">{props.label}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 basis-60 truncate rounded-2xl bg-panel-2 px-4 py-3 text-[14.5px]" title={props.path}>
          {props.path ?? "…"}
        </p>
        <button onClick={props.onChange} className="h-11 rounded-full bg-panel-2 px-4 text-[14px] hover:text-accent">
          {t("Cambiar…")}
        </button>
        {props.onOpen && (
          <button onClick={props.onOpen} className="h-11 rounded-full bg-panel-2 px-4 text-[14px] hover:text-accent">
            {t("Abrir")}
          </button>
        )}
      </div>
      {props.hint && <p className="mt-1.5 text-[13px] text-muted/80">{props.hint}</p>}
      {props.custom && (
        <button onClick={props.onReset} className="mt-1.5 text-[13px] text-accent hover:underline">
          {t("Volver a la carpeta por defecto")}
        </button>
      )}
    </div>
  );
}

/** "3 min", "1 h 20 min" */
function eta(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

function OfflineList(props: { offline: Offline; onPlay: (m: Saved, episode: number) => void; onOpen: (id: number) => void; onExplore: () => void; say: (e: unknown) => void }) {
  const { items, live } = props.offline;
  // deleting a file asks once more
  const [sure, setSure] = useState<string | null>(null);
  if (items.length === 0) {
    return (
      <div className="mt-2">
        <p className="text-[14.5px] text-muted">
          {t("Abre una película o una serie y pulsa «Descargar»: se añade a la cola y se baja sola, sin que tengas que verla. Al terminar aparece en tu carpeta y también aquí, para verla sin conexión.")}
        </p>
        <button onClick={props.onExplore} className="mt-4 h-11 rounded-full bg-accent px-5 text-[14.5px] font-medium text-white">
          {t("Buscar algo que descargar")}
        </button>
      </div>
    );
  }
  const pending = items.filter((x) => x.state !== "done");
  const done = items.filter((x) => x.state === "done").sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  const active = pending.filter((x) => x.state === "downloading" || x.state === "queued");
  const paused = pending.filter((x) => x.state === "paused");
  const speed = pending.reduce((n, x) => n + (x.state === "downloading" ? (live[x.id]?.status?.downBps ?? 0) : 0), 0);
  const known = active.filter((x) => x.size);
  const left = known.reduce((n, x) => n + x.size! - (live[x.id]?.status?.fileDownloaded ?? x.done ?? 0), 0);
  const used = done.reduce((n, x) => n + (x.size ?? 0), 0);

  const row = (x: OfflineItem, i: number, last: number) => {
    const l = live[x.id];
    const st = l?.status ?? null;
    const pct = x.size ? Math.min(1, (st?.fileDownloaded ?? x.done ?? 0) / x.size) : 0;
    const waiting = x.state === "downloading" || x.state === "queued" || x.state === "paused";
    return (
      <div key={x.id} className="group flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-panel-2">
        <button onClick={() => props.onOpen(x.media.id)} className="shrink-0">
          <img src={x.media.cover} alt="" className="h-12 w-8 rounded-md object-cover" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14.5px]">
            {x.media.title} <span className="text-muted">· {epShort(x.media.id, x.episode)}</span>
          </p>
          <p className="flex flex-wrap items-center gap-x-3 text-[12.5px] text-muted">
            <span className={x.state === "error" || x.state === "missing" || l?.stalled ? "text-amber-500" : x.state === "done" ? "text-emerald-500" : ""}>
              {x.state === "downloading" && l?.stalled ? t("Esperando a que alguien lo comparta") : x.state === "queued" && x.tried?.length ? t("Probando otro resultado") : STATE_LABEL[x.state]}
            </span>
            {x.state === "downloading" && st && (
              <>
                <span>{Math.round(pct * 100)}%</span>
                <span>↓ {player.formatSpeed(st.downBps)}</span>
                <span className="flex items-center gap-1">
                  <Users size={12} /> {st.peers}
                </span>
                {st.downBps > 10240 && x.size ? <span>{t("quedan {time}", { time: eta((x.size - st.fileDownloaded) / st.downBps) })}</span> : null}
              </>
            )}
            {x.size ? <span>{formatSize(x.size)}</span> : null}
            {x.error && (x.state === "error" || x.state === "done") && (
              <span className="flex min-w-0 items-center gap-1 truncate text-amber-500" title={tErr(x.error)}>
                <AlertTriangle size={12} className="shrink-0" /> {tErr(x.error)}
              </span>
            )}
          </p>
          {waiting && x.size ? (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-panel-2 group-hover:bg-line">
              <div className={`h-full rounded-full transition-[width] duration-700 ${x.state === "paused" ? "bg-muted" : "bg-accent"}`} style={{ width: `${pct * 100}%` }} />
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {x.state === "done" && (
            <>
              <IconBtn title={t("Ver")} onClick={() => props.onPlay(x.media, x.episode)} accent>
                <Play size={15} fill="currentColor" />
              </IconBtn>
              {x.path && (
                <IconBtn title={t("Mostrar en la carpeta")} onClick={() => reveal(x.path!).catch(props.say)}>
                  <FolderSearch size={15} />
                </IconBtn>
              )}
            </>
          )}
          {(x.state === "downloading" || x.state === "queued") && (
            <IconBtn title={t("Pausar")} onClick={() => props.offline.setPaused(x.id, true)}>
              <Pause size={15} />
            </IconBtn>
          )}
          {x.state === "paused" && (
            <IconBtn title={t("Reanudar")} onClick={() => props.offline.setPaused(x.id, false)}>
              <Play size={15} />
            </IconBtn>
          )}
          {(x.state === "error" || x.state === "missing") && (
            <IconBtn title={t("Reintentar")} onClick={() => props.offline.retry(x.id)}>
              <RotateCw size={15} />
            </IconBtn>
          )}
          {waiting && last > 0 && (
            <>
              <IconBtn title={t("Descargar primero")} onClick={() => props.offline.first(x.id)} disabled={i === 0}>
                <ChevronsUp size={15} />
              </IconBtn>
              <IconBtn title={t("Subir en la cola")} onClick={() => props.offline.move(x.id, -1)} disabled={i === 0}>
                <ArrowUp size={15} />
              </IconBtn>
              <IconBtn title={t("Bajar en la cola")} onClick={() => props.offline.move(x.id, 1)} disabled={i === last}>
                <ArrowDown size={15} />
              </IconBtn>
            </>
          )}
          {sure === x.id ? (
            <button autoFocus onBlur={() => setSure(null)} onClick={() => props.offline.remove(x.id)} className="h-9 rounded-full bg-accent px-3 text-[12.5px] font-medium text-white">
              {t("Borrar el archivo")}
            </button>
          ) : (
            <IconBtn title={x.state === "done" ? t("Quitar y borrar el archivo") : t("Quitar de la cola")} onClick={() => (x.state === "done" ? setSure(x.id) : props.offline.remove(x.id))}>
              <Trash2 size={15} />
            </IconBtn>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {pending.length > 0 && (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[14px] text-muted">
            <span className="flex-1">
              {tn(active.length, "{n} por descargar", "{n} por descargar")}
              {speed > 1024 && ` · ↓ ${player.formatSpeed(speed)}`}
              {speed > 10240 && known.length === active.length && active.length > 0 && ` · ${t("quedan {time}", { time: eta(left / speed) })}`}
            </span>
            {active.length > 0 && (
              <Small icon={<Pause size={14} />} onClick={() => active.forEach((x) => props.offline.setPaused(x.id, true))}>
                {t("Pausar todo")}
              </Small>
            )}
            {paused.length > 0 && (
              <Small icon={<Play size={14} />} onClick={() => paused.forEach((x) => props.offline.setPaused(x.id, false))}>
                {t("Reanudar todo")}
              </Small>
            )}
          </div>
          <div className="mt-2 flex flex-col gap-1">{pending.map((x, i) => row(x, i, pending.length - 1))}</div>
        </>
      )}
      {done.length > 0 && (
        <>
          <div className={`flex flex-wrap items-center gap-2 text-[14px] text-muted ${pending.length ? "mt-5 border-t border-line pt-4" : "mt-2"}`}>
            <span className="flex-1">
              {tn(done.length, "{n} descargado", "{n} descargados")} · {t("{size} en disco", { size: formatSize(used) || "0 B" })}
            </span>
            <Small icon={<ListX size={15} />} onClick={() => props.offline.forget(done.filter((x) => x.moved !== false).map((x) => x.id))} title={t("Los archivos siguen en tu carpeta")}>
              {t("Vaciar la lista")}
            </Small>
          </div>
          <div className="mt-2 flex flex-col gap-1">{done.map((x, i) => row(x, i, 0))}</div>
        </>
      )}
      <p className="mt-3 text-[13px] text-muted/80">{t("Se descarga mientras la app está abierta y sigue por donde iba al volver a abrirla.")}</p>
    </>
  );
}

function Small(props: { icon: ReactNode; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button onClick={props.onClick} title={props.title} className="flex h-9 items-center gap-1.5 rounded-full bg-panel-2 px-3.5 text-[13.5px] text-text hover:text-accent">
      {props.icon} {props.children}
    </button>
  );
}

function IconBtn(props: { title: string; onClick: () => void; children: ReactNode; accent?: boolean; disabled?: boolean }) {
  return (
    <button
      onClick={props.onClick}
      title={props.title}
      disabled={props.disabled}
      className={`grid size-9 place-items-center rounded-full disabled:opacity-30 ${
        props.accent ? "bg-accent text-white" : "hover:bg-panel hover:text-accent"
      }`}
    >
      {props.children}
    </button>
  );
}

function SharingNow(props: { seeding: Seeding }) {
  const { seeds } = props.seeding;
  if (seeds.length === 0) return null;
  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[14px] font-medium">{t("Compartiendo ahora")}</p>
        <button onClick={props.seeding.stopAll} className="text-[13.5px] text-muted hover:text-accent">
          {t("Dejar de compartir todo")}
        </button>
      </div>
      <div className="flex flex-col gap-1">
        {seeds.map((x) => {
          const st = x.status;
          const ratio = st && st.fileLen ? st.uploaded / st.fileLen : 0;
          return (
            <div key={x.id} className="flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-panel-2">
              <img src={x.cover} alt="" className="h-12 w-8 rounded-md object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px]">
                  {x.series} <span className="text-muted">· {epShort(x.mediaId, x.episode)}</span>
                </p>
                <p className="flex flex-wrap gap-x-3 text-[12.5px] text-muted">
                  {st ? (
                    <>
                      <span className="flex items-center gap-1">
                        <Upload size={12} className={st.upBps > 1024 ? "uploading text-emerald-500" : ""} /> {player.formatSpeed(st.upBps)}
                      </span>
                      <span>{t("{size} subidos", { size: formatSize(st.uploaded) || "0 B" })}</span>
                      <span>{ratio.toFixed(2)}×</span>
                      <span className="flex items-center gap-1">
                        <Users size={12} /> {st.peers}
                      </span>
                      {!st.finished && <span>{t("descargando {n}%", { n: Math.round((st.fileDownloaded / (st.fileLen || 1)) * 100) })}</span>}
                    </>
                  ) : (
                    "…"
                  )}
                </p>
              </div>
              <button onClick={() => props.seeding.stop(x.id)} title={t("Dejar de compartir")} className="grid size-9 place-items-center rounded-full hover:bg-panel hover:text-accent">
                <Square size={13} fill="currentColor" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Consent(props: { onAccept: () => void; onCancel: () => void }) {
  const [ok, setOk] = useState(false);
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4 backdrop-blur-sm" onClick={props.onCancel}>
      <div onClick={(e) => e.stopPropagation()} className="fade-in w-full max-w-[520px] rounded-[28px] bg-panel p-7 shadow-soft">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-[21px] font-semibold">{t("¿Compartir con otras personas?")}</h2>
          <button onClick={props.onCancel} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-panel-2">
            <X size={18} />
          </button>
        </div>
        <ul className="mt-4 flex list-disc flex-col gap-2 pl-5 text-[14.5px] text-muted">
          <li>{t("Otras personas descargarán partes de episodios desde tu equipo.")}</li>
          <li>{t("Tu dirección IP será visible para quienes compartan el mismo episodio.")}</li>
          <li>{t("Usa tu subida de internet; si tu plan tiene límite de datos, también cuenta.")}</li>
          <li>{t("Eres responsable de lo que compartes: hazlo solo con contenido que tengas derecho a distribuir.")}</li>
          <li>{t("Tú eliges los límites y puedes retirar el permiso cuando quieras en esta pantalla.")}</li>
        </ul>
        <label className="mt-5 flex items-center gap-3 text-[15px]">
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="size-5 accent-[var(--atv-accent)]" />
          {t("Lo entiendo y quiero compartir")}
        </label>
        <div className="mt-6 flex justify-end gap-3">
          <button onClick={props.onCancel} className="h-11 rounded-full bg-panel-2 px-5 text-[15px]">
            {t("Ahora no")}
          </button>
          <button
            onClick={props.onAccept}
            disabled={!ok}
            className="h-11 rounded-full bg-accent px-5 text-[15px] font-medium text-white disabled:opacity-40"
          >
            {t("Aceptar y activar")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Card(props: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-[28px] bg-panel p-6 shadow-soft">
      <h2 className="mb-2 flex items-center gap-2 text-[19px] font-medium">
        <span className="text-accent">{props.icon}</span> {props.title}
      </h2>
      {props.children}
    </section>
  );
}

function Field(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="mt-5">
      <p className="mb-2 text-[14px] text-muted">{props.label}</p>
      {props.children}
      {props.hint && <p className="mt-2 text-[13px] text-muted/80">{props.hint}</p>}
    </div>
  );
}

function Toggle(props: { checked: boolean; onChange: (on: boolean) => void; label: string; text?: string }) {
  return (
    <button onClick={() => props.onChange(!props.checked)} className="mt-4 flex w-full items-start gap-4 text-left">
      <span
        className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors ${props.checked ? "bg-accent" : "bg-panel-2 ring-1 ring-line"}`}
      >
        <span className={`toggle-knob absolute top-1 size-5 rounded-full bg-white shadow ${props.checked ? "left-6" : "left-1"}`} />
      </span>
      <span>
        <span className="block text-[15px]">{props.label}</span>
        {props.text && <span className="mt-0.5 block text-[13.5px] text-muted">{props.text}</span>}
      </span>
    </button>
  );
}

/** Preset chips, plus a custom value in MB/s when `custom`. */
function Choice<T extends number | null>(props: { values: T[]; value: T; label: (v: T) => string; onPick: (v: T) => void; custom?: boolean }) {
  const preset = props.values.includes(props.value);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const showInput = props.custom && (editing || !preset);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex w-fit flex-wrap gap-1 rounded-full bg-panel-2/60 p-1">
        {props.values.map((v) => (
          <button
            key={String(v)}
            onClick={() => {
              setEditing(false);
              props.onPick(v);
            }}
            className={`h-10 rounded-full px-4 text-[14.5px] ${props.value === v && !editing ? "bg-accent text-white" : "hover:bg-panel-2"}`}
          >
            {props.label(v)}
          </button>
        ))}
        {props.custom && (
          <button
            onClick={() => {
              setText(props.value != null && props.value > 0 ? String(+(props.value / 1024).toFixed(2)) : "");
              setEditing(true);
            }}
            className={`h-10 rounded-full px-4 text-[14.5px] ${showInput ? "bg-accent text-white" : "hover:bg-panel-2"}`}
          >
            {!preset && !editing ? props.label(props.value) : t("Otro")}
          </button>
        )}
      </div>
      {showInput && editing && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const mb = parseFloat(text.replace(",", "."));
            if (mb > 0) props.onPick(Math.round(mb * 1024) as T);
            setEditing(false);
          }}
        >
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            inputMode="decimal"
            placeholder="MB/s"
            className="h-10 w-24 rounded-full border border-line bg-panel-2 px-4 text-[14.5px] outline-none focus:border-accent"
          />
          <span className="text-[14px] text-muted">MB/s</span>
          <button className="h-10 rounded-full bg-panel-2 px-4 text-[14px] hover:text-accent">{t("Aplicar")}</button>
        </form>
      )}
    </div>
  );
}
