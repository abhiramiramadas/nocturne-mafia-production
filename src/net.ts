// Peer-to-peer rooms: the host's browser keeps the real game state and sends each
// player only what they may see. Uses PeerJS's free public signalling server, so
// the whole game runs from a static website with no backend.
import Peer, { DataConnection } from "peerjs";
import * as G from "./game";

export type Msg =
  | { t: "hello"; pid: string; name: string }
  | { t: "act"; target: string }
  | { t: "view"; view: G.View }
  | { t: "error"; error: string }
  | { t: "narrate"; text: string };

const PREFIX = "nocturne-v1-";
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const makeCode = () => Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join("");

export function playerId(): string {
  try {
    // per tab: survives a reload (so you rejoin as yourself), but two tabs are two players
    let id = sessionStorage.getItem("nocturne-pid");
    if (!id) { id = crypto.randomUUID(); sessionStorage.setItem("nocturne-pid", id); }
    return id;
  } catch { return crypto.randomUUID(); }
}

type Listener = { onView: (v: G.View) => void; onError: (e: string) => void; onNarrate: (t: string) => void; onClosed: () => void };

export class HostSession {
  room: G.Room;
  private peer: Peer;
  private conns = new Map<string, { conn: DataConnection; pid: string }>();
  constructor(public me: string, name: string, private l: Listener, onReady: (code: string) => void, attempt = 0) {
    const code = makeCode();
    this.room = G.newRoom(code, me, name.trim().slice(0, 18) || "Host");
    this.peer = new Peer(PREFIX + code);
    this.peer.on("open", () => { onReady(code); this.push(); });
    this.peer.on("error", (e: any) => {
      if (e?.type === "unavailable-id" && attempt < 4) { this.peer.destroy(); Object.assign(this, new HostSession(me, name, l, onReady, attempt + 1)); }
      else l.onError(friendly(e));
    });
    this.peer.on("connection", (conn) => {
      conn.on("data", (d) => this.receive(conn, d as Msg));
      conn.on("close", () => { const c = this.conns.get(conn.peer); if (c) { this.conns.delete(conn.peer); G.dropPlayer(this.room, c.pid); this.push(); } });
    });
  }
  private receive(conn: DataConnection, m: Msg) {
    if (m.t === "hello") {
      const err = G.addPlayer(this.room, m.pid, m.name);
      if (err) { conn.send({ t: "error", error: err }); setTimeout(() => conn.close(), 300); return; }
      this.conns.set(conn.peer, { conn, pid: m.pid });
      this.push();
    } else if (m.t === "act") {
      const c = this.conns.get(conn.peer); if (!c) return;
      this.run(() => G.act(this.room, c.pid, m.target), c.pid);
    }
  }
  /** Run a rule change, report errors to whoever caused it, then send everyone a fresh view. */
  run(fn: () => string | null | void, who = this.me) {
    const before = this.room.phase;
    const err = fn();
    if (err) { if (who === this.me) this.l.onError(err); else this.sendTo(who, { t: "error", error: err }); }
    if (this.room.phase !== before) this.narrate(this.room.message);
    this.push();
  }
  act(target: string) { this.run(() => G.act(this.room, this.me, target)); }
  start() { this.run(() => G.start(this.room)); }
  startVote() { this.run(() => G.startVote(this.room)); }
  forceNight() { this.run(() => G.resolveNight(this.room)); }
  forceVote() { this.run(() => G.resolveVote(this.room)); }
  kick(id: string) {
    for (const [k, c] of this.conns) if (c.pid === id) { c.conn.send({ t: "error", error: "The host removed you." }); setTimeout(() => c.conn.close(), 300); this.conns.delete(k); }
    this.run(() => G.kick(this.room, id));
  }
  lobby() { this.run(() => G.backToLobby(this.room)); }
  private sendTo(pid: string, m: Msg) { for (const c of this.conns.values()) if (c.pid === pid && c.conn.open) c.conn.send(m); }
  private narrate(text: string) { this.l.onNarrate(text); for (const c of this.conns.values()) if (c.conn.open) c.conn.send({ t: "narrate", text }); }
  push() {
    this.l.onView(G.view(this.room, this.me));
    for (const c of this.conns.values()) if (c.conn.open && this.room.players.some((p) => p.id === c.pid)) c.conn.send({ t: "view", view: G.view(this.room, c.pid) });
  }
  close() { this.peer.destroy(); }
}

export class GuestSession {
  private peer: Peer;
  private conn?: DataConnection;
  constructor(pid: string, name: string, code: string, l: Listener) {
    this.peer = new Peer();
    let opened = false;
    // WebRTC can take a while (slow networks, background tabs), so be patient before giving up
    const slow = setTimeout(() => { if (!opened) l.onError("Still connecting…"); }, 8000);
    const fail = setTimeout(() => { if (!opened) { l.onError("Couldn't reach that room. Check the code, and that the host still has the page open."); this.peer.destroy(); } }, 30000);
    this.peer.on("open", () => {
      this.conn = this.peer.connect(PREFIX + code.trim().toUpperCase(), { reliable: true });
      this.conn.on("open", () => { opened = true; clearTimeout(fail); clearTimeout(slow); this.conn!.send({ t: "hello", pid, name }); });
      this.conn.on("data", (d) => { const m = d as Msg; if (m.t === "view") l.onView(m.view); else if (m.t === "error") l.onError(m.error); else if (m.t === "narrate") l.onNarrate(m.text); });
      this.conn.on("close", () => l.onClosed());
    });
    this.peer.on("error", (e: any) => { if (e?.type === "peer-unavailable") { clearTimeout(fail); clearTimeout(slow); l.onError("No room with that code. Check it with the host."); } else l.onError(friendly(e)); });
  }
  act(target: string) { this.conn?.send({ t: "act", target }); }
  close() { this.peer.destroy(); }
}

function friendly(e: any): string {
  const t = e?.type;
  if (t === "network" || t === "server-error" || t === "socket-error") return "Can't reach the game network. Check your internet and try again.";
  if (t === "browser-incompatible") return "This browser can't do live games. Try Chrome, Safari or Firefox.";
  return "Connection problem: " + (t || e?.message || "unknown");
}
