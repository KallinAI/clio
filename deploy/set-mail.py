#!/usr/bin/env python3
"""Points the stack's login emails at Resend. Run on the media server, in ~/log-my-life.

Reads two lines on standard input, so nothing secret appears in a command line:
  line 1: the Resend API key
  line 2: the address to send from, on a domain verified in Resend

Rewrites SMTP_URL and MAIL_FROM in .env and leaves every other line alone.
Restart the app afterwards: docker compose up -d app
"""
import os
import re
import sys
import tempfile
from urllib.parse import quote

key = sys.stdin.readline().strip()
sender = sys.stdin.readline().strip()

if not key or re.search(r"\s", key):
    sys.exit("The API key is empty or has spaces in it. Nothing was changed.")
if not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", sender):
    sys.exit(f"'{sender}' does not look like an email address. Nothing was changed.")

# Resend's mail server: the user name is always "resend" and the password is the API key.
settings = {
    "SMTP_URL": f"smtps://resend:{quote(key, safe='')}@smtp.resend.com:465",
    "MAIL_FROM": f"Log My Life <{sender}>",
}

with open(".env") as current:
    lines = current.read().splitlines()

seen = set()
for index, line in enumerate(lines):
    name = line.split("=", 1)[0]
    if name in settings:
        lines[index] = f"{name}={settings[name]}"
        seen.add(name)
lines += [f"{name}={value}" for name, value in settings.items() if name not in seen]

# Written beside the original and swapped in, so a failure half-way cannot leave a broken file.
handle, temporary = tempfile.mkstemp(dir=".", prefix=".env.")
with os.fdopen(handle, "w") as out:
    out.write("\n".join(lines) + "\n")
os.chmod(temporary, 0o600)
os.replace(temporary, ".env")
print(f"Login emails will be sent from {sender} through Resend. Key stored ({len(key)} characters).")
