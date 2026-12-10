# Chess Review (local, chess.com-style)

Stockfish + python-chess review engine with a FastAPI server.
Labels: brilliant, great, best, excellent, good, book, forced,
inaccuracy, mistake, miss, blunder. Also gives accuracy, a rough
"game rating", best move + best line for every move, opening name,
and an eval graph.

```
chess-review/
  review.py      # the review engine (also a CLI)
  openings.py    # opening book loader
  server.py      # FastAPI server (REST + WebSocket progress)
  data/*.tsv     # Lichess opening names (CC0)
  samples/       # test games
```

## 1. Setup

**Stockfish (latest is Stockfish 19):**
download from https://stockfishchess.org/download/ . On Windows take the
`avx2` build (your Ryzen/Intel laptop supports it). Unzip it somewhere
and point the code at the exe:

```powershell
# Windows PowerShell
$env:STOCKFISH_PATH = "C:\tools\stockfish\stockfish-windows-x86-64-avx2.exe"
```
```bash
# Linux / macOS
export STOCKFISH_PATH=/path/to/stockfish
```

**Python deps with uv:**
```bash
pip install uv          # or: winget install astral-sh.uv
cd chess-review
uv sync
```

## 2. Run

CLI:
```bash
uv run python review.py samples/opera.pgn
uv run python review.py my_game.pgn --depth 20 --json out.json
uv run python review.py my_game.pgn --time 0.5      # 0.5 s per position
```

Server:
```bash
uv run uvicorn server:app --reload
```
Open http://127.0.0.1:8000/docs to try every endpoint in the browser.

Frontend (`/web`):
```bash
cd web
npm install
npm run dev
```
Open http://localhost:5173 in your browser.

Run both backend and frontend together from the repo root:
```powershell
# PowerShell
.\dev.ps1
```
Or with npm (`concurrently`):
```bash
npm install
npm run dev
```

## 3. API

| Method | Path | What |
|---|---|---|
| GET | `/health` | Checks Stockfish is found |
| POST | `/review` | Body `{"pgn": "...", "depth": 18}` -> full review |
| WS | `/ws/review` | Same, but streams progress (use this for a progress bar) |
| POST | `/move` | Grade a single alternative move `{"fen_before", "uci", "elo", "prev_uci", "prev_cls", "depth"}` |
| POST | `/line` | Grade a sequence of UCI moves from `fen_before` |
| WS | `/ws/live` | Stream live multi-PV analysis `{"fen": "...", "multipv": 3}` |
| GET | `/chesscom/{user}/games?limit=10` | Your recent chess.com games with PGNs |

WebSocket messages:
```
send     {"pgn": "...", "depth": 18}
receive  {"type": "progress", "done": 12, "total": 61}   (many)
receive  {"type": "result", "data": {...}}                (once)
         or {"type": "error", "msg": "..."}
```

Result shape (trimmed):
```json
{
  "engine": "Stockfish 19",
  "opening": {"eco": "C41", "name": "Philidor Defense"},
  "white": {"name": "Morphy", "elo": 2690, "accuracy": 96.8,
            "est_rating": 2944, "counts": {"brilliant": 1, "great": 1, ...}},
  "black": {...},
  "graph": [52.5, 52.5, 53.3, ...],
  "moves": [{
    "ply": 31, "num": 16, "color": "white",
    "san": "Qb8+", "uci": "b3b8", "cls": "brilliant",
    "best_san": "Qb8+", "best_uci": "b3b8",
    "pv": ["Qb8+", "Nxb8", "Rd8#"],
    "eval": {"mate": 1},
    "loss": 0.0, "acc": 100.0,
    "fen_before": "...", "fen": "...", "opening": null
  }]
}
```
- `eval` is from White's view after the move: `{"cp": 125}` = +1.25, `{"mate": -3}` = Black mates in 3.
- `graph` is White's win % per position (0-100). Draw it as an area chart.
- `loss` = expected points thrown away (0-1).
- `fen_before` + `best_uci` lets you draw the "best move" arrow on the board.

## 4. How the labels are decided

Each eval becomes **expected points** (0 = lost, 0.5 = equal, 1 = won).
The curve is steeper for higher-rated players, like chess.com's model.
Points lost by the move:

| Label | Points lost |
|---|---|
| Best | 0 (engine's top move) |
| Excellent | up to 0.02 |
| Good | 0.02 - 0.05 |
| Inaccuracy | 0.05 - 0.10 |
| Mistake | 0.10 - 0.20 |
| Blunder | over 0.20 |

Special rules:
- **Book**: position is in the opening database and you haven't left theory yet.
- **Forced**: the only legal move.
- **Brilliant**: best/excellent move that newly hangs a piece (net loss of 2+ pawns of material), position is still good after, and you weren't already totally winning without it.
- **Great**: the best move, and the 2nd-best move is much worse (an "only move"), and the game wasn't already decided. Recaptures and checkmates don't count. Easier to get at lower ratings.
- **Miss**: would be a mistake/blunder, but your opponent had just erred (or you had a forced mate) and you didn't end up losing. You just let the chance slip.

Accuracy uses the Lichess formula (public). Chess.com's formula is
private and usually gives slightly higher numbers. `est_rating` is a
rough accuracy-to-rating guess, for fun.

**These are close to chess.com, not identical.** To tune, edit
`ep()`, `CUTS`, `great_gap()` and the brilliant checks in `review.py`.

## 5. Speed / quality

- `depth 18` (default) is close to chess.com's standard review. About 20-40 s for a 40-move game on a modern laptop.
- `depth 22-24` is "deep review" quality and takes a few minutes. Worth it for important games.
- More threads = faster. The code uses half your CPU cores by default. Set `Threads`/`Hash` in `review()`.
- Plug the laptop in. On battery the CPU throttles and depth drops.

## 6. Building the UI

Recommended stack:
- **React + Vite + TypeScript**
- **react-chessboard** for the board (supports arrows and square highlights), or **chessground** (the Lichess board) for a more polished look
- **chess.js** for move navigation on the client
- **Recharts** for the eval graph (AreaChart of `graph`)
- **Tailwind CSS** for styling

Screens to build, like chess.com:
1. **Input**: paste PGN, or enter a chess.com username -> list from `/chesscom/{user}/games` -> click a game.
2. **Progress**: open the WebSocket and show `done/total` as a progress bar.
3. **Summary**: two player cards (name, elo, accuracy, est. rating) and a table of label counts with icons.
4. **Board view**:
   - board at `moves[i].fen`
   - eval bar from `moves[i].eval`
   - icon on the destination square from `moves[i].cls`
   - green arrow `best_uci` drawn on `fen_before` when the move wasn't best
   - text like "Qb8+ is brilliant", or "Nf6 is a mistake. Best was Qf6", with the `pv` line under it
   - move list with icons; clicking a move jumps there
   - eval graph under the board; clicking a point jumps to that move
   - arrow keys for next/prev

Suggested colors (similar to chess.com):

| Label | Color | Icon |
|---|---|---|
| brilliant | #1baca6 | !! |
| great | #5c8bb0 | ! |
| best | #98bc4b | star |
| excellent | #98bc4b | thumbs up |
| good | #97af8b | check |
| book | #a88865 | book |
| inaccuracy | #f7c045 | ?! |
| mistake | #e58f2a | ? |
| miss | #ee6b55 | x |
| blunder | #ca3431 | ?? |

Run Vite on port 5173; the server already allows CORS from there.

## 7. Explore Mode & Keyboard Shortcuts

- **Explore variations**: Drag a piece or click source and destination squares on any position to play an alternative move. Keep playing to extend a line; moves are graded live via `POST /move` and variations appear indented in parentheses in the move list. Click `x` or right-click a variation to delete it, or click **Back to game** to return to the main line.
- **Engine lines**: Toggle **Engine lines** on in the right panel to stream top-3 lines from `/ws/live`. Click any move in a line (or in the coach's best line) to play it as a variation.
- **Retry mistakes**: On any inaccuracy, mistake, miss, or blunder in the main line, click **Retry** to step back and find a better move (with a **Show** hint arrow if needed).
- **Keyboard shortcuts**:
  - `Left` / `Right` arrow: previous / next move in the current line
  - `Up` / `Down` arrow (or `Home` / `End`): jump to start / end of the current line
  - `F`: flip board
