"""Chess.com-style game review with a local Stockfish.

Usage:
    python review.py game.pgn
    python review.py game.pgn --depth 20 --json out.json

Labels: brilliant, great, best, excellent, good, book, forced,
inaccuracy, mistake, miss, blunder.

How it works (close to chess.com, not identical - their exact rules
are private):
  1. Stockfish analyses every position (top 2 lines).
  2. Each eval is turned into "expected points" (0 = lost, 1 = won),
     adjusted for the mover's rating, like chess.com's model.
  3. A move is graded by how many expected points it threw away.
  4. Special rules on top add brilliant / great / miss / book / forced.
"""
import argparse
import io
import json
import math
import os
import statistics as st

import chess
import chess.engine
import chess.pgn

from openings import Book

def _default_sf():
    if os.getenv("STOCKFISH_PATH"):
        return os.getenv("STOCKFISH_PATH")
    local = os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "stockfish",
        "stockfish",
        "stockfish-windows-x86-64-universal.exe",
    )
    return local if os.path.isfile(local) else "stockfish"


SF = _default_sf()
MATE = 10000  # mate scores become +/- this many centipawns
VAL = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3,
       chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 100}

# chess.com's expected-points cutoffs (upper limit of points lost)
CUTS = [(0.02, "excellent"), (0.05, "good"), (0.10, "inaccuracy"),
        (0.20, "mistake"), (1.01, "blunder")]

ORDER = ["brilliant", "great", "best", "excellent", "good", "book",
         "forced", "inaccuracy", "mistake", "miss", "blunder"]

_book = None


def book():
    global _book
    if _book is None:
        _book = Book()
    return _book


# ---------- maths ----------

def ep(cp, elo=1500):
    """Expected points for the side whose eval is cp.
    Stronger players convert advantages better, so the curve gets
    steeper with rating (same idea as chess.com's model)."""
    k = 0.0030 + elo * 5e-7
    return 1 / (1 + math.exp(-k * cp))


def wp(cp):
    """Lichess win% (0-100), used for accuracy."""
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def move_acc(before, after):
    """Lichess per-move accuracy from win% before/after (mover's view)."""
    a = 103.1668 * math.exp(-0.04354 * max(0, before - after)) - 3.1669 + 1
    return max(0.0, min(100.0, a))


def game_acc(wps, accs, cols, color):
    """Lichess game accuracy: mean of volatility-weighted mean and
    harmonic mean of the per-move accuracies."""
    n = len(accs)
    if n == 0:
        return None
    w = max(2, min(8, n // 10))
    ws = []
    for i in range(n):
        lo = max(0, min(i, len(wps) - w))
        s = wps[lo:lo + w]
        ws.append(max(0.5, min(12, st.pstdev(s) if len(s) > 1 else 0.5)))
    mine = [(a, x) for a, x, c in zip(accs, ws, cols) if c == color]
    if not mine:
        return None
    a = [m[0] for m in mine]
    x = [m[1] for m in mine]
    wm = sum(p * q for p, q in zip(a, x)) / sum(x)
    hm = len(a) / sum(1 / max(p, 0.001) for p in a)
    return round((wm + hm) / 2, 1)


def est_rating(acc):
    """Very rough accuracy -> rating guess (like chess.com's 'Game Rating').
    Treat it as a fun number, not a real rating."""
    if acc is None:
        return None
    pts = [(0, 100), (50, 400), (60, 800), (70, 1200), (80, 1700),
           (85, 2000), (90, 2400), (95, 2800), (100, 3200)]
    for (a1, r1), (a2, r2) in zip(pts, pts[1:]):
        if acc <= a2:
            return int(r1 + (r2 - r1) * (acc - a1) / (a2 - a1))
    return 3200


# ---------- engine ----------

def scan(eng, b, lim, cancel_event=None):
    """Top 2 lines for board b: list of (cp, pv, score), cp from side to move."""
    if b.is_game_over():
        cp = -MATE if b.is_checkmate() else 0
        return [(cp, [], None)]
    if cancel_event is not None:
        if cancel_event.is_set():
            raise InterruptedError("Review cancelled")
        lines = {}
        with eng.analysis(b, lim, multipv=2) as analysis:
            for info in analysis:
                if cancel_event.is_set():
                    analysis.stop()
                    raise InterruptedError("Review cancelled")
                if "pv" not in info or not info["pv"] or "score" not in info:
                    continue
                idx = info.get("multipv", 1)
                s = info["score"].pov(b.turn)
                lines[idx] = (s.score(mate_score=MATE), info["pv"], s)
        return [lines[k] for k in sorted(lines.keys())]
    out = []
    for i in eng.analyse(b, lim, multipv=2):
        if "pv" not in i or not i["pv"]:
            continue
        s = i["score"].pov(b.turn)
        out.append((s.score(mate_score=MATE), i["pv"], s))
    return out


def white_eval(b, line):
    """Eval of a position from White's view, for the eval bar/graph."""
    cp, _, s = line
    if s is None:  # game over
        if b.is_checkmate():
            return {"mate": 0, "win": "black" if b.turn == chess.WHITE else "white"}
        return {"cp": 0}
    s = s if b.turn == chess.WHITE else -s
    if s.is_mate():
        return {"mate": s.mate()}
    return {"cp": s.score()}


def to_san(b, pv, n=8):
    b = b.copy()
    out = []
    for m in pv[:n]:
        out.append(b.san(m))
        b.push(m)
    return out


# ---------- special-move checks ----------

def sac(b, m):
    """True if move m gives up material (a piece, not a pawn) that the
    opponent can legally take for a gain of at least ~2 pawns."""
    cap = b.piece_at(m.to_square)
    got = VAL[cap.piece_type] if cap else (1 if b.is_en_passant(m) else 0)
    me = b.turn
    a = b.copy()
    a.push(m)
    if a.is_checkmate():
        return False
    # what was already hanging before the move doesn't count as a sacrifice
    old = {}
    if not b.is_check():
        n = b.copy()
        n.push(chess.Move.null())
        old = hang(n, me)
    new = hang(a, me)
    worst = max([g for sq, g in new.items() if g > old.get(sq, 0)], default=0)
    return worst - got >= 2


def hang(a, me):
    """{square: material the opponent (to move in a) wins by taking it}
    for each of my non-pawn pieces that can be taken."""
    out = {}
    for sq, p in a.piece_map().items():
        if p.color != me or p.piece_type in (chess.PAWN, chess.KING):
            continue
        takers = [a.piece_at(x.from_square).piece_type
                  for x in a.legal_moves if x.to_square == sq]
        if not takers:
            continue
        lo = min(VAL[t] for t in takers)
        v = VAL[p.piece_type]
        if a.attackers(me, sq):  # defended
            if lo == 100:
                continue  # only the king can take, and it can't
            g = v - lo
        else:
            g = v
        if g > 0:
            out[sq] = g
    return out


def recapture(b, m, prev):
    return (prev is not None and b.is_capture(m)
            and m.to_square == prev.to_square)


def great_gap(elo):
    """How much worse the 2nd-best move must be for an 'only move'.
    Smaller for lower ratings (chess.com is more generous there)."""
    if elo < 1000:
        return 0.10
    if elo < 2000:
        return 0.15
    return 0.20


# ---------- main ----------

def header_elo(h, k):
    try:
        return int(h.get(k, ""))
    except ValueError:
        return None


def grade(b, m, lines_b, lines_nb, elo=1500, prev=None, prev_cls=None,
          in_book=False, ply=1):
    """Grade a single move m on board b given multipv=2 analyses before/after."""
    nb = b.copy()
    nb.push(m)
    me = b.turn
    r = elo or 1500
    best_cp, best_pv, _ = lines_b[0]
    best = best_pv[0] if best_pv else None
    second = lines_b[1][0] if len(lines_b) > 1 else None

    # eval after the move, from the mover's view
    after = -lines_nb[0][0]
    for cp, pv, _ in lines_b:  # use the same search if the move was a top line
        if pv and pv[0] == m:
            after = cp
    if m == best:
        after = best_cp

    eb, ea = ep(best_cp, r), ep(after, r)
    loss = max(0.0, eb - ea)

    # base class
    if m == best:
        cls = "best"
    else:
        cls = next(n for lim_, n in CUTS if loss <= lim_)

    # book
    o = book().get(nb) if in_book else None
    if in_book and o:
        cls = "book"

    # forced
    if cls != "book" and b.legal_moves.count() == 1:
        cls = "forced"

    if cls in ("best", "excellent"):
        e2 = ep(second, r) if second is not None else None
        # brilliant: a sound piece sacrifice, position still good after,
        # and you weren't already totally winning without it
        if (sac(b, m) and ea >= 0.5
                and (e2 is None or e2 < 0.95)):
            cls = "brilliant"
        # great: the only good move (2nd best is much worse) and it matters
        elif (cls == "best" and e2 is not None
              and eb - e2 >= great_gap(r) and e2 < 0.9
              and not recapture(b, m, prev) and not nb.is_checkmate()):
            cls = "great"

    # miss: opponent just erred (or a mate was on), and you let it slip
    # without actually ending up worse
    if cls in ("mistake", "blunder"):
        chance = prev_cls in ("mistake", "blunder", "miss")
        had_mate = lines_b[0][2] is not None and lines_b[0][2].is_mate() \
            and lines_b[0][2].mate() > 0
        if (chance or had_mate) and ea >= 0.4:
            cls = "miss"

    acc = move_acc(wp(best_cp), wp(after))

    return {
        "ply": ply,
        "num": b.fullmove_number,
        "color": "white" if me == chess.WHITE else "black",
        "san": b.san(m),
        "uci": m.uci(),
        "cls": cls,
        "best_san": b.san(best) if best else None,
        "best_uci": best.uci() if best else None,
        "pv": to_san(b, best_pv),
        "eval": white_eval(nb, lines_nb[0]),   # after this move
        "loss": round(loss, 3),                # expected points lost
        "acc": round(acc, 1),
        "fen_before": b.fen(),
        "fen": nb.fen(),
        "opening": o[1] if cls == "book" and o else None,
    }


def review(pgn, depth=18, movetime=None, threads=None, hash_mb=256,
           engine=SF, cb=None, move_cb=None, cancel_event=None,
           existing_moves=None, existing_graph=None, start_eval=None):
    """Review a PGN string. cb(done, total) is called for progress.
    move_cb(event) streams start_eval and each graded move as it completes.
    If existing_moves is provided, resumes analysis from that ply onward.
    Returns a dict ready to send as JSON."""
    g = chess.pgn.read_game(io.StringIO(pgn))
    if g is None:
        raise ValueError("Could not read PGN")
    h = g.headers
    elo = {chess.WHITE: header_elo(h, "WhiteElo"),
           chess.BLACK: header_elo(h, "BlackElo")}

    boards = [g.board()]
    moves = []
    for m in g.mainline_moves():
        moves.append(m)
        nb = boards[-1].copy()
        nb.push(m)
        boards.append(nb)
    if not moves:
        raise ValueError("Game has no moves")

    bk = book()
    in_book = True
    opening = None
    out = []
    wps = []    # win% from White's view, per position
    accs = []   # accuracy per move
    resume_k = 0

    if existing_moves and 0 < len(existing_moves) < len(moves):
        if all(
            j < len(moves) and existing_moves[j].get("uci") == moves[j].uci()
            for j in range(len(existing_moves))
        ):
            resume_k = len(existing_moves)
            out = list(existing_moves)
            accs = [float(m.get("acc", 100.0)) for m in out]
            for j in range(resume_k):
                o = bk.get(boards[j + 1]) if in_book else None
                if in_book and o:
                    opening = {"eco": o[0], "name": o[1]}
                else:
                    in_book = False
            if existing_graph and len(existing_graph) >= resume_k + 1:
                wps = [float(x) for x in existing_graph[:resume_k + 1]]
            else:
                def _ev_wp(ev):
                    if not ev:
                        return 50.0
                    if "mate" in ev:
                        mval = ev["mate"]
                        if mval == 0:
                            return 100.0 if ev.get("win") == "white" else 0.0
                        return 100.0 if mval > 0 else 0.0
                    return wp(ev.get("cp", 0))
                wps = [_ev_wp(start_eval)] + [_ev_wp(m.get("eval")) for m in out]

    lim = chess.engine.Limit(time=movetime) if movetime else chess.engine.Limit(depth=depth)
    eng = chess.engine.SimpleEngine.popen_uci(engine)
    try:
        eng.configure({"Threads": threads or max(1, (os.cpu_count() or 2) // 2),
                       "Hash": hash_mb})
        name = eng.id.get("name", "Stockfish")
        an_prev = None
        start_eval_out = start_eval

        for i in range(resume_k, len(boards)):
            b = boards[i]
            if cancel_event is not None and cancel_event.is_set():
                raise InterruptedError("Review cancelled")
            line = scan(eng, b, lim, cancel_event=cancel_event)
            c = line[0][0] if b.turn == chess.WHITE else -line[0][0]
            pos_wp = wp(c)

            if i == 0:
                wps.append(pos_wp)
                start_eval_out = white_eval(boards[0], line[0])
                if cb:
                    cb(1, len(boards))
                if move_cb:
                    move_cb({
                        "type": "start",
                        "engine": name,
                        "start_eval": start_eval_out,
                        "graph_point": round(pos_wp, 1),
                        "done": 1,
                        "total": len(boards),
                    })
            elif i == resume_k:
                # Re-sync boundary position for grading move resume_k + 1
                if len(wps) <= resume_k:
                    wps.append(pos_wp)
                if cb:
                    cb(i + 1, len(boards))
                if move_cb:
                    move_cb({
                        "type": "progress",
                        "done": i + 1,
                        "total": len(boards),
                    })
            else:
                wps.append(pos_wp)
                if cb:
                    cb(i + 1, len(boards))
                idx = i - 1
                prev = moves[idx - 1] if idx > 0 else None
                prev_cls = out[-1]["cls"] if out else None
                mv = grade(
                    boards[idx], moves[idx], an_prev, line,
                    elo=elo[boards[idx].turn] or 1500,
                    prev=prev,
                    prev_cls=prev_cls,
                    in_book=in_book,
                    ply=idx + 1,
                )
                o = bk.get(boards[idx + 1]) if in_book else None
                if in_book and o:
                    opening = {"eco": o[0], "name": o[1]}
                else:
                    in_book = False
                accs.append(mv["acc"])
                out.append(mv)
                if move_cb:
                    move_cb({
                        "type": "move",
                        "index": idx,
                        "move": mv,
                        "opening": opening,
                        "graph_point": round(pos_wp, 1),
                        "done": i + 1,
                        "total": len(boards),
                    })

            an_prev = line
    finally:
        eng.quit()

    def side(color, key):
        mv = [x for x in out if x["color"] == key]
        a = game_acc(wps, accs, [b.turn for b in boards[:-1]], color)
        return {
            "name": h.get("White" if color else "Black", "?"),
            "elo": elo[color],
            "accuracy": a,
            "est_rating": est_rating(a),
            "counts": {k: sum(1 for x in mv if x["cls"] == k) for k in ORDER},
        }

    return {
        "engine": name,
        "depth": None if movetime else depth,
        "headers": dict(h),
        "result": h.get("Result", "*"),
        "opening": opening,
        "start_eval": start_eval_out or {"cp": 0},
        "white": side(chess.WHITE, "white"),
        "black": side(chess.BLACK, "black"),
        "graph": [round(x, 1) for x in wps],  # win% for White, per position
        "moves": out,
    }


# ---------- CLI ----------

ICON = {"brilliant": "!!", "great": "!", "best": "*", "excellent": "",
        "good": "", "book": "bk", "forced": "", "inaccuracy": "?!",
        "mistake": "?", "miss": "x", "blunder": "??"}


def fmt_eval(e):
    if "mate" in e:
        return f"M{e['mate']}"
    return f"{e['cp'] / 100:+.2f}"


def main():
    p = argparse.ArgumentParser(description="Local chess.com-style game review")
    p.add_argument("pgn")
    p.add_argument("--depth", type=int, default=18)
    p.add_argument("--time", type=float, help="seconds per position (instead of depth)")
    p.add_argument("--threads", type=int)
    p.add_argument("--hash", type=int, default=256)
    p.add_argument("--engine", default=SF)
    p.add_argument("--json", help="also save full result to this file")
    a = p.parse_args()

    with open(a.pgn, encoding="utf-8") as f:
        pgn = f.read()

    def cb(d, t):
        print(f"\rAnalysing {d}/{t}", end="", flush=True)

    r = review(pgn, a.depth, a.time, a.threads, a.hash, a.engine, cb)
    print("\r" + " " * 30 + "\r", end="")

    print(f"{r['engine']}  |  {r['opening']['name'] if r['opening'] else ''}")
    for k in ("white", "black"):
        s = r[k]
        print(f"{k.title():6} {s['name']} ({s['elo'] or '?'})  "
              f"accuracy {s['accuracy']}  est. {s['est_rating']}")
    print()
    for m in r["moves"]:
        n = f"{m['num']}." if m["color"] == "white" else f"{m['num']}..."
        tip = "" if m["cls"] in ("best", "book", "forced", "brilliant", "great") \
            else f"best {m['best_san']}"
        print(f"{n:6} {m['san']:8} {m['cls']:10} {ICON[m['cls']]:3} "
              f"{fmt_eval(m['eval']):>7}  {tip}")
    print()
    print(f"{'':11}{'White':>7}{'Black':>7}")
    for k in ORDER:
        print(f"{k:11}{r['white']['counts'][k]:>7}{r['black']['counts'][k]:>7}")

    if a.json:
        with open(a.json, "w", encoding="utf-8") as f:
            json.dump(r, f, indent=1)
        print(f"\nSaved {a.json}")


if __name__ == "__main__":
    main()
