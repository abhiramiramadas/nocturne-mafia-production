import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AnimatePresence, motion } from "framer-motion";
import { GuestSession, HostSession, playerId } from "./net";
import type { PublicPlayer, Role, View } from "./game";
import { MIN_PLAYERS, MAX_PLAYERS } from "./game";
import "./styles.css";

let voiceOn = (() => { try { return localStorage.getItem("nocturne-voice") !== "off"; } catch { return true; } })();
function speak(text: string) {
  if (!voiceOn || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text); u.rate = 0.9; u.pitch = 0.72; speechSynthesis.speak(u);
}

const ROLE_INFO: Record<Role, { line: string; job: string; mark: string }> = {
  MAFIA: { line: "You belong to the shadows.", job: "Each night, choose someone to remove. By day, blend in.", mark: "♠" },
  DOCTOR: { line: "Your hands keep people breathing.", job: "Each night, choose one person to protect. It can be you.", mark: "♥" },
  DETECTIVE: { line: "You see what others hide.", job: "Each night, check one person. You'll learn if they're mafia.", mark: "♦" },
  CITIZEN: { line: "You have only your eyes and your voice.", job: "Sleep at night. By day, find the mafia and vote them out.", mark: "♣" },
};

type Session = HostSession | GuestSession;

function App() {
  const pid = useRef(playerId()).current;
  const params = new URLSearchParams(location.search);
  const [name, setName] = useState(() => { try { return localStorage.getItem("nocturne-name") || ""; } catch { return ""; } });
  const [code, setCode] = useState((params.get("room") || "").toUpperCase());
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [voice, setVoice] = useState(voiceOn);
  const [copied, setCopied] = useState(false);
  const session = useRef<Session | null>(null);
  const isHost = session.current instanceof HostSession;

  const listener = {
    onView: (v: View) => { setBusy(false); setError(""); setView(v); },
    onError: (e: string) => { if (!e.startsWith("Still")) setBusy(false); setError(e); setTimeout(() => setError(""), 5000); },
    onNarrate: (t: string) => speak(t),
    onClosed: () => { setError("The host closed the room."); setView(null); session.current = null; },
  };
  const remember = () => { try { localStorage.setItem("nocturne-name", name.trim()); } catch {} };
  const create = () => {
    if (!name.trim()) return setError("Enter your name first");
    remember(); setBusy(true);
    session.current = new HostSession(pid, name, listener, (c) => history.replaceState(null, "", `?room=${c}`));
  };
  const join = () => {
    if (!name.trim() || !code.trim()) return setError("Enter your name and the room code");
    remember(); setBusy(true);
    session.current = new GuestSession(pid, name, code, listener);
  };
  const leave = () => { session.current?.close(); session.current = null; setView(null); history.replaceState(null, "", location.pathname); };

  const prevPhase = useRef("");
  useEffect(() => {
    if (!view) return;
    if (prevPhase.current === "lobby" && view.phase === "night") setReveal(true);
    prevPhase.current = view.phase;
  }, [view?.phase]);
  useEffect(() => () => session.current?.close(), []);

  const toggleVoice = () => { voiceOn = !voiceOn; setVoice(voiceOn); try { localStorage.setItem("nocturne-voice", voiceOn ? "on" : "off"); } catch {} if (!voiceOn) speechSynthesis?.cancel(); };
  const share = async () => {
    const link = `${location.origin}${location.pathname}?room=${view?.roomCode}`;
    try { if (navigator.share) await navigator.share({ title: "Nocturne", text: "Join my Mafia game", url: link }); else { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } } catch {}
  };

  const toast = <AnimatePresence>{error && <motion.div className="toast" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{error}</motion.div>}</AnimatePresence>;

  if (!view) return (
    <main className="shell"><div className="grain" /><div className="moon" />
      <section className="hero">
        <p className="eyebrow">A SOCIAL DEDUCTION GAME</p>
        <h1>NOCTURNE</h1>
        <p className="tag">THE NIGHT HAS A MEMORY.</p>
        <div className="panel homepanel">
          <label>Your name</label>
          <input value={name} maxLength={18} onChange={(e) => setName(e.target.value)} placeholder="Enter your name" onKeyDown={(e) => e.key === "Enter" && (code ? join() : create())} />
          <button disabled={busy} onClick={create}>{busy && !code ? "OPENING…" : "CREATE A ROOM"}</button>
          <div className="or">OR</div>
          <div className="joinrow">
            <input value={code} maxLength={5} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ROOM CODE" />
            <button className="ghost" disabled={busy} onClick={join}>{busy && code ? "…" : "JOIN"}</button>
          </div>
        </div>
        <p className="tiny">{MIN_PLAYERS}–{MAX_PLAYERS} players · each on their own phone · no account</p>
        <details className="howto"><summary>How to play</summary>
          <p>Everyone gets a secret role. The <b>mafia</b> know each other. Each <b>night</b> the mafia pick someone to remove, the <b>doctor</b> protects someone, and the <b>detective</b> checks if someone is mafia.</p>
          <p>Each <b>day</b> you hear who died, argue it out (best in person or on a call), then <b>vote</b> someone out. The town wins when every mafia is gone. The mafia win when they equal the town.</p>
          <p>One person creates the room and keeps this page open. That browser runs the game.</p>
        </details>
      </section>{toast}
    </main>
  );

  const me = view.me;
  const alivePlayers = view.players.filter((p) => p.alive);
  const act = (target: string) => session.current?.act(target);
  const host = session.current as HostSession;

  return (
    <main className="shell"><div className="grain" />
      <header className="top">
        <span>NOCTURNE</span>
        <span className="toprow">
          <button className="icon" onClick={toggleVoice} title="Narrator voice">{voice ? "🔊" : "🔇"}</button>
          <span className="roomcode">ROOM <b>{view.roomCode}</b></span>
          <button className="icon" onClick={leave} title="Leave">✕</button>
        </span>
      </header>
      <AnimatePresence mode="wait">
        {view.phase === "lobby" ? (
          <motion.section key="lobby" className="stage" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <p className="eyebrow">THE CIRCLE GATHERS</p>
            <h2>ROOM {view.roomCode}</h2>
            <p className="muted">Send the link to your friends. Everyone plays on their own phone.</p>
            <button className="ghost" onClick={share}>{copied ? "LINK COPIED" : "SHARE INVITE LINK"}</button>
            <Players players={view.players} meId={me.id} canKick={isHost} onKick={(id) => host.kick(id)} />
            {isHost ? <button disabled={view.players.length < MIN_PLAYERS} onClick={() => host.start()}>DEAL THE CARDS</button>
              : <p className="muted">Waiting for the host to deal the cards…</p>}
            <p className="tiny">{view.players.length}/{MAX_PLAYERS} players · minimum {MIN_PLAYERS}</p>
          </motion.section>
        ) : (
          <motion.section key="game" className="stage game" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <p className="eyebrow">{view.phase === "ended" ? "THE END" : `${view.phase === "night" ? "NIGHT" : "DAY"} ${view.round}${view.phase === "vote" ? " · VOTE" : ""}`}</p>
            <motion.h2 key={view.message} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{view.message}</motion.h2>
            <div className="divider" />

            {me.role && (reveal ? (
              <motion.div className={`rolecard role-${me.role.toLowerCase()}`} initial={{ rotateY: 180, scale: 0.8 }} animate={{ rotateY: 0, scale: 1 }}>
                <span className="cardmark">{ROLE_INFO[me.role].mark}</span>
                <small>YOUR ROLE</small>
                <strong>{me.role}</strong>
                <em>{ROLE_INFO[me.role].line}</em>
                <p className="job">{ROLE_INFO[me.role].job}</p>
                {me.role === "MAFIA" && <p className="job">Your family: {view.players.filter((p) => p.role === "MAFIA" && p.id !== me.id).map((p) => p.name).join(", ") || "just you"}</p>}
                <button className="ghost" onClick={() => setReveal(false)}>HIDE ROLE</button>
              </motion.div>
            ) : <button className="ghost small" onClick={() => setReveal(true)}>REVEAL MY ROLE</button>)}

            <ActionPanel view={view} onAct={act} alive={alivePlayers} />

            {view.checks && view.checks.length > 0 && (
              <div className="panel notebook"><small>YOUR NOTEBOOK</small>
                {view.checks.map((c, i) => <div key={i} className={c.mafia ? "bad" : "good"}>Night {i + 1}: {c.name} is {c.mafia ? "MAFIA" : "not mafia"}</div>)}
              </div>
            )}

            {isHost && (
              <div className="hostbar">
                {view.phase === "day" && <button onClick={() => host.startVote()}>START THE VOTE</button>}
                {view.phase === "night" && view.waitingOn > 0 && <button className="ghost small" onClick={() => host.forceNight()}>END NIGHT NOW ({view.waitingOn} still choosing)</button>}
                {view.phase === "vote" && view.waitingOn > 0 && <button className="ghost small" onClick={() => host.forceVote()}>COUNT VOTES NOW ({view.waitingOn} haven't voted)</button>}
                {view.phase === "ended" && <button onClick={() => host.lobby()}>PLAY AGAIN</button>}
              </div>
            )}
            {!isHost && view.phase === "day" && <p className="tiny">Talk it out. The host starts the vote.</p>}

            <Players players={view.players} meId={me.id} compact canKick={isHost} onKick={(id) => host.kick(id)} />
            {view.log.length > 0 && <div className="log">{view.log.map((l, i) => <div key={i}>{l}</div>)}</div>}
          </motion.section>
        )}
      </AnimatePresence>
      {toast}
    </main>
  );
}

function ActionPanel({ view, onAct, alive }: { view: View; onAct: (t: string) => void; alive: PublicPlayer[] }) {
  const me = view.me;
  if (view.phase === "ended") return <div className={`banner ${view.winner === "TOWN" ? "town" : "mafia"}`}>{view.winner === "TOWN" ? "TOWN WINS" : "MAFIA WINS"}</div>;
  if (!me.alive) return <p className="muted ghosttext">You're dead. Watch quietly, and no hints.</p>;
  if (view.phase === "day") return <p className="muted">Who's lying? Talk about it, then vote.</p>;
  if (view.phase === "vote") return (
    <div className="panel choose"><small>YOUR VOTE</small>
      <div className="targets">
        {alive.filter((p) => p.id !== me.id).map((p) => <button key={p.id} className={"target " + (view.myTarget === p.id ? "on" : "")} onClick={() => onAct(p.id)}>{p.name}</button>)}
        <button className={"target skip " + (view.myTarget === "skip" ? "on" : "")} onClick={() => onAct("skip")}>Skip</button>
      </div>
      <p className="tiny">{view.waitingOn ? `Waiting for ${view.waitingOn} more vote${view.waitingOn > 1 ? "s" : ""}. You can change yours until then.` : "Counting…"}</p>
    </div>
  );
  // night
  if (me.role === "CITIZEN") return <p className="muted">Close your eyes. You sleep until morning.</p>;
  const options = alive.filter((p) => (me.role === "MAFIA" ? p.role !== "MAFIA" : me.role === "DETECTIVE" ? p.id !== me.id : true));
  const prompt = me.role === "MAFIA" ? "WHO DOESN'T WAKE UP?" : me.role === "DOCTOR" ? "WHO DO YOU PROTECT?" : "WHO DO YOU INVESTIGATE?";
  const names = Object.fromEntries(view.players.map((p) => [p.id, p.name]));
  return (
    <div className="panel choose"><small>{prompt}</small>
      <div className="targets">
        {options.map((p) => <button key={p.id} className={"target " + (view.myTarget === p.id ? "on" : "")} onClick={() => onAct(p.id)}>{p.name}{p.id === me.id ? " (you)" : ""}</button>)}
      </div>
      {view.mafiaPicks && Object.keys(view.mafiaPicks).length > 0 && (
        <p className="tiny">Family picks: {Object.entries(view.mafiaPicks).map(([k, v]) => `${names[k]} → ${names[v]}`).join(" · ")}</p>
      )}
      <p className="tiny">{view.myTarget ? "Chosen. You can change it until everyone's done." : "Choose quietly."}</p>
    </div>
  );
}

function Players({ players, meId, compact, canKick, onKick }: { players: PublicPlayer[]; meId: string; compact?: boolean; canKick?: boolean; onKick: (id: string) => void }) {
  return (
    <div className={"players" + (compact ? " compact" : "")}>
      {players.map((p) => (
        <div className={"player " + (!p.alive ? "dead " : "") + (!p.online ? "offline" : "")} key={p.id}>
          <span className={"dot " + (p.acted ? "acted" : "")} />
          <span>{p.name}{p.id === meId ? " (you)" : ""}</span>
          {p.role && p.id !== meId && <small className="r">{p.role}</small>}
          {p.host && <small>HOST</small>}
          {!p.alive && <small>OUT</small>}
          {!p.online && <small>AWAY</small>}
          {canKick && !p.host && <button className="kick" title="Remove" onClick={() => confirm(`Remove ${p.name}?`) && onKick(p.id)}>×</button>}
        </div>
      ))}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
