#!/usr/bin/env python3
"""Sets one secret setting in the stack's .env. Run on the server, in ~/clio.

  python3 set-secret.py NAME < file-with-the-value
  ssh media-server 'cd ~/clio && python3 set-secret.py ANTHROPIC_API_KEY' < file-with-the-value

The value is read from standard input, so it never appears in a command line or in the
shell's history, and it is not printed. Changes only that line, or adds it.
Restart afterwards: docker compose up -d app
"""
import os
import re
import sys
import tempfile

if len(sys.argv) != 2 or not re.fullmatch(r"[A-Z][A-Z0-9_]*", sys.argv[1]):
    sys.exit(__doc__)
name = sys.argv[1]
value = sys.stdin.readline().strip()
if not value or re.search(r"\s", value):
    sys.exit("The value is empty or has spaces in it. Nothing was changed.")

with open(".env") as current:
    lines = current.read().splitlines()

found = False
for index, line in enumerate(lines):
    if line.split("=", 1)[0] == name:
        lines[index] = f"{name}={value}"
        found = True
if not found:
    lines.append(f"{name}={value}")

# Written beside the original and swapped in, so a failure half-way cannot leave a broken file.
handle, temporary = tempfile.mkstemp(dir=".", prefix=".env.")
with os.fdopen(handle, "w") as out:
    out.write("\n".join(lines) + "\n")
os.chmod(temporary, 0o600)
os.replace(temporary, ".env")
print(f"{name} stored ({len(value)} characters).")
