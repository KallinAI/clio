#!/usr/bin/env python3
"""Clicks through the app in a real browser, on throwaway servers with made-up records.

  scripts/e2e/check.py                all checks, eight side by side
  scripts/e2e/check.py notes gifts    only these (they are in scripts/e2e/checks)

It looks at the browser build, so make that first: pnpm --filter @forget-me-not/mobile build:web
Needs the local Postgres (pnpm db:dev), Docker, and Google Chrome. Made for a Mac: one check zips
files with ditto. Nothing here talks to the real server, a real model or anything on the internet.
What each check said, its pictures and the log of its server are in a folder this prints at the end.
CHECKS_AT_ONCE=4 is for a slower computer, CHECKS_OUT=folder puts them somewhere else. Two of these
at once, from two checkouts, need ports of their own: CHECKS_FROM=20 for the second (the slots are in check-one.sh).
"""
import os
import pathlib
import queue
import subprocess
import sys
import tempfile
import threading
import time

here = pathlib.Path(__file__).resolve().parent
there = sorted(path.stem for path in (here / "checks").glob("*.mjs") if path.stem != "session")
if any(name.startswith("-") for name in sys.argv[1:]):
    sys.exit(__doc__ + "\nThere are: " + ", ".join(there))
unknown = [name for name in sys.argv[1:] if name not in there]
if unknown:
    sys.exit(f"No such check: {', '.join(unknown)}. There are: {', '.join(there)}")
if not (here.parent.parent / "apps/mobile/dist/index.html").exists():
    sys.exit("There is no browser build to look at yet. Make it with: pnpm --filter @forget-me-not/mobile build:web")

# The slow ones first, so that nothing long is left for the end.
SLOW = ["shares", "tell-lists", "notes", "ask-lists", "ranking", "lists", "ask", "search", "paste", "undated", "days"]
names = sorted(sys.argv[1:] or there, key=lambda name: SLOW.index(name) if name in SLOW else len(SLOW))
into = pathlib.Path(os.environ.get("CHECKS_OUT", tempfile.gettempdir())).resolve()
todo: queue.Queue[str] = queue.Queue()
for name in names:
    todo.put(name)
failed: list[str] = []


def lane(slot: int) -> None:
    while True:
        try:
            name = todo.get_nowait()
        except queue.Empty:
            return
        done = subprocess.run(["bash", str(here / "check-one.sh"), name, str(slot), str(into)], capture_output=True, text=True)
        if done.returncode != 0:
            failed.append(name)
        print((done.stdout + done.stderr).strip(), flush=True)


begin = time.time()
first = int(os.environ.get("CHECKS_FROM", "0"))
lanes = [threading.Thread(target=lane, args=(first + slot,)) for slot in range(min(8, len(names), int(os.environ.get("CHECKS_AT_ONCE", "8"))))]
for each in lanes:
    each.start()
for each in lanes:
    each.join()
print(f"{len(names) - len(failed)} of {len(names)} without a failure, {round(time.time() - begin)} s" + (f". Not: {', '.join(sorted(failed))}" if failed else ""))
print(f"What they said, with pictures: {into}/browser-checks")
sys.exit(1 if failed else 0)
