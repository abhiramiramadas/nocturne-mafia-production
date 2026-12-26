# NOCTURNE

**Play:** https://nocturne-mafia-production.vercel.app (backup: https://abhiramiramadas.github.io/nocturne-mafia-production/)

A Mafia game for friends. Everyone plays on their own phone, there's no account, and there's no server to pay for.

## How a game goes

1. One person taps **Create a room** and shares the link (or the 5-letter code).
2. Friends open the link, type a name, and join. You need 4 to 12 people.
3. The host taps **Deal the cards**. Everyone gets a secret role:
   - **Mafia** (1 to 3, depending on group size): they know each other, and each night they pick someone to remove.
   - **Doctor**: protects one person each night.
   - **Detective**: checks one person each night and learns whether they're mafia.
   - **Citizens**: sleep at night, argue by day.
4. **Night**: the special roles choose on their phones. When everyone's chosen, the night ends by itself.
5. **Day**: everyone hears who died. Argue it out (in person or on a call works best). The host starts the vote.
6. **Vote**: the person with the most votes is out, and their role is revealed. A tie or "skip" means nobody leaves.
7. The **town** wins when every mafia is gone. The **mafia** win when they equal the rest.

A narrator voice reads each phase out loud. Tap 🔊 to turn it off.

## How it works without a server

There's no backend. The **host's browser is the game server**:

- Phones connect straight to the host's browser with **WebRTC** (peer-to-peer). PeerJS's free public broker only helps them find each other.
- The host's browser keeps the real game state (`src/game.ts`) and sends each player **only what they're allowed to see**. A citizen's phone never receives anyone else's role.
- If a player's phone drops, they can reload the page and rejoin as the same person (a random ID is kept in that tab).
- The host has to keep the page open. If the host leaves, the room closes.

Honest limit: since the host's browser holds the state, a host who opens developer tools could peek at roles. Fine for friends. A tournament version would need a real server.

## Code

| File | What it does |
|---|---|
| `src/game.ts` | All the rules: dealing, night actions, the doctor's save, the detective's checks, votes, win check, and the per-player view. No UI code. |
| `src/net.ts` | Rooms over WebRTC: `HostSession` runs the game, `GuestSession` sends actions and gets views. |
| `src/main.tsx` | The React screens: home, lobby, role card, night, day, vote, end. |
| `test/game.test.ts` | Plays 2,000 random games and checks every one ends with the right winner and no leaked roles. |

```
npm install
npm run dev     # local, open two browser windows to test
npm test        # rules tests
npm run build   # static site in dist/
```

Every push to `main` redeploys on Vercel, and also runs the tests and redeploys the GitHub Pages copy.

The first version (a Socket.IO server + Postgres plan) is in the git history.

## What I learned

- A "server" can just be one of the players' browsers. WebRTC lets browsers talk directly.
- Keeping the rules in pure functions (`game.ts`) made it easy to test 2,000 games in a second.
- Hidden information is the hard part of multiplayer: the trick is never sending a secret to someone who shouldn't have it, instead of hiding it in the UI.
