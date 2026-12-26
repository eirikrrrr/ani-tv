// "Watch together": create or join a room on the local network, and the
// room itself (code, members, what is playing, chat, reactions).

import { Check, Copy, Crown, DoorOpen, Loader2, LogIn, Play, Send, ShieldCheck, Users, Wifi } from "lucide-react";
import { epLabel } from "../episodes";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { REACTIONS, type Member, type Room } from "../rooms";
import { fmtTime } from "../resume";
import { t } from "../i18n";

const STATUS: Record<Member["status"], string> = {
  idle: t("Conectado"),
  loading: t("Cargando"),
  ready: t("Listo"),
  playing: t("Viendo"),
};

export function RoomView(props: {
  room: Room;
  name: string;
  onName: (n: string) => void;
  notify: (text: string) => void;
  /** local drift from the host (s), guests only */
  drift: number | null;
  /** a guest not watching: open what the room plays */
  onWatch: (() => void) | null;
}) {
  const r = props.room;
  if (!r.room) return <Lobby {...props} />;
  return <InRoom {...props} />;
}

function Lobby(props: { room: Room; name: string; onName: (n: string) => void }) {
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (kind: "create" | "join") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "create") await props.room.create();
      else await props.room.join(code, address.trim() || null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="fade-in flex max-w-[820px] flex-col gap-5">
      <div>
        <h1 className="text-[26px] font-medium">{t("Ver juntos")}</h1>
        <p className="mt-1 text-[14.5px] text-muted">
          {t("Mirad el mismo episodio a la vez, sincronizados y con chat, desde varios equipos de la misma red (casa, residencia, oficina).")}
        </p>
      </div>

      <Card>
        <label className="block text-[14px] text-muted">{t("Tu nombre en la sala")}</label>
        <input
          value={props.name}
          onChange={(e) => props.onName(e.target.value.slice(0, 40))}
          className="mt-1.5 h-12 w-full max-w-[360px] rounded-2xl border border-line bg-panel-2 px-4 text-[15px] outline-none focus:border-accent"
        />
      </Card>

      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <h2 className="flex items-center gap-2 text-[19px] font-medium">
            <Crown size={19} className="text-accent" /> {t("Crear una sala")}
          </h2>
          <p className="mt-1 text-[14px] text-muted">{t("Tú eliges qué se ve; los demás te siguen. Después, pon un episodio como siempre.")}</p>
          <button
            disabled={!!busy || !props.name.trim()}
            onClick={() => run("create")}
            className="mt-5 flex h-11 items-center gap-2 rounded-full bg-accent px-6 font-medium text-white disabled:opacity-50"
          >
            {busy === "create" ? <Loader2 size={16} className="animate-spin" /> : <Users size={16} />} {t("Crear sala")}
          </button>
        </Card>
        <Card>
          <h2 className="flex items-center gap-2 text-[19px] font-medium">
            <LogIn size={19} className="text-accent" /> {t("Entrar con un código")}
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run("join");
            }}
          >
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 7))}
              placeholder="ABC234"
              className="mt-4 h-12 w-full rounded-2xl border border-line bg-panel-2 px-4 font-mono text-[20px] tracking-[0.3em] uppercase outline-none focus:border-accent"
            />
            <details className="mt-2 text-[13.5px] text-muted">
              <summary className="cursor-pointer hover:text-text">{t("No la encuentra: escribir la dirección")}</summary>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="192.168.1.20:51234"
                className="mt-2 h-11 w-full rounded-2xl border border-line bg-panel-2 px-4 text-[15px] text-text outline-none focus:border-accent"
              />
            </details>
            <button
              disabled={!!busy || code.replace(/[\s-]/g, "").length !== 6 || !props.name.trim()}
              className="mt-4 flex h-11 items-center gap-2 rounded-full bg-accent px-6 font-medium text-white disabled:opacity-50"
            >
              {busy === "join" ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />} {busy === "join" ? t("Buscando la sala…") : t("Entrar")}
            </button>
          </form>
        </Card>
      </div>
      {error && <p className="text-[14.5px] text-amber-500">{error}</p>}

      <section className="flex gap-3 rounded-[28px] bg-panel p-6 text-[14px] text-muted shadow-soft">
        <ShieldCheck size={20} className="mt-0.5 shrink-0 text-emerald-500" />
        <div className="space-y-1.5">
          <p>{t("Las salas son privadas: solo entra quien tiene el código, y no aparecen en ninguna lista pública.")}</p>
          <p>{t("Cada uno descarga el episodio con su propia app; solo se comparte el momento del vídeo, el chat y las reacciones, y solo dentro de tu red local.")}</p>
          <p>{t("La primera vez, Windows pedirá permiso en el firewall: acéptalo para redes privadas.")}</p>
        </div>
      </section>
    </div>
  );
}

function InRoom(props: { room: Room; name: string; notify: (text: string) => void; drift: number | null; onWatch: (() => void) | null }) {
  const r = props.room;
  const info = r.room!;
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [r.chat.length]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      props.notify(t("No se pudo copiar"));
    }
  };
  const everyone: Member[] = [{ id: r.me, name: props.name, host: info.host, status: "idle", progress: 0, seen: Date.now() }, ...r.members];
  const sync = r.hostSync;

  return (
    <div className="fade-in grid max-w-[1100px] gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-5">
        <section className="rounded-[28px] bg-panel p-6 shadow-soft">
          <p className="flex items-center gap-2 text-[13px] font-semibold tracking-[0.15em] text-accent uppercase">
            <Wifi size={14} /> {info.host ? t("Tu sala") : t("Sala de {name}", { name: info.hostName || t("tu red") })}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="font-mono text-[40px] font-semibold tracking-[0.25em]">{info.code}</span>
            <button onClick={copy} title={t("Copiar el código")} className="grid size-11 place-items-center rounded-full bg-panel-2 hover:text-accent">
              {copied ? <Check size={18} /> : <Copy size={18} />}
            </button>
            <button
              onClick={r.leave}
              className="ml-auto flex h-11 items-center gap-2 rounded-full bg-panel-2 px-5 text-[15px] hover:text-accent"
            >
              <DoorOpen size={17} /> {info.host ? t("Cerrar la sala") : t("Salir")}
            </button>
          </div>
          {info.host && info.address && (
            <p className="mt-2 text-[13.5px] text-muted">{t("Si no la encuentran con el código, que escriban la dirección {address}", { address: info.address })}</p>
          )}
        </section>

        <section className="rounded-[28px] bg-panel p-6 shadow-soft">
          <h2 className="text-[17px] font-medium">{t("Qué se ve")}</h2>
          {r.current ? (
            <div className="mt-4 flex items-center gap-4">
              <img src={r.current.media.cover} alt="" className="h-20 w-14 rounded-xl object-cover" />
              <div className="min-w-0">
                <p className="truncate text-[16px] font-medium">{r.current.media.title}</p>
                <p className="text-[14px] text-muted">{epLabel(r.current.media.id, r.current.episode)}</p>
                {!info.host && sync && (
                  <p className="mt-1 text-[13px] text-muted">
                    {sync.playing ? t("Reproduciendo") : t("En pausa")} · {fmtTime(sync.pos)}
                    {props.drift != null && (
                      <span className={Math.abs(props.drift) <= 1.5 ? "text-emerald-500" : "text-amber-500"}>
                        {" · "}
                        {Math.abs(props.drift) <= 1.5 ? t("en sync") : t("{s} s, resincronizando", { s: (props.drift > 0 ? "+" : "") + props.drift.toFixed(1) })}
                      </span>
                    )}
                  </p>
                )}
                {props.onWatch && (
                  <button onClick={props.onWatch} className="mt-3 flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-[14.5px] font-medium text-white">
                    <Play size={15} fill="currentColor" /> {t("Ver con la sala")}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-2 text-[14.5px] text-muted">
              {info.host ? t("Pon cualquier episodio: empezará para todos los de la sala.") : t("Esperando a que el anfitrión ponga un episodio…")}
            </p>
          )}
        </section>

        <section className="rounded-[28px] bg-panel p-6 shadow-soft">
          <h2 className="text-[17px] font-medium">{t("En la sala · {n}", { n: everyone.length })}</h2>
          <div className="mt-3 flex flex-col gap-1">
            {everyone.map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-2xl px-2 py-2">
                <span className="grid size-9 place-items-center rounded-full bg-accent-soft text-[14px] font-semibold text-accent uppercase">
                  {m.name.slice(0, 1) || "?"}
                </span>
                <span className="min-w-0 flex-1 truncate text-[15px]">
                  {m.name}
                  {m.id === r.me && <span className="text-muted"> · {t("tú")}</span>}
                </span>
                {m.host && <Crown size={15} className="text-amber-500" aria-label={t("Anfitrión")} />}
                {m.id !== r.me && (
                  <span className="rounded-full bg-panel-2 px-2.5 py-1 text-[12.5px] text-muted">
                    {STATUS[m.status]}
                    {m.status === "loading" && m.progress > 0 ? ` ${Math.round(m.progress * 100)}%` : ""}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* chat */}
      <section className="flex h-[min(640px,calc(100vh-140px))] flex-col overflow-hidden rounded-[28px] bg-panel shadow-soft">
        <h2 className="border-b border-line px-5 py-4 text-[17px] font-medium">{t("Chat")}</h2>
        <div ref={list} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-4">
          {r.chat.map((c) =>
            c.system ? (
              <p key={c.key} className="text-center text-[12.5px] text-muted">
                {c.text}
              </p>
            ) : (
              <div key={c.key} className={`flex flex-col ${c.id === r.me ? "items-end" : "items-start"}`}>
                {c.id !== r.me && <span className="px-2 text-[12px] text-muted">{c.name}</span>}
                <span className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[14.5px] break-words ${c.id === r.me ? "bg-accent text-white" : "bg-panel-2"}`}>
                  {c.text}
                </span>
              </div>
            ),
          )}
        </div>
        <div className="flex justify-center gap-1 border-t border-line px-3 pt-2">
          {REACTIONS.map((e) => (
            <button key={e} onClick={() => r.react(e)} className="grid size-10 place-items-center rounded-full text-[20px] transition-transform hover:scale-125 hover:bg-panel-2">
              {e}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            r.say(text);
            setText("");
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("Escribe un mensaje…")}
            maxLength={500}
            className="h-11 min-w-0 flex-1 rounded-full border border-line bg-panel-2 px-4 text-[15px] outline-none focus:border-accent"
          />
          <button disabled={!text.trim()} title={t("Enviar")} className="grid size-11 place-items-center rounded-full bg-accent text-white disabled:opacity-50">
            <Send size={16} />
          </button>
        </form>
      </section>

      {/* floating reactions */}
      <div className="pointer-events-none fixed right-10 bottom-10 z-40 flex flex-col items-end gap-1">
        {r.reactions.map((x) => (
          <span key={x.key} className="reaction-float flex items-center gap-1.5 rounded-full bg-panel/90 px-3 py-1 text-[13px] shadow-soft">
            <span className="text-[22px]">{x.emoji}</span> {x.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function Card(props: { children: ReactNode }) {
  return <section className="rounded-[28px] bg-panel p-6 shadow-soft">{props.children}</section>;
}
