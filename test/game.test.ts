// Plays many random games through the rules and checks they always end correctly.
import * as G from "../src/game";

let failures = 0;
const check = (ok: boolean, msg: string) => { if (!ok) { failures++; console.error("FAIL:", msg); } };

// 1. role deal sizes
for (let n = G.MIN_PLAYERS; n <= G.MAX_PLAYERS; n++) {
  const r = G.dealRoles(n);
  const m = r.filter((x) => x === "MAFIA").length;
  check(r.length === n, `deal size ${n}`);
  check(m >= 1 && m < n / 2, `mafia count sane for ${n}: ${m}`);
  check(r.includes("DOCTOR") && r.includes("DETECTIVE"), `doctor+detective for ${n}`);
}

// 2. lobby rules
{
  const r = G.newRoom("ABCDE", "h", "Host");
  check(G.start(r) !== null, "can't start with 1 player");
  for (const n of ["a", "b", "c"]) G.addPlayer(r, n, "P" + n);
  G.addPlayer(r, "d", "pa"); // duplicate name, different case
  check(r.players.find((p) => p.id === "d")!.name !== "pa", "duplicate names get changed");
  check(G.start(r) === null, "starts with 5");
  check(G.addPlayer(r, "late", "Late") !== null, "can't join mid-game");
  // secrets: a citizen never sees other roles while they're alive
  const citizen = r.players.find((p) => p.role === "CITIZEN");
  if (citizen) {
    const v = G.view(r, citizen.id);
    check(v.players.filter((p) => p.role && p.id !== citizen.id).length === 0, "citizen sees no roles");
    check(v.mafiaPicks === undefined && v.checks === undefined, "citizen sees no mafia picks or checks");
  }
  const mafia = r.players.find((p) => p.role === "MAFIA")!;
  check(G.view(r, mafia.id).players.filter((p) => p.role && p.role !== "MAFIA").length === 0, "mafia sees only mafia roles");
}

// 3. doctor save works
{
  const r = G.newRoom("X", "a", "A");
  ["b", "c", "d"].forEach((id) => G.addPlayer(r, id, id));
  G.start(r);
  const m = r.players.find((p) => p.role === "MAFIA")!;
  const doc = r.players.find((p) => p.role === "DOCTOR")!;
  const det = r.players.find((p) => p.role === "DETECTIVE")!;
  const victim = r.players.find((p) => p.role !== "MAFIA")!;
  G.act(r, m.id, victim.id); G.act(r, doc.id, victim.id); G.act(r, det.id, m.id);
  check(r.phase === "day", "night resolves when everyone acted");
  check(victim.alive, "doctor saved the victim");
  check(G.view(r, det.id).checks![0].mafia === true, "detective learns the truth");
}

// 4. random full games always finish with a correct winner
const rand = (() => { let s = 42; return () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32); })();
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
let townWins = 0, mafiaWins = 0;
for (let game = 0; game < 2000; game++) {
  const n = G.MIN_PLAYERS + Math.floor(rand() * (G.MAX_PLAYERS - G.MIN_PLAYERS + 1));
  const r = G.newRoom("G", "p0", "p0");
  for (let i = 1; i < n; i++) G.addPlayer(r, "p" + i, "p" + i);
  G.start(r, rand);
  let steps = 0;
  while (r.phase !== "ended" && steps++ < 500) {
    if (r.phase === "night") {
      const id = pick(G.pending(r));
      const me = r.players.find((p) => p.id === id)!;
      const opts = r.players.filter((p) => p.alive && (me.role === "MAFIA" ? p.role !== "MAFIA" : me.role === "DETECTIVE" ? p.id !== id : true));
      if (rand() < 0.05) { G.resolveNight(r); continue; } // host forces
      check(G.act(r, id, pick(opts).id) === null, "valid night action accepted");
    } else if (r.phase === "day") G.startVote(r);
    else if (r.phase === "vote") {
      const id = pick(G.pending(r));
      const opts = [...r.players.filter((p) => p.alive && p.id !== id).map((p) => p.id), "skip"];
      check(G.act(r, id, pick(opts)) === null, "valid vote accepted");
    }
  }
  check(r.phase === "ended", `game ${game} ended (steps ${steps})`);
  const a = r.players.filter((p) => p.alive), m = a.filter((p) => p.role === "MAFIA").length;
  if (r.winner === "TOWN") { townWins++; check(m === 0, "town win means no mafia left"); }
  else { mafiaWins++; check(m >= a.length - m, "mafia win means mafia >= town"); }
  // everyone sees every role at the end
  check(G.view(r, "p0").players.every((p) => p.role), "roles revealed at the end");
}
console.log(`2000 random games: town ${townWins}, mafia ${mafiaWins}`);
console.log(failures ? `${failures} failures` : "all checks passed");
process.exit(failures ? 1 : 0);
