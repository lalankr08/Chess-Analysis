"""Opening book from the Lichess chess-openings database (CC0).

Maps every known opening position to (eco, name). Used to mark
"book" moves and to name the opening.
"""
import csv
import glob
import os

import chess

DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")


class Book:
    def __init__(self, d=DIR):
        self.pos = {}
        for f in sorted(glob.glob(os.path.join(d, "*.tsv"))):
            with open(f, encoding="utf-8") as fh:
                for r in csv.DictReader(fh, delimiter="\t"):
                    b = chess.Board()
                    for t in r["pgn"].split():
                        if t[0].isdigit():
                            continue  # skip "1." move numbers
                        b.push_san(t)
                    self.pos[b.epd()] = (r["eco"], r["name"])

    def get(self, b):
        return self.pos.get(b.epd())
