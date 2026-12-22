# Clio

A personal life log that you host yourself. During the day you jot quick notes on your phone: a line of text, a photo, a voice note. Each evening you go through the day, and it becomes records of who you saw, where you went, what you ate, and what you watched and read.

It is meant to answer two questions at any time:

- When did I last see Grandma?
- Where have I eaten, what did I have, and how does it rank against everything else?

It is named for Clio, the Greek Muse of history: the one who keeps the record of what happened, and a daughter of Memory.

## Status

Early. The first two of nine planned phases are built, the foundations and quick capture, and the first step of the third: going through a day by hand.

| Works today | Planned |
|---|---|
| Login by emailed code, with accounts made ahead of time and sign-up off | The assisted nightly session: you talk, it drafts and asks |
| Quick capture on Android: typed note, photo, voice note | Timeline, people, places and search |
| A home screen widget, a quick-add notification, and sharing into the app from other apps | Lists: favorites, things to read and watch, restaurants to try |
| Voice notes turned into text on your own machine | Photos and calendar as suggestions for the day |
| An inbox of your notes in the browser and on the phone | Importing old records, sharing pages with other people |
| A page per day: its notes next to the entries you make from them, with who, where and what | Suggestions that fill those entries in for you |
| A page per person and place, with when you last saw them or were there | |
| Nightly backups with a restore test | An iPhone app |

[PLAN.md](PLAN.md) is the full plan: scope, vocabulary, data model and what each phase must prove before it counts as done.

## Notes are not lost

Quick capture is built so that a note you saved is a note you keep:

- A note is written to the phone's own storage before the app says "Saved". Files are moved out of the cache first, so Android clearing space cannot take them.
- The phone makes up the id of every note and file. Sending the same thing twice is harmless, so the app retries until it gets an answer.
- The phone deletes its copy of a photo or recording only after the server confirms the size and checksum of what it stored.
- With no connection, notes wait on the phone and go out later, in the background.

## How it is built

| Folder | What |
|---|---|
| `packages/schema` | Record definitions shared by the server and the app (Zod). TypeScript source, no build step |
| `apps/server` | The API: Hono on Node 24, Drizzle on Postgres with pgvector, Better Auth |
| `apps/mobile` | One Expo app (SDK 58, Expo Router) for Android, later iPhone, and the browser |
| `deploy` | Dockerfile, Compose stack, backup and restore-test scripts |
| `scripts` | Deploy, Android build and install, a throwaway server for emulator tests |
| `fixtures` | A small sample in the import file format |

Voice notes are transcribed by Whisper large-v3 running in a [speaches](https://github.com/speaches-ai/speaches) container next to the server. Nothing leaves the machine. There is no separate job queue: a stored recording that has no words yet is the work list.

## Run it on your computer

You need Node 24, pnpm 10 and Docker.

```bash
pnpm install
cp .env.example .env                 # then set AUTH_SECRET: openssl rand -hex 32
pnpm db:dev                          # Postgres in Docker on 127.0.0.1:54329
pnpm dev:server                      # API on http://localhost:8787

pnpm --filter @clio/server user:create you@example.com "Your name"
pnpm --filter @clio/server fixture:load fixtures/sample.jsonl --email you@example.com
pnpm --filter @clio/mobile web        # browser app on http://localhost:8081
```

Until `SMTP_URL` is set, login codes are printed to the server's log instead of emailed. Without `TRANSCRIBE_URL`, recordings are kept and wait for a speech service.

```bash
pnpm typecheck
pnpm test                            # the server tests need the local Postgres running
```

## Host it yourself

`deploy/compose.yaml` runs four containers: Postgres, the server (which also serves the browser app), the speech service, and a nightly backup. The speech service expects an NVIDIA graphics card.

1. On the server, run `deploy/server-init.sh` once with `BASE_URL`, `DATA_DIR` and `BACKUP_DIR` set. It writes a `.env` with fresh secrets and creates the data folders. (The first `scripts/deploy.sh` run puts the script there.)
2. From your computer, `scripts/deploy.sh` copies the code over SSH and restarts the stack. It uses the SSH host `media-server` unless `CLIO_HOST` says otherwise.
3. Make your account: `docker compose exec app node dist/cli/create-user.js you@example.com "Your name"`.
4. `scripts/android-install.sh` builds the Android app and installs it on a connected phone.

The server publishes no port to the internet by itself. Put it behind something that gives it HTTPS: a tailnet (Tailscale Serve), a reverse proxy, or both. `deploy/compose.proxy.yaml` joins the server to a reverse proxy's Docker network.

If you make the login page public, these are what guard it:

- Sign-up is off. Only accounts you created can log in, and login mail is never sent to an address without an account.
- One caller gets five code requests and ten guesses in five minutes. One inbox gets five login mails in fifteen minutes. A code stops working after three wrong guesses.
- Uploaded files are never served as web pages.
