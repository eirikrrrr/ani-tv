// Watch together on the local network (F2-A). The Rust side only relays
// JSON lines between the members (core/src/room.rs); the meaning lives here.
//
// The host is in charge: it announces what is played ("play") and where
// ("sync", every 2 s and on pause / seek). Each guest opens the same
// release with its own torrent and follows the host's position. Members
// say hello when they arrive (everybody answers once with its own hello),
// report their status every few seconds, and disappear after 15 s of
// silence. Chat and reactions travel to everybody.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { inTauri } from "./discord";
import { t, tErr } from "./i18n";
import type { OfflineRelease } from "./offline";
import { newId } from "./sources";
import type { Saved } from "./store";

export type MemberStatus = "idle" | "loading" | "ready" | "playing";
export type Member = { id: string; name: string; host: boolean; status: MemberStatus; progress: number; seen: number };

/** What the room watches: the series, the episode and the exact release. */
export type RoomPlay = { media: Saved; episode: number; release: OfflineRelease & { url: string | null } };

export type ChatLine = { key: string; id: string; name: string; text: string; at: number; system?: boolean };
export type Reaction = { key: string; name: string; emoji: string };

type Msg =
  | { type: "hello"; id: string; name: string; host: boolean; reply?: boolean }
  | { type: "status"; id: string; name: string; host: boolean; status: MemberStatus; progress: number }
  | { type: "play"; id: string; play: RoomPlay }
  | { type: "sync"; id: string; playing: boolean; pos: number; seq: number }
  | { type: "chat"; id: string; name: string; text: string; at: number }
  | { type: "react"; id: string; name: string; emoji: string }
  | { type: "bye"; id: string }
  | { type: "close"; id: string };

export type RoomInfo = { code: string; address: string | null; host: boolean; hostName: string | null };
export type HostSync = { playing: boolean; pos: number; at: number };

export const REACTIONS = ["❤️", "😂", "😮", "😭", "🔥", "👏"];
const STALE_MS = 15_000;
const MAX_CHAT = 200;

const msgOf = (e: unknown) => tErr(typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri) throw new Error(t("Las salas solo funcionan en la app de escritorio"));
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw new Error(msgOf(e));
  }
}

export function useRoom(opts: {
  name: string;
  /** a guest: the host started an episode */
  onPlay: (p: RoomPlay) => void;
  /** a guest: the host's position changed */
  onSync: (s: HostSync) => void;
  notify: (text: string) => void;
}) {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [hostSync, setHostSync] = useState<HostSync | null>(null);
  const [current, setCurrent] = useState<RoomPlay | null>(null);
  const currentRef = useRef<RoomPlay | null>(null);
  const me = useRef(newId() + newId());
  const roomRef = useRef(room);
  roomRef.current = room;
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const status = useRef<{ status: MemberStatus; progress: number }>({ status: "idle", progress: 0 });
  const lastPlay = useRef<RoomPlay | null>(null);
  const lastSync = useRef<{ playing: boolean; pos: number; seq: number } | null>(null);
  const seq = useRef(0);
  const answered = useRef(new Set<string>());
  /** members already announced (for the "entered" line) */
  const known = useRef(new Set<string>());

  const send = useCallback((m: Msg) => {
    if (!roomRef.current) return;
    call("room_send", { text: JSON.stringify(m) }).catch(() => {});
  }, []);

  const system = (text: string) =>
    setChat((c) => [...c, { key: newId(), id: "", name: "", text, at: Date.now(), system: true }].slice(-MAX_CHAT));

  const upsert = (id: string, p: Partial<Member> & { name: string; host: boolean }) =>
    setMembers((ms) => {
      const i = ms.findIndex((m) => m.id === id);
      if (i < 0) return [...ms, { id, status: "idle", progress: 0, seen: Date.now(), ...p }];
      const c = [...ms];
      c[i] = { ...c[i], ...p, seen: Date.now() };
      return c;
    });

  // ---- incoming -----------------------------------------------------------
  useEffect(() => {
    if (!inTauri) return;
    const onMsg = listen<string>("room-msg", (e) => {
      let m: Msg;
      try {
        m = JSON.parse(e.payload) as Msg;
      } catch {
        return;
      }
      if (!m || typeof m !== "object" || !("type" in m) || ("id" in m && m.id === me.current)) return;
      const r = roomRef.current;
      if (!r) return;
      switch (m.type) {
        case "hello": {
          const seen = known.current.has(m.id);
          known.current.add(m.id);
          upsert(m.id, { name: String(m.name).slice(0, 40), host: !!m.host });
          if (!seen && !m.reply) system(t("{name} entró en la sala", { name: String(m.name).slice(0, 40) }));
          // answer once, so the newcomer knows everybody
          if (!answered.current.has(m.id)) {
            answered.current.add(m.id);
            send({ type: "hello", id: me.current, name: optsRef.current.name, host: r.host, reply: true });
            if (r.host && lastPlay.current) send({ type: "play", id: me.current, play: lastPlay.current });
            if (r.host && lastSync.current) send({ type: "sync", id: me.current, ...lastSync.current });
          }
          break;
        }
        case "status":
          upsert(m.id, { name: String(m.name).slice(0, 40), host: !!m.host, status: m.status, progress: Number(m.progress) || 0 });
          break;
        case "play": {
          if (r.host) break; // only the host decides
          // sent again to every newcomer: the members already watching it keep going
          const c = currentRef.current;
          const p = m.play;
          if (c && c.media.id === p.media.id && c.episode === p.episode && c.release.title === p.release.title) break;
          currentRef.current = p;
          setCurrent(p);
          optsRef.current.onPlay(p);
          break;
        }
        case "sync": {
          if (r.host) break;
          const s = { playing: !!m.playing, pos: Number(m.pos) || 0, at: Date.now() };
          setHostSync(s);
          optsRef.current.onSync(s);
          break;
        }
        case "chat":
          setChat((c) => [...c, { key: newId(), id: m.id, name: String(m.name).slice(0, 40), text: String(m.text).slice(0, 500), at: Date.now() }].slice(-MAX_CHAT));
          break;
        case "react":
          if (REACTIONS.includes(m.emoji)) {
            const key = newId();
            setReactions((rs) => [...rs, { key, name: String(m.name).slice(0, 40), emoji: m.emoji }].slice(-20));
            setTimeout(() => setReactions((rs) => rs.filter((x) => x.key !== key)), 3500);
          }
          break;
        case "bye":
          setMembers((ms) => {
            const who = ms.find((x) => x.id === m.id);
            if (who) system(t("{name} salió de la sala", { name: who.name }));
            return ms.filter((x) => x.id !== m.id);
          });
          break;
        case "close":
          if (!r.host) {
            optsRef.current.notify(t("El anfitrión cerró la sala"));
            reset();
          }
          break;
      }
    });
    const onClosed = listen("room-closed", () => {
      if (!roomRef.current) return;
      optsRef.current.notify(t("Se perdió la conexión con la sala"));
      reset();
    });
    return () => {
      onMsg.then((f) => f());
      onClosed.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reset = () => {
    setRoom(null);
    setMembers([]);
    setHostSync(null);
    setCurrent(null);
    currentRef.current = null;
    lastPlay.current = null;
    lastSync.current = null;
    answered.current.clear();
    known.current.clear();
  };

  // ---- presence: status every 5 s, drop the silent ones ---------------------
  useEffect(() => {
    if (!room) return;
    const tick = () => {
      send({ type: "status", id: me.current, name: optsRef.current.name, host: room.host, ...status.current });
      setMembers((ms) => ms.filter((m) => Date.now() - m.seen < STALE_MS));
    };
    tick();
    const timer = setInterval(tick, 5000);
    return () => clearInterval(timer);
  }, [room, send]);

  // ---- actions ----------------------------------------------------------------
  const enter = (r: RoomInfo) => {
    reset();
    setRoom(r);
    roomRef.current = r;
    setChat([]);
    system(r.host ? t("Sala creada. Comparte el código {code} con quien esté en tu red.", { code: r.code }) : t("Entraste en la sala {code}.", { code: r.code }));
    send({ type: "hello", id: me.current, name: optsRef.current.name, host: r.host });
  };

  const create = async () => {
    const j = await call<{ code: string; address: string | null }>("room_create", { name: optsRef.current.name });
    enter({ code: j.code, address: j.address, host: true, hostName: optsRef.current.name });
  };
  const join = async (code: string, address: string | null) => {
    const j = await call<{ code: string; hostName: string | null }>("room_join", { code, address: address || null });
    enter({ code: j.code, address: null, host: false, hostName: j.hostName });
  };
  const leave = async () => {
    const r = roomRef.current;
    if (!r) return;
    send(r.host ? { type: "close", id: me.current } : { type: "bye", id: me.current });
    // let the last message go out before the connection closes
    await new Promise((res) => setTimeout(res, 150));
    await call("room_leave").catch(() => {});
    reset();
  };

  const say = (text: string) => {
    const r = roomRef.current;
    const clean = text.trim().slice(0, 500);
    if (!r || !clean) return;
    const m = { type: "chat" as const, id: me.current, name: optsRef.current.name, text: clean, at: Date.now() };
    send(m);
    setChat((c) => [...c, { key: newId(), id: me.current, name: m.name, text: clean, at: m.at }].slice(-MAX_CHAT));
  };
  const react = (emoji: string) => {
    if (!roomRef.current || !REACTIONS.includes(emoji)) return;
    send({ type: "react", id: me.current, name: optsRef.current.name, emoji });
    const key = newId();
    setReactions((rs) => [...rs, { key, name: optsRef.current.name, emoji }].slice(-20));
    setTimeout(() => setReactions((rs) => rs.filter((x) => x.key !== key)), 3500);
  };

  /** host: everybody plays this */
  const announce = useCallback(
    (p: RoomPlay) => {
      if (!roomRef.current?.host) return;
      lastPlay.current = p;
      lastSync.current = null;
      setCurrent(p);
      send({ type: "play", id: me.current, play: p });
    },
    [send],
  );
  /** host: where playback is */
  const sync = useCallback(
    (playing: boolean, pos: number) => {
      if (!roomRef.current?.host) return;
      const s = { playing, pos: Math.round(pos * 100) / 100, seq: ++seq.current };
      lastSync.current = s;
      send({ type: "sync", id: me.current, ...s });
    },
    [send],
  );
  const setStatus = useCallback((s: MemberStatus, progress = 0) => {
    status.current = { status: s, progress };
  }, []);

  return { room, me: me.current, members, chat, reactions, hostSync, current, create, join, leave, say, react, announce, sync, setStatus };
}

export type Room = ReturnType<typeof useRoom>;
