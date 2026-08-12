# Kahoot Function

A self-hosted, **Kahoot-style real-time multiplayer quiz** platform. One person
hosts a game on a shared screen; everyone else joins from their phone or laptop
with a 6-digit PIN and answers on their own device. Fastest correct answers earn
the most points, and a live leaderboard and final podium keep it competitive.

Built with Node.js, Express and Socket.IO — no database, no accounts, no
external services.

## Features

- **Host screen** — pick a quiz, generate a game PIN, watch players join a live
  lobby, then project each question with a countdown, an answer tally bar chart,
  and a running leaderboard.
- **Player screen** — join with PIN + nickname, answer with the four coloured
  Kahoot-style shapes, and get instant feedback with points and streaks.
- **Speed-based scoring** — up to 1000 points per question, scaled by how fast
  you answer, plus a small bonus for answer streaks.
- **Real-time everything** — questions, answer counts, reveals and the
  leaderboard all update instantly over WebSockets.
- **Auto-advance** — a question ends when its timer runs out *or* when every
  player has answered, whichever comes first. The host can also skip early.
- **Simple quiz format** — quizzes are plain JSON files in `quizzes/`; add your
  own with no code changes.

## Quick start

```bash
npm install
npm start
```

Then open:

- **Host:** <http://localhost:3000/host.html>
- **Players:** <http://localhost:3000/> (on their own devices)

For players on other devices, they connect to the host machine's LAN address
(e.g. `http://192.168.1.20:3000/`) and enter the PIN.

Set a custom port with `PORT=8080 npm start`.

## How a game flows

1. The host opens `/host.html`, picks a quiz, and clicks **Create game**.
2. A 6-digit **PIN** appears. Players open `/`, enter the PIN and a nickname,
   and appear in the host's lobby.
3. The host clicks **Start game**. Each question shows on the host screen with a
   countdown; players tap a coloured shape on their device.
4. When time runs out (or everyone has answered), the host screen reveals the
   correct answer, a bar chart of responses, and the leaderboard. Players see
   whether they were right and how many points they earned.
5. The host clicks **Next** to continue. After the last question, a **podium**
   crowns the top three.

## Writing your own quizzes

Drop a `.json` file into `quizzes/`. Each quiz has a title and a list of
questions; each question has 2–4 answers, one or more marked `"correct": true`.
`timeLimit` is in seconds (defaults to 20 if omitted).

```json
{
  "title": "My Quiz",
  "questions": [
    {
      "question": "What is 2 + 2?",
      "timeLimit": 15,
      "answers": [
        { "text": "3", "correct": false },
        { "text": "4", "correct": true },
        { "text": "5", "correct": false },
        { "text": "22", "correct": false }
      ]
    }
  ]
}
```

Invalid quiz files are skipped at startup with a console warning, so a typo in
one file won't take the whole server down.

## Project layout

```
server.js            Express + Socket.IO server; owns the game registry
src/game.js          Game state machine (phases, scoring, leaderboard)
src/quizzes.js       Loads and validates quiz JSON from /quizzes
quizzes/*.json       Quiz content
public/index.html    Player join + game screen
public/host.html     Host setup + game screen
public/js/player.js  Player client logic
public/js/host.js    Host client logic
public/styles.css    Shared styling
```

## Notes & limitations

- Game state lives in memory, so restarting the server ends any active games.
- Designed for a trusted LAN / classroom setting; there is no authentication.
- If the host disconnects, the game is torn down and players are notified.

## License

MIT
