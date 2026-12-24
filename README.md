# Clio

A personal life log that you host yourself. During the day you jot quick notes on your phone: a line of text, a photo, a voice note. Each one is in your log right away, and Clio works out the rest: who you saw, where you went, what you ate, and what you watched and read.

It is meant to answer two questions at any time:

- When did I last see Grandma?
- Where have I eaten, what did I have, and how does it rank against everything else?

It is named for Clio, the Greek Muse of history: the one who keeps the record of what happened, and a daughter of Memory.

## Progress

Last updated 2026-12-24. Phases 0 to 6 are built and running on the server, and the owner started using it on 2026-12-22. The first real notes changed the plan: the evening review is gone, a note is an entry right away, and Clio works out the rest, tags and gifts included. All of that is built now, and so are the ways to bring in old records: books, lists, notes, years of photos and Google Timeline. Long notes that drift from one thing to the next are read much better since 2026-12-24. The run each night also takes who was there and where from the day's photos and the calendar, once those are connected. A photo you add to a note helps with that too: Clio finds it again in Immich and shows it once. A tag you say the purpose of finds the older entries it fits as well, for one yes. Clio finds trips by itself, from photos, a Timeline or just your words, and puts a tag on all of one with a tap. What has a tag can be shared as a page with a link, with more photos of those days when you want them. The pages have a public address of their own since the evening of 2026-12-23. The extras have begun: birthdays and holidays that are coming up are on the start page, a holiday with what you did on the last one, and the phone can say so a week ahead. Clio picks birthdays up from your notes.

| Phase | Status | Still open |
|---|---|---|
| 0. Foundations: server, login, backups | Built | |
| 1. Quick capture: notes, photos and voice from the phone | Built | Checked on an emulated phone, not yet on a real one |
| 2. From notes to entries: the assistant, photos, calendar | Built | A week of real days, with photos and the calendar connected. Comparing the local model with cloud ones |
| 3. Browse and search: pages, questions, covers | Built | Posters for films. Their year and director are looked up already |
| 4. Lists and rankings | Built | |
| 5. Bringing in old records | Built | The owner's own old notes, photos and Timeline |
| 6. Sharing trips and albums | Built | |
| 7. Extras: birthdays, iPhone, Jellyfin, Audiobookshelf and others | Birthdays and holidays are built | Optional, one at a time |

What the first real day asked for, in this order:

- [x] Clio reads a note better: whole paragraphs, your own words kept, no strangers from books and films, nobody "seen" who only came up in a plan or a memory, "4 stars" understood, fewer needless questions
- [x] Long notes, the kind with a whole day in them: who and what is named in passing is found too, and whoever only wrote or was only talked about was not there. On notes that others made up, Clio finds nine of ten things now, where it was not quite eight
- [x] A note is an entry right away and gets filled in by itself. No inbox, no day to finish, and any earlier day can be added to
- [x] What Clio is not sure about waits as questions on one page, from all days
- [x] A run each night: notes about one thing become one entry, which can be taken apart again, and the rest of the day answers questions like "Which Sam?" first
- [x] Who was there and where from the day's photos and the calendar, in the run each night, with a question where it could be and need not be
- [x] Tags worked out from your notes, with no # needed, and one tap to take a wrong one off
- [x] Making a new list by saying so, and plain words on a list, like milk or a passport
- [x] Tags with details, like who a gift is from and who it is for, and lists that fill themselves from a tag. Gifts work this way
- [x] Clio filling in those details from your notes: "Got Mom a blanket for Christmas" is from you, to Mom, for Christmas, with nothing to fill in
- [x] Several presents in one note, each on a line of its own with who gave it to whom, and presents noticed more often in the first place. Whoever is only on a list of who gets what does not count as somebody you met that day
- [x] Starting such a list and adding to it by saying so: "make a list of all my gifts", "add a blanket for Mom to my gifts list"
- [x] A page with all your tags. Say what one is for in your own words and Clio goes by that, give it another name, leave it to yourself, or delete it
- [x] A new tag for what was logged before it, too: Clio looks through your older entries and shows the ones it fits together, for one yes
- [x] Questions about them, like "What did I give Mom last year?" or "How much was the last oil change?"
- [x] Tags and their details in imports and exports, so nothing about a gift is lost on the way out or back in
- [x] Tags for old notes that you paste, with their details, so an old gift is a gift too

Phase 5, part by part:

- [x] The importer: shows what would come in, reports what changed since last time, and can be undone
- [x] A Goodreads library
- [x] Lists pasted from old notes
- [x] Dated notes, like "5/12/19 dinner with Sam", read by the assistant
- [x] Export: the whole log as one file, which can be imported again
- [x] Years of photos from Immich: who you were with and where you were away from home, for the years before your log begins
- [x] A queue of old photos to write about: group by group, a few words become an entry on the day they were taken, with the photos, who and where
- [x] Google Timeline: trips, days at the places in your log, and places you kept going back to, from the file your phone exports. Tried with made-up files only

Phase 6, part by part:

- [x] A page with a link of its own, made of a tag, a day or a memory, for people without a login. You choose the photos and the words, and it can be taken down. Its public address is on since 2026-12-23
- [x] Picking several entries in the log, to put a tag on all of them or to share them. This is how a trip or an album is made
- [x] Trips that Clio finds by itself, from the days away from home, each offered with a name. For that a note now also says which town you were in: "Flew to Denver" is Denver
- [x] More photos of those days from Immich, besides the ones the entries have, to pick from while you make a page

Phase 7, one extra at a time:

- [x] Birthdays coming up: on the start page, on the phone a week ahead and on the day, and on the person's page with what your lists say about them
- [x] Birthdays picked up from your notes: "Mom's birthday is March 14" is on Mom's page, and after a birthday dinner Clio asks when it is, once
- [x] Holidays, with what you did on the last one, on the start page and on the phone a week ahead

Waiting on the owner:

- Trying the app and its widget on a real phone
- Connecting Immich and the calendar, then a week of real days
- Bringing in old lists and old notes. The Goodreads library is in
- Exporting the Timeline from their phone and picking the file on the Import page, which says how. No real one has been tried yet
- Saying whether films should have posters too. That takes a free key from a film catalog
- A key for a cloud model, to compare it with the local one

[PLAN.md](PLAN.md) is the full plan: scope, vocabulary, data model and what each phase must prove before it counts as done.

## What works today

During the day:

- Quick capture on Android: a typed note, a photo or a voice note, from the app, a home screen widget, a quick-add notification, or the share button of another app
- Voice notes turned into text on your own machine
- Every note is an entry in your log at once, in your own words. A moment later Clio has filled in who, where, what and how you liked it, and says that it did. One tap says it is right, another goes back to just your words
- "Drove up to Duluth" knows the town you were in, and "Mom is still in Tucson" knows that you were not
- A long note about a whole day becomes an entry for each main thing in it, with your own sentences shared out among them. It takes about fifteen seconds
- Tags come from what a note says: "Got Mom a blanket" is a gift and "Oil change, $60" is about the car, with no # to type. The ones you use yourself come first, a plain dinner gets none, and one tap takes a wrong one off for good
- A tag of your own, by saying what it is for: "dreams I had at night", or "presents I gave, not the ones I got". Clio goes by that from then on, and shows you the older entries it fits, to put it on all of them with one tap. A tag for things about space finds "Watched Gravity" as well. Any tag can also be left to you alone

At night, when the day is over:

- Notes about the same thing become one entry: "At Joe's with Dana", "short rib is unreal" and "Dana paid" are one dinner. Every word is kept, and one tap takes it apart again
- What the rest of the day makes clear is not asked about
- "Dinner was so good" gets its photos, whoever is in them and the restaurant they were taken at. One photo on the note is enough to find the others from that dinner. "The concert was loud" gets the place from your calendar. The entry says where it has that from, one tap takes it off again, and where Clio is not sure it asks, with the photos next to the question

Any day, whenever you like:

- A page per day with one box to write in, for today and for any earlier day. There is nothing to finish, and nothing counts the days you did not look at
- Questions about what was not clear, like "Which Sam?" or "Who was at dinner?", on the day and together on a page of their own. The entry is in the log either way, and any question can be skipped
- The day's photos from your own [Immich](https://immich.app), grouped by where and when you took them, each group one tap from an entry. A place you saved is suggested the next time you are near it, and people Immich recognizes are matched to your log once
- What was in your calendar that day, next to your entries. An event is only what was planned: it becomes part of the log when you make an entry of it
- An evening reminder on the phone, if you want one
- Birthdays from what you write. "Mom's birthday is March 14" or "Dana turned 40 today" goes on their page, and one tap takes it off again. After "Dana's birthday dinner" Clio asks when it is
- Birthdays of the next two weeks on the start page. The phone reminds you a week ahead and on the day, if you want it to, and a tap opens that person's page: how old they turn, what is on your lists for them, and what you gave them before
- Holidays the same way, from Valentine's Day to New Year's Eve, each with what you did on the last one: "Thanksgiving in 10 days. Last year: Dinner at Grandma's". A tap opens that day. A holiday your log has nothing of is left out

Looking back:

- A page per person, place, dish, book and film, with the last time and everything logged about it
- The whole log by month, narrowed down by kind, by tag and by days, written like "Nov 3 to 14, 2018", and searched by any word in it. Typing a name shows when you last saw them, were there or had it, and how you liked it
- Trips that Clio finds by itself: days away from home that follow each other, out of your photos, your Timeline, or nothing but your words. "Flew to Denver" on Friday and "flew home" on Sunday are enough. Once you are back it offers a name, like "Denver 2026", and one tap puts that tag on everything of those days. You can give it another name, leave something out, or say that it was no trip
- Picking several entries, a whole month or everything a search finds, and putting one tag on all of them. That is how you make a trip or an album yourself. One tap takes it back
- Questions in plain language: "When did I last see Grandma?", "What did I eat at Joe's?", "What's on my reading list that Sam recommended?" The answer always comes from your log and your lists, with what it rests on
- Questions about what a tag says more about: "What did I give Mom last year?", "Who gave me the teapot?", "How much was the last oil change?" This works for tags and details of your own too
- What happened on this day in earlier years
- Looking up a book in [Open Library](https://openlibrary.org) or a show in [TVmaze](https://www.tvmaze.com), for its author, year and cover, and a film in [Wikipedia](https://www.wikipedia.org), for its director and year

Lists:

- Lists of anything: films to see, books to read, restaurants to try, things to pack, favorites in order. Nothing on a list has to be in the log yet. When an entry says you watched the film, it offers to tick it off. A list can be searched and narrowed down, by city or by who suggested it
- Saying "add Dune to my watch list" or "Sam says I should read Babel" in a note, and it is on that list. "Had lunch with Sam and put Dune on my watch list" does both, and "add milk to the grocery list and Dune to my watch list" goes on two
- A new list by saying so: "Start a list of ramen places to try: Kasama, Wasabi", or "add milk and eggs to the shopping list" when there is none yet. In any note, or in the box on the Lists page. It is there at once, and one tap takes it back
- Tags that say more. A gift has what it is, who it is from, who it is for and the occasion, and a concert has who played. Clio takes them from your note, and leaves empty what it does not say. "I gave Mom a scarf, she gave me a cookbook, and Dad got socks from Nora" is three presents, each with its own giver. Which details a tag has is up to you, for any tag
- Lists that fill themselves from a tag. Whatever is a gift is on your list of gifts, and it narrows down to Mom, to Christmas or to a year. Say "make a list of all my gifts" and it is there with everything on it. "Add a blanket for Mom to my gifts list" is a gift of today, with no form to fill in
- Favorites in order. Say how somewhere new was, answer "which was better?" up to three times, and it has its place. When you go back, it asks whether that still holds

Old records:

- Bringing in your Goodreads library: books, when you read them, your stars and reviews, and your shelves as lists. A book without a date counts as read all the same, and you can put in the year later. You see what would come in first, a book you already have is not added twice, and an import can be undone. Any other source can be written in [one plain format](PLAN.md#7-backfill-format)
- Pasting lists out of your old notes, headings, check marks, ratings and all: books to read, favorite restaurants, birthdays. You see how each line was read and can put it right before it is saved
- Pasting old notes with dates, like "5/12/19 - dinner w/ Sam at Joe's, short rib was amazing". The assistant works out who, where and what, and the tags: "xmas: gave Omar a kettle" goes on your list of gifts. Your own words stay as they are. You see each next to what it made of it, and a name you correct is right everywhere
- Your years of photos in Immich, looked through for who you were with and which towns you were in. You pick who and what counts, and every such day from before your log begins becomes an entry with its photos: "Chicago, with Grandma". Being at home does not count, and Clio works out where that was and when you moved
- Old photos to write about, one group after the other: first the albums you made in Immich, then trips, then evenings with people. You see the photos with who, where and when, type or say a few words, and that day has an entry in your words with the photos on it. "I remember this one, Marcus drove us" puts Marcus there. A group can wait for later or be skipped, and you can stop whenever you like
- Your Google Timeline, from the file your phone exports: trips, days at the places in your log, and places you kept going back to. The file has no names for those, so you give them one: "39 days, mostly on Sundays, from about noon" is Mom's house, and every one of these days is an entry there. The file is read in your browser, and only where you stayed and when goes to your server
- Downloading everything as one zip file: your whole log as plain text, with the photos and recordings of your quick notes. Imported again, it makes the same log on another server, or brings back what you deleted by mistake

Sharing, once the server has an address for it:

- A page out of everything with a tag, like a trip, out of some days, out of entries you picked, or out of what happened on this day years ago. It has a link to send, and whoever gets it needs no login and no app
- It starts with dates, towns and photos, and nothing you wrote. Your own words come along where you say so, and it tells you whom the page names before anybody else sees it
- More of your photos of those days, picked out of Immich, also from a day you wrote nothing about. Each has its place in the day, before or after what you wrote
- What you see before sharing is the page itself. It stays that way until you share it again, whatever happens to your log
- Taking it down deletes the page and its photos at once, or it does so by itself after a week, a month or a year. The copies of photos do not say where they were taken

Running it:

- Login by emailed code, with accounts made ahead of time and sign-up off
- An assistant that runs on a small language model on the server's own graphics card
- Nightly backups with a restore test, and one before every update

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

The assistant is optional and off until you give the server a model. That can be a model on the server's own graphics card (`deploy/compose.model.yaml` runs one with [llama.cpp](https://github.com/ggml-org/llama.cpp)), an Anthropic API key for Claude, or the address of any other service with an OpenAI-style API. Without one, notes stay the way you wrote them.

It reads one note at a time and fills in a small form: who, where, what. It never writes your log. The text of an entry is always your own words, and fixed rules hold every name against them, so a person or place you did not mention is left out. Rules also match the names to your log: one clear match is linked, several make a question, and a new one gets a page. An entry you changed is never written over.

A question about the log works the other way round from a chatbot. The model never answers it: it only says what to look for, and the database finds that in your log. The page shows how the question was understood, so a wrong reading is easy to spot. The model sees the question and the names in it, not the log.

The local model runs entirely on the graphics card or not at all: when the card is full it waits its turn instead of falling back to the processor. The default, Google's Gemma 4 E4B, takes a bit over 5 GB of the card while in use, reads a note in about a second and a half and a question in about one, and lets go of the card after five idle minutes.

Photos stay in Immich. Clio reads a day's photos when you open the day, with a key that can only look, and an entry keeps a pointer to the ones it was made from. The key is stored encrypted with a secret that is not in the database.

A calendar is connected with its secret address (Google Calendar gives you one), which is stored the same way. The server reads the calendar when you open a day and keeps a copy in memory for ten minutes. It follows such an address only to the public internet, never into the network it runs on.

A title is looked up only when you press the button for it. The server asks the catalog, so your phone and browser never contact it, and it is sent the words you typed and nothing else. The cover of something in your log is kept on the server, so it is in your backups and does not depend on the catalog.

A page you share is a folder of plain files: the page and smaller copies of its photos, without anything the camera wrote into them. A small file server hands it out that can read that one folder and nothing else. So a page is up exactly as long as its folder is there, and nothing in it leads back to your log.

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

Until `SMTP_URL` is set, login codes are printed to the server's log instead of emailed. Without `TRANSCRIBE_URL`, recordings are kept and wait for a speech service. Without `ANTHROPIC_API_KEY` or `MODEL_URL`, days are written by hand. Without `IMMICH_URL`, days have no photos next to them. Without `SHARE_URL`, nothing can be shared; `.env.example` has a line to try it with.

```bash
pnpm typecheck
pnpm test                            # the server tests need the local Postgres running
pnpm --filter @clio/server model:try MODEL_URL=... MODEL_NAME=...    # score a model on made-up days
```

## Host it yourself

`deploy/compose.yaml` runs four containers: Postgres, the server (which also serves the browser app), the speech service, and a nightly backup. The speech service expects an NVIDIA graphics card.

1. On the server, run `deploy/server-init.sh` once with `BASE_URL`, `DATA_DIR` and `BACKUP_DIR` set. It writes a `.env` with fresh secrets and creates the data folders. (The first `scripts/deploy.sh` run puts the script there.)
2. From your computer, `scripts/deploy.sh` copies the code over SSH and restarts the stack. It uses the SSH host `media-server` unless `CLIO_HOST` says otherwise.
3. Make your account: `docker compose exec app node dist/cli/create-user.js you@example.com "Your name"`.
4. `scripts/android-install.sh` builds the Android app and installs it on a connected phone.
5. To have your notes filled in, pick one:
   - A model on the server's graphics card. Add `compose.model.yaml` to `COMPOSE_FILE` in `.env` and set `MODEL_URL=http://model:8080/v1` and `MODEL_NAME=gemma-4-e4b`, then `docker compose up -d`. The first start downloads 5 GB.
   - Claude. `python3 set-secret.py ANTHROPIC_API_KEY < file-with-the-key`, then `docker compose up -d app`. The key is read from the file, so it never shows in a command line.

   `docker compose exec app node dist/cli/try-model.js --times 2` runs a set of made-up days through whichever model is set up (`--long` and `--rambling` take made-up notes instead) and counts what it got right.

6. To share pages, give them a public name of their own that leads to nothing else, such as `share.example.com`. Add `compose.proxy.yaml` and `compose.shares.yaml` to `COMPOSE_FILE`, set `SHARE_URL=https://share.example.com`, have your reverse proxy forward that name to `clio-shares:8080`, then `docker compose up -d`. A page's address is all that keeps it private, so if the proxy writes a log, leave the first part of the path out of it. Without `SHARE_URL` the app does not offer to share.

The server publishes no port to the internet by itself. Put it behind something that gives it HTTPS: a tailnet (Tailscale Serve), a reverse proxy, or both. `deploy/compose.proxy.yaml` joins the server to a reverse proxy's Docker network.

If you make the login page public, these are what guard it:

- Sign-up is off. Only accounts you created can log in, and login mail is never sent to an address without an account.
- One caller gets five code requests and ten guesses in five minutes. One inbox gets five login mails in fifteen minutes. A code stops working after three wrong guesses.
- Uploaded files are never served as web pages.

## Credits

Which town you were in is worked out with places from [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). `scripts/big-cities.py` and `scripts/towns.py` say how the lists were made from them. Books and their covers come from [Open Library](https://openlibrary.org), shows from [TVmaze](https://www.tvmaze.com), and films are found through [Wikipedia](https://www.wikipedia.org) and [Wikidata](https://www.wikidata.org).
