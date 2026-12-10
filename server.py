"""FastAPI server for the review engine.

Run:  uv run uvicorn server:app --reload
Docs: http://127.0.0.1:8000/docs
"""
import asyncio
import hashlib
import shutil

import httpx
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from review import SF, book, review

app = FastAPI(title="Chess Review")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],  # Vite dev
    allow_methods=["*"],
    allow_headers=["*"],
)

lock = asyncio.Semaphore(1)  # one engine at a time (it already uses many threads)
cache = {}                   # (pgn hash, depth, time) -> result


class Req(BaseModel):
    pgn: str
    depth: int = 18
    movetime: float | None = None  # seconds per position; overrides depth


def key(r):
    return (hashlib.sha1(r.pgn.encode()).hexdigest(), r.depth, r.movetime)


@app.on_event("startup")
def warm():
    book()  # load openings once


@app.get("/health")
def health():
    return {"ok": True, "engine": SF, "found": shutil.which(SF) is not None}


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
    """Send {"pgn": ..., "depth": 18}. You get back
    {"type": "progress", "done": n, "total": t} messages, then
    {"type": "result", "data": {...}} or {"type": "error", "msg": ...}."""
    await ws.accept()
    try:
        r = Req(**await ws.receive_json())
        k = key(r)
        if k in cache:
            await ws.send_json({"type": "result", "data": cache[k]})
            return
        loop = asyncio.get_running_loop()
        q = asyncio.Queue()

        def cb(d, t):
            loop.call_soon_threadsafe(q.put_nowait, (d, t))

        async with lock:
            job = asyncio.create_task(
                asyncio.to_thread(review, r.pgn, r.depth, r.movetime, cb=cb))
            while not job.done():
                try:
                    d, t = await asyncio.wait_for(q.get(), 0.5)
                    await ws.send_json({"type": "progress", "done": d, "total": t})
                except asyncio.TimeoutError:
                    pass
            res = job.result()
        cache[k] = res
        await ws.send_json({"type": "result", "data": res})
    except WebSocketDisconnect:
        pass
    except Exception as e:
        try:
            await ws.send_json({"type": "error", "msg": str(e)})
        except Exception:
            pass
    finally:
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
