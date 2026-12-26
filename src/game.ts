// Pure game rules. Runs only in the host's browser; other players receive a filtered view.
export type Role = "MAFIA" | "DOCTOR" | "DETECTIVE" | "CITIZEN";
export type Phase = "lobby" | "night" | "day" | "vote" | "ended";
export type Player = { id: string; name: string; alive: boolean; host: boolean; online: boolean; role?: Role };
export type Room = {
  code: string;
  players: Player[];
  phase: Phase;
  round: number;
  message: string;
  winner?: "MAFIA" | "TOWN";
  night: { mafia: Record<string, string>; doctor?: string; detective?: string };
  votes: Record<string, string>; // voter -> target id or "skip"
  checks: Record<string, { name: string; mafia: boolean }[]>; // detective id -> results
  log: string[];
};

export type PublicPlayer = { id: string; name: string; alive: boolean; host: boolean; online: boolean; role?: Role; acted?: boolean };
export type View = {
  roomCode: string;
  phase: Phase;
  round: number;
  message: string;
  winner?: "MAFIA" | "TOWN";
  players: PublicPlayer[];
  me: { id: string; name: string; role?: Role; alive: boolean; host: boolean };
  myTarget?: string;
  mafiaPicks?: Record<string, string>; // teammates' picks, only for mafia
  checks?: { name: string; mafia: boolean }[];
  votes?: Record<string, string>; // revealed during vote
  waitingOn: number;
  log: string[];
};

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 12;

export function newRoom(code: string, hostId: string, hostName: string): Room {
  return {
    code, phase: "lobby", round: 0, message: "The circle gathers.", players: [{ id: hostId, name: hostName, alive: true, host: true, online: true }],
    night: { mafia: {} }, votes: {}, checks: {}, log: [],
  };
}

export function dealRoles(n: number, rand = Math.random): Role[] {
  const mafia = n >= 9 ? 3 : n >= 6 ? 2 : 1;
  const r: Role[] = Array(mafia).fill("MAFIA");
  r.push("DOCTOR", "DETECTIVE");
  while (r.length < n) r.push("CITIZEN");
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}

const alive = (r: Room) => r.players.filter((p) => p.alive);
const byId = (r: Room, id?: string) => r.players.find((p) => p.id === id);

export function start(r: Room, rand = Math.random): string | null {
  if (r.phase !== "lobby" && r.phase !== "ended") return "Game already running";
  if (r.players.length < MIN_PLAYERS) return `Need at least ${MIN_PLAYERS} players`;
  const roles = dealRoles(r.players.length, rand);
  r.players.forEach((p, i) => { p.role = roles[i]; p.alive = true; });
  r.round = 1; r.winner = undefined; r.checks = {}; r.log = [];
  toNight(r);
  return null;
}

function toNight(r: Room) {
  r.phase = "night"; r.night = { mafia: {} }; r.votes = {};
  r.message = `Night ${r.round}. The city falls silent.`;
}

/** Who still has to act this phase (alive players with a job). */
export function pending(r: Room): string[] {
  if (r.phase === "night") {
    return alive(r).filter((p) =>
      (p.role === "MAFIA" && !r.night.mafia[p.id]) ||
      (p.role === "DOCTOR" && !r.night.doctor) ||
      (p.role === "DETECTIVE" && !r.night.detective)).map((p) => p.id);
  }
  if (r.phase === "vote") return alive(r).filter((p) => !r.votes[p.id]).map((p) => p.id);
  return [];
}

export function act(r: Room, actorId: string, target: string): string | null {
  const p = byId(r, actorId);
  if (!p || !p.alive) return "You can't act";
  if (r.phase === "night") {
    const t = byId(r, target);
    if (!t || !t.alive) return "Pick someone alive";
    if (p.role === "MAFIA") { if (t.role === "MAFIA") return "That's your own"; r.night.mafia[p.id] = target; }
    else if (p.role === "DOCTOR") r.night.doctor = target;
    else if (p.role === "DETECTIVE") { if (target === p.id) return "Pick someone else"; r.night.detective = target; }
    else return "Citizens sleep at night";
    if (!pending(r).length) resolveNight(r);
    return null;
  }
  if (r.phase === "vote") {
    if (target !== "skip") { const t = byId(r, target); if (!t || !t.alive) return "Pick someone alive"; }
    r.votes[p.id] = target;
    if (!pending(r).length) resolveVote(r);
    return null;
  }
  return "Nothing to do right now";
}

export function mafiaChoice(r: Room): string | undefined {
  const tally: Record<string, number> = {};
  for (const t of Object.values(r.night.mafia)) tally[t] = (tally[t] || 0) + 1;
  const best = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  if (!best.length) return undefined;
  if (best.length > 1 && best[0][1] === best[1][1]) {
    // tie: the most senior mafia member (first in the list) decides
    const lead = r.players.find((p) => p.alive && p.role === "MAFIA" && r.night.mafia[p.id]);
    return lead ? r.night.mafia[lead.id] : best[0][0];
  }
  return best[0][0];
}

export function resolveNight(r: Room) {
  if (r.phase !== "night") return;
  const det = alive(r).find((p) => p.role === "DETECTIVE");
  if (det && r.night.detective) {
    const t = byId(r, r.night.detective)!;
    (r.checks[det.id] ||= []).push({ name: t.name, mafia: t.role === "MAFIA" });
  }
  const target = mafiaChoice(r);
  let msg: string;
  if (!target) msg = "Dawn. Nobody was attacked last night.";
  else if (target === r.night.doctor) msg = `Dawn. Someone was attacked, but the doctor got there in time.`;
  else { const v = byId(r, target)!; v.alive = false; msg = `Dawn. ${v.name} was found dead.`; }
  r.log.push(`Night ${r.round}: ${msg.replace("Dawn. ", "")}`);
  r.message = msg;
  if (!checkWin(r)) r.phase = "day";
}

export function startVote(r: Room) {
  if (r.phase !== "day") return;
  r.phase = "vote"; r.votes = {}; r.message = "The town votes. Choose who to send away.";
}

export function resolveVote(r: Room) {
  if (r.phase !== "vote") return;
  const tally: Record<string, number> = {};
  for (const t of Object.values(r.votes)) tally[t] = (tally[t] || 0) + 1;
  const best = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  let msg: string;
  if (!best.length || best[0][0] === "skip" || (best.length > 1 && best[0][1] === best[1][1])) msg = "The town couldn't agree. Nobody leaves today.";
  else { const v = byId(r, best[0][0])!; v.alive = false; msg = `The town sent ${v.name} away. ${roleReveal(v.role!)}`; }
  r.log.push(`Day ${r.round}: ${msg}`);
  r.message = msg;
  if (!checkWin(r)) { r.round++; toNight(r); r.message = msg + ` Night ${r.round} falls.`; }
}

const roleReveal = (role: Role) => role === "MAFIA" ? "They were mafia." : role === "CITIZEN" ? "They were just a citizen." : `They were the ${role.toLowerCase()}.`;

export function checkWin(r: Room): boolean {
  const a = alive(r), m = a.filter((p) => p.role === "MAFIA").length;
  if (m === 0) r.winner = "TOWN"; else if (m >= a.length - m) r.winner = "MAFIA"; else return false;
  r.phase = "ended";
  r.message = (r.message ? r.message + " " : "") + (r.winner === "TOWN" ? "The town is safe. The mafia is gone." : "The mafia owns the night now.");
  r.log.push(r.winner === "TOWN" ? "Town wins." : "Mafia wins.");
  return true;
}

export function addPlayer(r: Room, id: string, name: string): string | null {
  const back = r.players.find((p) => p.id === id);
  if (back) { back.online = true; return null; }
  if (r.phase !== "lobby") return "Game already started";
  if (r.players.length >= MAX_PLAYERS) return "Room is full";
  let n = name.trim().slice(0, 18) || "Guest";
  while (r.players.some((p) => p.name.toLowerCase() === n.toLowerCase())) n += "·";
  r.players.push({ id, name: n, alive: true, host: false, online: true });
  return null;
}

export function dropPlayer(r: Room, id: string) {
  const i = r.players.findIndex((p) => p.id === id);
  if (i < 0) return;
  if (r.phase === "lobby") r.players.splice(i, 1);
  else r.players[i].online = false;
}

export function kick(r: Room, id: string) {
  const p = byId(r, id);
  if (!p || p.host) return;
  if (r.phase === "lobby") { r.players = r.players.filter((x) => x.id !== id); return; }
  p.alive = false; r.log.push(`${p.name} left the game.`);
  if (r.phase === "night" && !pending(r).length) resolveNight(r);
  else if (r.phase === "vote" && !pending(r).length) resolveVote(r);
  else checkWin(r);
}

export function backToLobby(r: Room) {
  r.phase = "lobby"; r.round = 0; r.winner = undefined; r.message = "The circle gathers again.";
  r.players = r.players.filter((p) => p.online);
  r.players.forEach((p) => { p.alive = true; p.role = undefined; });
}

/** What one player is allowed to see. Roles stay secret until death or the end. */
export function view(r: Room, id: string): View {
  const me = byId(r, id)!;
  const waiting = pending(r);
  const ended = r.phase === "ended";
  const players: PublicPlayer[] = r.players.map((p) => ({
    id: p.id, name: p.name, alive: p.alive, host: p.host, online: p.online,
    role: ended || !p.alive || p.id === id || (me.role === "MAFIA" && p.role === "MAFIA") ? p.role : undefined,
    acted: (r.phase === "night" || r.phase === "vote") ? !waiting.includes(p.id) : undefined,
  }));
  let myTarget: string | undefined;
  if (r.phase === "night") myTarget = me.role === "MAFIA" ? r.night.mafia[id] : me.role === "DOCTOR" ? r.night.doctor : me.role === "DETECTIVE" ? r.night.detective : undefined;
  if (r.phase === "vote") myTarget = r.votes[id];
  return {
    roomCode: r.code, phase: r.phase, round: r.round, message: r.message, winner: r.winner, players,
    me: { id, name: me.name, role: me.role, alive: me.alive, host: me.host }, myTarget,
    mafiaPicks: me.role === "MAFIA" && r.phase === "night" ? { ...r.night.mafia } : undefined,
    checks: me.role === "DETECTIVE" ? r.checks[id] || [] : undefined,
    votes: r.phase === "vote" ? Object.fromEntries(Object.keys(r.votes).map((k) => [k, "✓"])) : undefined,
    waitingOn: waiting.length,
    log: r.log.slice(-8),
  };
}
