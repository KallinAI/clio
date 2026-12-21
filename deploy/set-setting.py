#!/usr/bin/env python3
"""Sets plain (not secret) settings in the stack's .env. Run on the server, in ~/log-my-life.

  python3 set-setting.py NAME=value [NAME=value ...]

Changes only the named lines and adds any that are missing. Restart afterwards: docker compose up -d
"""
import os
import sys
import tempfile

changes = dict(argument.split("=", 1) for argument in sys.argv[1:])
if not changes:
    sys.exit(__doc__)

with open(".env") as current:
    lines = current.read().splitlines()

seen = set()
for index, line in enumerate(lines):
    name = line.split("=", 1)[0]
    if name in changes:
        lines[index] = f"{name}={changes[name]}"
        seen.add(name)
lines += [f"{name}={value}" for name, value in changes.items() if name not in seen]

handle, temporary = tempfile.mkstemp(dir=".", prefix=".env.")
with os.fdopen(handle, "w") as out:
    out.write("\n".join(lines) + "\n")
os.chmod(temporary, 0o600)
os.replace(temporary, ".env")
print("set: " + ", ".join(sorted(changes)))
