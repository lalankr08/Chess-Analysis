"""FastAPI server for the review engine.

Run:  uv run uvicorn server:app --reload
Docs: http://127.0.0.1:8000/docs
"""
import asyncio
import hashlib
import os
import shutil
import signal
import threading

import chess
import httpx
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from engine import EngineManager
from review import SF, book, grade, review

app = FastAPI(title="Chess Review")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],  # Vite dev
    allow_methods=["*"],
    allow_headers=["*"],
)

lock = asyncio.Semaphore(1)  # one engine at a time (it already uses many threads)
cache = {}                   # (pgn hash, depth, time) -> result
move_cache = {}              # (fen_before, uci, depth) -> graded move
engine_mgr = EngineManager()


class Req(BaseModel):
    pgn: str
    depth: int = 18
    movetime: float | None = None  # seconds per position; overrides depth
    existing_moves: list[dict] | None = None
    existing_graph: list[float] | None = None
    start_eval: dict | None = None


def key(r):
    return (hashlib.sha1(r.pgn.encode()).hexdigest(), r.depth, r.movetime)


@app.on_event("startup")
def warm():
    book()  # load openings once
    engine_mgr.start()


@app.on_event("shutdown")
def shutdown():
    engine_mgr.stop()


@app.get("/health")
def health():
    return {"ok": True, "engine": SF, "found": shutil.which(SF) is not None}


@app.post("/backend/restart")
async def restart_backend():
    """Restart the Stockfish engine manager and clear in-memory caches."""
    engine_mgr.stop()
    cache.clear()
    move_cache.clear()
    engine_mgr.start()
    return {"ok": True, "engine": SF, "found": shutil.which(SF) is not None}


@app.post("/backend/stop")
async def stop_backend():
    """Stop the Stockfish engine and shut down the backend server."""
    engine_mgr.stop()
    loop = asyncio.get_running_loop()
    loop.call_later(0.15, os.kill, os.getpid(), signal.SIGTERM)
    return {"ok": True, "status": "stopping"}


@app.post("/review")
async def do_review(r: Req):
    k = key(r)
    if k in cache:
        return cache[k]
    async with lock:
        try:
            res = await asyncio.to_thread(review, r.pgn, r.depth, r.movetime)
        except ValueError as e:
            raise HTTPException(400, str(e))
    cache[k] = res
    return res


@app.websocket("/ws/review")
async def ws_review(ws: WebSocket):
    """Send {"pgn": ..., "depth": 18}. Streams progress and per-move results,
    then {"type": "result", "data": {...}} or {"type": "error", "msg": ...}."""
    await ws.accept()
    cancel_ev = threading.Event()
    watcher = None
    try:
        r = Req(**await ws.receive_json())
        k = key(r)
        if k in cache:
            await ws.send_json({"type": "result", "data": cache[k]})
            return
        loop = asyncio.get_running_loop()
        q: asyncio.Queue = asyncio.Queue()

        def move_cb(ev: dict):
            loop.call_soon_threadsafe(q.put_nowait, ev)

        async def watch_disconnect():
            try:
                while True:
                    await ws.receive()
            except Exception:
                cancel_ev.set()

        watcher = asyncio.create_task(watch_disconnect())

        async with lock:
            job = asyncio.create_task(
                asyncio.to_thread(
                    review, r.pgn, r.depth, r.movetime,
                    move_cb=move_cb, cancel_event=cancel_ev,
                    existing_moves=r.existing_moves,
                    existing_graph=r.existing_graph,
                    start_eval=r.start_eval,
                )
            )
            while not job.done() or not q.empty():
                if cancel_ev.is_set() and job.done():
                    break
                try:
                    ev = await asyncio.wait_for(q.get(), 0.2)
                    if cancel_ev.is_set():
                        break
                    await ws.send_json(ev)
                    if ev.get("type") in ("start", "move"):
                        await ws.send_json({
                            "type": "progress",
                            "done": ev["done"],
                            "total": ev["total"],
                        })
                except asyncio.TimeoutError:
                    pass
            if cancel_ev.is_set():
                await job
                return
            res = job.result()
        cache[k] = res
        await ws.send_json({"type": "result", "data": res})
    except (WebSocketDisconnect, InterruptedError):
        cancel_ev.set()
    except Exception as e:
        cancel_ev.set()
        try:
            await ws.send_json({"type": "error", "msg": str(e)})
        except Exception:
            pass
    finally:
        cancel_ev.set()
        if watcher is not None:
            watcher.cancel()
        try:
            await ws.close()
        except Exception:
            pass


class MoveReq(BaseModel):
    fen_before: str
    uci: str
    elo: int = 1500
    prev_uci: str | None = None
    prev_cls: str | None = None
    depth: int = 18


class LineReq(BaseModel):
    fen_before: str
    moves: list[str]
    elo: int = 1500
    depth: int = 18


@app.post("/move")
async def eval_move(r: MoveReq):
    try:
        b = chess.Board(r.fen_before)
        m = chess.Move.from_uci(r.uci)
    except ValueError as e:
        raise HTTPException(400, f"Invalid FEN or UCI: {e}")
    if m not in b.legal_moves:
        raise HTTPException(400, f"Illegal move: {r.uci}")

    ck = (r.fen_before, r.uci, r.depth)
    if ck in move_cache:
        return move_cache[ck]

    prev_m = None
    if r.prev_uci:
        try:
            prev_m = chess.Move.from_uci(r.prev_uci)
        except ValueError:
            prev_m = None

    try:
        lines_b, lines_nb = await engine_mgr.scan_move(b, m, r.depth)
    except RuntimeError as e:
        raise HTTPException(503, str(e))

    res = grade(
        b, m, lines_b, lines_nb,
        elo=r.elo,
        prev=prev_m,
        prev_cls=r.prev_cls,
        in_book=False,
        ply=b.ply() + 1,
    )
    move_cache[ck] = res
    return res


@app.post("/line")
async def eval_line(r: LineReq):
    try:
        b = chess.Board(r.fen_before)
    except ValueError as e:
        raise HTTPException(400, f"Invalid FEN: {e}")

    cur = b.copy()
    move_objs: list[chess.Move] = []
    for u in r.moves:
        try:
            m = chess.Move.from_uci(u)
        except ValueError as e:
            raise HTTPException(400, f"Invalid UCI {u}: {e}")
        if m not in cur.legal_moves:
            raise HTTPException(400, f"Illegal move: {u}")
        move_objs.append(m)
        cur.push(m)

    if not move_objs:
        return []

    try:
        scans = await engine_mgr.scan_line(b, move_objs, r.depth)
    except RuntimeError as e:
        raise HTTPException(503, str(e))

    out = []
    cur = b.copy()
    prev_m = None
    prev_cls = None
    for i, m in enumerate(move_objs):
        mv = grade(
            cur, m, scans[i], scans[i + 1],
            elo=r.elo,
            prev=prev_m,
            prev_cls=prev_cls,
            in_book=False,
            ply=cur.ply() + 1,
        )
        out.append(mv)
        prev_m = m
        prev_cls = mv["cls"]
        cur.push(m)
    return out


@app.websocket("/ws/live")
async def ws_live(ws: WebSocket):
    """Stream live multi-PV analysis. Client sends {"fen": ..., "multipv": 3}."""
    await ws.accept()
    loop = asyncio.get_running_loop()
    active_fen: str | None = None
    stop_event: threading.Event | None = None
    worker: asyncio.Task | None = None

    async def stop_worker():
        nonlocal stop_event, worker
        if stop_event is not None:
            stop_event.set()
        engine_mgr.cancel_live()
        if worker is not None:
            try:
                await worker
            except Exception:
                pass
            worker = None

    async def send_if_current(payload: dict):
        if payload.get("fen") != active_fen:
            return
        try:
            await ws.send_json(payload)
        except Exception:
            pass

    try:
        while True:
            msg = await ws.receive_json()
            fen = msg.get("fen")
            multipv = max(1, min(5, int(msg.get("multipv", 3))))
            if not fen:
                await ws.send_json({"type": "error", "msg": "Missing fen"})
                continue
            try:
                chess.Board(fen)
            except ValueError as e:
                await ws.send_json({"type": "error", "msg": f"Invalid FEN: {e}"})
                continue

            await stop_worker()
            active_fen = fen
            stop_event = threading.Event()
            ev = stop_event

            def on_info(payload: dict):
                if ev.is_set() or payload.get("fen") != active_fen:
                    return
                loop.call_soon_threadsafe(
                    lambda p=payload: asyncio.create_task(send_if_current(p))
                )

            async def run_live(f=fen, mp=multipv, se=ev, cb=on_info):
                try:
                    await engine_mgr.stream_live(f, mp, se, cb)
                except Exception as e:
                    if not se.is_set() and f == active_fen:
                        await send_if_current({"type": "error", "msg": str(e)})

            worker = asyncio.create_task(run_live())
    except WebSocketDisconnect:
        pass
    finally:
        active_fen = None
        await stop_worker()
        try:
            await ws.close()
        except Exception:
            pass


@app.get("/chesscom/{user}/games")
async def chesscom_games(user: str, limit: int = 10):
    """Recent games of a chess.com user (public API, no key needed)."""
    hdr = {"User-Agent": "chess-review-local/1.0"}
    async with httpx.AsyncClient(headers=hdr, timeout=15) as c:
        a = await c.get(f"https://api.chess.com/pub/player/{user.lower()}/games/archives")
        if a.status_code != 200:
            raise HTTPException(404, "User not found")
        games = []
        for url in reversed(a.json().get("archives", [])):
            g = await c.get(url)
            games += reversed(g.json().get("games", []))
            if len(games) >= limit:
                break
    out = []
    for g in games[:limit]:
        if "pgn" not in g:
            continue
        out.append({
            "url": g.get("url"),
            "time_class": g.get("time_class"),
            "end_time": g.get("end_time"),
            "white": {k: g["white"].get(k) for k in ("username", "rating", "result")},
            "black": {k: g["black"].get(k) for k in ("username", "rating", "result")},
            "pgn": g["pgn"],
        })
    return out
