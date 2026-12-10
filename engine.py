"""Persistent Stockfish engine manager for interactive endpoints."""
import asyncio
import os
import threading
import time

import chess
import chess.engine

from review import SF, scan, to_san


def _white_eval_from_score(b, s):
    if s is None:
        if b.is_checkmate():
            return {"mate": 0, "win": "black" if b.turn == chess.WHITE else "white"}
        return {"cp": 0}
    s = s.pov(chess.WHITE)
    if s.is_mate():
        return {"mate": s.mate()}
    return {"cp": s.score()}


class EngineManager:
    def __init__(self):
        self.lock = asyncio.Lock()
        self._eng: chess.engine.SimpleEngine | None = None
        self._active_analysis = None

    def start(self):
        if self._eng is not None:
            return
        try:
            eng = chess.engine.SimpleEngine.popen_uci(SF)
            eng.configure({
                "Threads": max(1, (os.cpu_count() or 2) // 2),
                "Hash": 256,
            })
            self._eng = eng
        except FileNotFoundError:
            self._eng = None

    def stop(self):
        self.cancel_live()
        if self._eng is not None:
            try:
                self._eng.quit()
            except Exception:
                pass
            self._eng = None

    def cancel_live(self):
        a = self._active_analysis
        if a is not None:
            try:
                a.stop()
            except Exception:
                pass

    def _ensure(self):
        if self._eng is None:
            self.start()
        if self._eng is None:
            raise RuntimeError(f"Stockfish not found ({SF})")
        return self._eng

    async def scan_move(self, b: chess.Board, m: chess.Move, depth: int):
        async with self.lock:
            def _run():
                eng = self._ensure()
                lim = chess.engine.Limit(depth=depth)
                nb = b.copy()
                nb.push(m)
                return scan(eng, b, lim), scan(eng, nb, lim)

            return await asyncio.to_thread(_run)

    async def scan_line(self, b: chess.Board, moves: list[chess.Move], depth: int):
        async with self.lock:
            def _run():
                eng = self._ensure()
                lim = chess.engine.Limit(depth=depth)
                cur = b.copy()
                scans = [scan(eng, cur, lim)]
                for m in moves:
                    cur.push(m)
                    scans.append(scan(eng, cur, lim))
                return scans

            return await asyncio.to_thread(_run)

    async def stream_live(
        self,
        fen: str,
        multipv: int,
        stop_event: threading.Event,
        on_info,
    ):
        async with self.lock:
            def _run():
                eng = self._ensure()
                b = chess.Board(fen)
                if b.is_game_over():
                    ev = _white_eval_from_score(b, None)
                    on_info({"type": "info", "fen": fen, "depth": 0, "lines": [{"eval": ev, "pv_san": [], "pv_uci": []}]})
                    return

                lim = chess.engine.Limit(depth=30, time=60)
                lines: dict[int, dict] = {}
                cur_depth = 0
                last_sent = 0.0

                def _emit(force=False):
                    nonlocal last_sent
                    now = time.monotonic()
                    if not force and now - last_sent < 0.25:
                        return
                    if not lines:
                        return
                    ordered = [lines[k] for k in sorted(lines.keys())]
                    on_info({
                        "type": "info",
                        "fen": fen,
                        "depth": cur_depth,
                        "lines": ordered,
                    })
                    last_sent = now

                with eng.analysis(b, lim, multipv=multipv) as analysis:
                    self._active_analysis = analysis
                    try:
                        for info in analysis:
                            if stop_event.is_set():
                                analysis.stop()
                                break
                            pv = info.get("pv")
                            score = info.get("score")
                            if not pv or score is None:
                                continue
                            idx = info.get("multipv", 1)
                            d = info.get("depth", cur_depth)
                            if d > cur_depth:
                                cur_depth = d
                            lines[idx] = {
                                "eval": _white_eval_from_score(b, score),
                                "pv_san": to_san(b, pv, 10),
                                "pv_uci": [m.uci() for m in pv[:10]],
                            }
                            _emit(force=False)
                        if not stop_event.is_set():
                            _emit(force=True)
                    finally:
                        self._active_analysis = None

            await asyncio.to_thread(_run)
