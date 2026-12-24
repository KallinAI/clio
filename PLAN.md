# Forget Me Not: build plan

Named after the small blue flower on 2026-12-24. It was called Log My Life while it was planned and first built, and Clio, after the Muse of history, for the three days after that. Planning finished 2026-12-21 and was revised the same day after an outside review. Phases 0 to 6 are built, apart from a few leftovers named there; the rest is planned.

## 1. What this is

A personal life log. During the day you jot quick notes on your phone. Each one is in your log right away, and the app works out the rest by itself: who you saw, where you went, what you ate, what you watched and read. Each night it goes over the whole day once more. You can then search, rank and share it all.

Until 2026-12-22 the plan was an evening review, and nothing joined the log without a yes. Some days there is no time for it, so going through a day is now something you can do, not something the log depends on (phase 2, step 4).

It must always be able to answer the two questions that started it:

- When did I last see Grandma?
- Where have I eaten, what did I have, and how does it rank against everything else?

There are two modes of use, and they live on different devices:

| Mode | Where | What |
|---|---|---|
| Adding, during the day | Phone | Quick notes: text, photo, voice |
| Adding, when you have time | Desktop browser (phone also works) | Telling more about a day, answering questions, putting things right |
| Viewing and sharing | Phone | Timeline, people, places, lists, search, shared pages |

## 2. Decisions

| Area | Decision | Reason |
|---|---|---|
| Phone | A real app, Android first, iPhone later | The phone is where you view, share and jot; a web app has no widget and weak iPhone support |
| Framework | React Native with Expo, in TypeScript | One codebase gives the Android app, the iPhone app and the browser page; same language as the server |
| Desktop | Browser build of the same app, for going through a day and for imports | No browsing screens needed there at first |
| Server | TypeScript on Node, Postgres, Docker Compose on the media server | Matches the existing stacks on that machine |
| Access | One public address for the desktop page and the phone app, behind login by emailed code with sign-up off | Changed on 2026-12-21 so the log opens in any browser and the phone needs no Tailscale. It was Tailscale only before |
| Photos | Immich photos are referenced, not copied; anything captured in the app is also kept as an upload | The phone backs up to Immich, but a match is never guaranteed |
| Location | Photo GPS plus a location stamp on quick notes when available | No background tracking to build |
| Place names | Your own words and your own GPS; saved places are reused by proximity; outside lookups are optional | Google restricts storing its names and addresses |
| Calendar | Google's secret iCal feed address, handled as a credential | Needs no Google sign-in |
| Gmail | Out for now | Costly to set up, noisy signal |
| Models | Provider is a setting: local GPU, then a free cloud tier, then a paid API | Follow-up question quality decides which one wins |
| Login | Emailed link or code; account created in advance, sign-up off; every record has an owner | Ready for other people without opening the door yet |
| Shared pages | Static snapshots | Later journal edits never leak into something already shared |
| Reminders | Phone notification scheduled on the device | Works when the server is unreachable |
| Offline | Quick notes always save offline; browsing needs a connection, with recent days cached | Full offline browsing needs two-way sync, the most complex part of an app like this |
| Integrations | Every one is an optional connector | Other people will not have this media server |
| First capture path | Home-screen widget | Chosen over share sheet and notification |
| Lists | One generic kind of list holds any things: favorites, books to read, movies and shows to watch, restaurants to try. Every list is searchable | Asked for on 2026-12-21; one design instead of a separate feature per list |
| Notes and entries | A note is an entry from the moment it is sent. The assistant fills in who, where, what and tags, right away and again each night. What it is not sure about goes into a review queue, and nothing waits for the answers | Asked for on 2026-12-22, because some days there is no time to look anything over |
| Tags | A tag can carry details, and a list can fill itself from a tag. Gifts, and whatever comes next, are a tag with details, never a section of their own | Asked for on 2026-12-22; tags and lists should be good enough that nothing needs a special feature |

The four choices that were open when this plan was first written are settled: the iCal feed is kept, gifts became a tag like any other, and Google Places became optional. Tailscale-only access was kept at first and dropped on 2026-12-21 (see Reachability).

## 3. Vocabulary

- **Thing:** a person, place, work (movie, show, book, album), or dish. Each exists once.
- **Entry:** something that happened on a date. "Dinner at Joe's with Grandma, had the short rib" is one entry. A quick note is one from the start.
- **Link:** the connection from an entry to a thing, with a role such as *at*, *with*, *ate*, *watched*.
- **Quick note:** a text, photo or voice clip saved on the phone with its time. For you it is simply an entry. The assistant keeps the note itself behind it, as you wrote it.
- **Signal:** a fact a connector noticed about a day, such as "four photos taken at this spot between 6 and 8 pm" or a calendar event. Signals are suggestions, never records.
- **Nightly run:** the assistant going over a day by itself once the day is over.
- **Review queue:** what the assistant was not sure about after that, as questions you answer when you like.
- **Day page:** one day with its entries, photos, calendar events and questions, and a box to add to it. You can look at it and put things right, and never have to.
- **Connector:** an optional integration that produces signals or looks things up (Immich, calendar, Jellyfin).
- **List:** a named collection of things, such as "Favorite books", "To watch" or "Restaurants to try". A thing can be on a list before it has ever been logged.
- **Trip, album:** a tag, such as "Japan 2018". There is nothing else to one.
- **Shared page:** some of your entries and photos on a page with a link of its own, the way they were when you shared them. It is made of a tag, a day, or entries you pick.

## 4. Architecture

```
Phone app (Android, later iPhone) ──┐
                                    ├─ HTTPS ─ Caddy (public address) ─ API server ─┬─ Postgres (+ pgvector)
Desktop browser ────────────────────┘                                              ├─ files: uploads, shared pages
                                                                                   ├─ background jobs
Share viewers ─ HTTPS ─ Caddy ─ file server that sees only shared pages            ├─ connectors: Immich, calendar, ...
                                                                                   └─ models: local GPU or cloud
```

### Where it runs

A home server, called the media server here, as observed on 2026-12-21:

- Linux Mint 22.3, 4-core i5-3570K, 31 GB RAM, RTX 3060 with 12 GB.
- About 800 GB free on each of the system disk, the main data disk and the backup disk.
- Docker Compose stacks in `~/immich` and `~/media-stack`. This app is a third stack, `~/clio`. The folder kept the name the app had then.
- Caddy on ports 80 and 443 already serves other public sites, with CrowdSec in front. Immich is not public.
- The CPU has AVX but not AVX2. Use Node, not Bun, and check any tool that ships prebuilt binaries.
- Language models run in llama.cpp's own server, a container in this stack (since 2026-12-22).

### Reachability

- **One public address:** since 2026-12-21 the browser app, the phone app and the API they use share one public subdomain. Caddy forwards it to the server over a private Docker network; the server publishes no port to the internet itself. Everything except the login page and the Android app file needs a login.
- **Tailnet address:** how it started, and still there. The API listens on localhost and Tailscale Serve publishes it to the tailnet with HTTPS. Only a phone that still has the first build of the app uses it.
- **What protects the public address:** sign-up is off, so only accounts made in advance can log in. Login is by a code or link emailed to the account's address, and login mail is never sent to an address without an account. One caller gets five code requests and ten guesses in five minutes, one inbox gets five login mails in fifteen minutes, and a code dies after three wrong guesses. CrowdSec sits in front of Caddy. Uploaded files are never served as web pages.
- **Shared pages:** plain files on a public subdomain of their own, handed out by a small container that can read that one folder and nothing else. No cookies, and no connection to the logged-in app. They are the only records readable without a login.
- **Public sign-up:** a separate security review before it is ever turned on.

### Code layout

```
apps/mobile          Expo app: Android, iOS, web
apps/server          API, background jobs, share renderer, importers
packages/schema      Record definitions shared by app and server
```

### Default picks

These are defaults, not commitments; change any of them in phase 0 if something fits better.

| Part | Pick |
|---|---|
| Record definitions and validation | Zod, in `packages/schema` |
| API | Hono, JSON over HTTP, typed client for the app |
| Database access | Drizzle with migrations |
| Background jobs | pg-boss (uses Postgres, no extra service) |
| Login | Better Auth with emailed link and code, sign-up disabled in both |
| App navigation and data | Expo Router, TanStack Query |
| Offline note queue | SQLite on the phone (expo-sqlite) |
| Monorepo | pnpm workspaces |

The app needs an Expo development build, not Expo Go, because the widget is native code. Until it goes in a store, install the Android build by file.

## 5. Data model

Every table has an owner and provenance fields: `source` (manual, session, note, import, or a connector name), `source_id`, and `import_batch_id`.

### Catalog

| Table | Holds | Key fields |
|---|---|---|
| `things` | People, places, works, dishes | `kind`, `name`, `aliases`, `data` (fields per kind) |
| `thing_ids` | Outside identifiers for matching | `thing`, `source` (tmdb, isbn13, google_place, immich_person, jellyfin), `external_id` |
| `tags`, `taggings` | Freeform tags on entries and things. One tag for a name, whatever its capitals | name |
| `tag_details`, `tagging_values` | The details of a tag, and what an entry with it says for each | name and kind of a detail; someone or something from the log, or words; which of several things it is said of |
| `tag_looks` | Entries from before a tag was there, while they are looked through and until you answered | tag, entry, state (waiting, fits, yes, no), what it says for the details |

Fields per kind:

| Kind | Fields |
|---|---|
| person | relationship, birthday (year optional), notes |
| place | category, latitude, longitude, address, city, region, country, `routine` flag for home and work |
| work | medium (movie, tv, book, album, song, podcast, game), creators, year, cover |
| dish | the place it belongs to (optional), cuisine |

A place's name and coordinates come from you: the name from your words, the coordinates from your photos and notes.

### Log

| Table | Holds | Key fields |
|---|---|---|
| `entries` | Things that happened | `day` (empty when nobody knows), `date_precision`, start and end time, timezone, title, body, `status` (proposed or confirmed) |
| `entry_links` | Entry to thing | `role`, `detail` |
| `entry_sources` | Which notes, media and signals an entry was built from | entry, source record |
| `entry_photos` | Which photos and screenshots in Immich belong to an entry | entry, its id in Immich, kind (photo, video, screenshot), when and where it was taken |
| `entry_events` | Which calendar events an entry was built from | entry, the event's id, its title and start |
| `photo_groups` | Old photos to write about, a group each | day, album or town, the photos and who is in them, `state` (waiting, done, skipped), the note that was written about them |
| `days` | One row per date | `status` (open, reviewed, skipped, reopened), raw journal text, one-line summary, whether you gave an answer about a trip on it |
| `day_sessions` | Each time the assistant read a day: what it was given, its reply, the questions and your answers | day, `status` (running, done, failed), model used, what you told, reply, questions, exchange with the model |
| `proposals` | The entries a run suggested | run, position in the reply, `status` (open, accepted, rejected). What a suggestion says is worked out from the run's reply each time it is shown |
| `notes` | Quick notes | `client_id`, captured time, timezone, location (optional), text, `status` (inbox, used, dismissed) |
| `media` | Photos, video, audio | `client_id`, file path for uploads, Immich asset id when matched, checksum, taken time, location; for a recording, its transcript and where transcription stands |
| `signals` | What connectors noticed | `connector`, `kind`, times, payload, `status` (new, used, dismissed) |

Link roles:

| Role | Target | Detail |
|---|---|---|
| `at` | place | |
| `with` | person | medium, required: `in_person`, `call`, `video`, `message`, `unknown` |
| `ate`, `drank` | dish | |
| `watched`, `read`, `listened`, `played` | work | progress (started, continued, finished, abandoned), season and episode, format |
| `mentioned` | any | Referenced but not present: somebody in a plan, whoever a present is for, the author of a book |

Any link can carry a reaction: loved, liked, fine, disliked.

Rules that follow from this:

- "Last saw Grandma" counts only confirmed entries whose `with` link says `in_person`. Calls, messages, mentions, unknown medium and unconfirmed suggestions do not count.
- Matching never merges silently. One exact match is proposed; several candidates produce a question. This covers two people called Grandma and two restaurants with the same name.
- A dish is identified by its name together with its place, so "Short rib" at two restaurants is two dishes.
- A book and its audiobook are one work; the format lives on the link.
- A show is one work; the season and episodes live on the link.
- Every confirmed entry records which notes, media and signals it was built from.
- Material that arrives after a day was reviewed sets the day to reopened. Reopening keeps earlier edits and never duplicates entries.
- The raw journal text and the session transcript are kept forever, so records can be re-extracted when models improve.
- A missed day is any date since the log's start date whose status is still open. Entries dated only to a month or year never enter that queue.

### Dates

Dates carry their own precision: `2014`, `2014-06` and `2014-06-21` are all valid, and a month-only date is shown as a month. An entry can also say that nobody knows when: "read it years ago". Then it counts as done, sits at the end of the log, and is never the first or the last time of anything. Things on a list need no date at all. The local date and timezone are stored explicitly so a day abroad stays the day it was there.

### Lists and shared pages

| Table | Holds | Key fields |
|---|---|---|
| `lists` | Any named collection of things | name, description, `ranked`, `ticks_off`, optional kind it suggests when adding (person, place, work, dish, and a medium or category within that), the tag it fills itself from (then nothing is put on it), the note that asked for it |
| `list_items` | One thing on one list, or a line of plain words | thing or line, position, whether the position is provisional, when it got it, how you found it when no entry says, note, who suggested it (optional person), added date, done date and the entry that completed it |
| `comparisons` | The "which was better" answers, the latest about each two | winner, loser, list |
| `shares` | Pages you shared | what it is made of (a tag, days, or entries), what you chose for it, the name of its folder while it is up, when it was shared and until when, why it is not up any more |

### Plumbing

| Table | Holds |
|---|---|
| `users` | Email, name, home timezone, settings |
| `connector_accounts` | One row per connection someone made: its key or secret address (encrypted), whose account it is, what to leave out |
| `import_batches` | One row per import, so an import can be undone |
| `embeddings` | Vectors for semantic search |

## 6. How the main flows work

### Quick capture

1. Tap a widget button: Note, Photo or Voice. Android widgets cannot contain a text box, so the tap opens the capture screen with the keyboard up or the recorder running.
2. The note and each attachment are written to durable storage on the phone, each with its own id, before "Saved" appears. Camera and audio files default to cache storage, which the system can clear, so they are moved first.
3. Time is always stamped. Location is added when available and never required.
4. Sync retries whenever the app opens and in the background. The server accepts a repeated upload of the same id once, so a retry never duplicates.
5. The phone removes its copy only after the server confirms it has the file.
6. The server keeps every upload. If Immich has the same photo, the record also points at it; the upload is not deleted.
7. Voice clips are transcribed on the server.
8. A note belongs to whoever was logged in when it was saved, and goes into no other log. When somebody else logs in on that phone it waits, out of their sight. One that was saved while nobody was logged in is sent once somebody says that it is theirs.
9. What is more than one note can hold, 20,000 characters or 20 files, becomes several notes before it is saved.

The share sheet and a quick-add notification come after the widget.

### From a note to an entry

Built. See phase 2, step 4.

1. **In the log at once.** What you type, say or photograph is an entry as soon as it is sent, with your own words and the time.
2. **Filled in.** A moment later the assistant adds a title, who, where, which town, what, how you liked it, and tags. A recording is turned into text first.
3. **Gone over at night.** When the day is over, at four in the morning, the assistant goes over all of it together. Notes about the same thing become one entry, which can be taken apart again. A name that was open is settled when the rest of the day says who was meant. Then it takes who was there and where from the day's photos and the calendar, as far as you did not say.
4. **Your turn, if you want it.** An entry shows what the assistant filled in. Change it, leave it, or put the entry back to just your words. What you changed, the assistant leaves alone.

What you delete or write anew meanwhile is not read any further. The assistant looks before each request to a model whether the note is still there and still says the same.

What the assistant is not sure about after going over the whole day goes into the **review queue**. With two Sams in the log, the entry has the one who fits best, and the queue asks whether that is right. Nothing waits for an answer.

### Going through a day yourself

Every day has a page, today and any earlier one.

- **One box.** What you write there is a note like one from the phone, and an entry at once. Written on the page of an earlier day, it belongs to that day.
- **Questions** stand under the entry they are about, one after the other. Those from all days are also on a page of their own.
- **Photos and calendar** are next to the entries. Photos are grouped by time and place. Each group and each event is one tap from an entry, and never one by itself. What belongs to something you wrote about goes on that entry once the day is over.
- **By hand** always works too, with no model and no connectors: the same cards, filled in by you.

Follow-up questions:

- At most three about one note, and each can be skipped for good.
- Priority order: what is needed to save correctly (which Sam, which of two restaurants, in person or by phone), then who, what and where gaps, then reaction and ranking for anything new, then one open prompt.
- Each question has an answer type, so it renders as a small form where possible: people picker, place picker, choice, comparison, reaction, or free text.

Someone or something new gets a page without asking, unless the name comes close to one you have.

### Missed days

There are none. A day is over when it is over, with nothing to press, and one with notes is put together whether you look or not. Nothing counts how far behind you are, and the evening reminder is yours to turn off. You can go back to any day and add to it.

### Places and people

- A place gets its name from your narration or from what you type, and its coordinates from your photos and notes.
- Once saved, a place is suggested automatically when a later stop is near it.
- Places flagged routine (home, work) never generate questions and are never sent to an outside lookup.
- Outside place suggestions are optional; see section 8.
- Immich's recognized people are mapped once to people in the log. After that, a photo with Grandma in it puts her on the entry the photo belongs to.

### Lists

One kind of list covers every use. A list is a name plus things, and two switches decide how it behaves:

| Switch | On | Off |
|---|---|---|
| Ranked | Items have an order: "Favorite restaurants" | Order is just the order added |
| Ticks off | Items are things still to do, and get ticked when done: "To watch", "To read", "Restaurants to try" | Items simply belong: "Favorite books", "Gift ideas for Mom's kitchen" |

- **Any kind of thing:** movies, shows, books, albums, games, restaurants and other places, dishes, people. A list may suggest one kind so that adding looks up the right source (Open Library for a book, TVmaze for a show, your own places for a restaurant), but it never refuses another kind.
- **Plain words:** milk, a passport or a wool blanket go on a list as they are. They are on that list and nowhere else, with no page of their own.
- **No entry needed:** a movie you have not watched or a restaurant you have not visited becomes a thing the moment it goes on a list. Nothing is logged for it until it happens.
- **Adding:** from a thing's page, from any search result, from a lookup by title or name, by sharing a link into the app, or by saying so in a note ("add Dune to my watch list"), which puts it there.
- **Making one by saying so:** "start a list of ramen places to try: Kasama, Wasabi" makes it, with both on it, from any note or from the box on the Lists page. "Make a list of all my gifts" makes one that fills itself. One tap takes it back. "We should make a list of hikes" is only a thought, so that is asked about.
- **Who suggested it:** an item can name the person who recommended it and carry a note.
- **Ticking off:** when an entry matches an item on a ticks-off list (watched the film, read the book, ate at the restaurant), the day offers to tick it, and then asks for a reaction, which can place it on a ranked favorites list. Nothing is ticked silently, and a ticked item keeps its date and a link to the entry.
- **Searching a list:** type to filter by name, and narrow by kind, medium, tag, creator, year, city or category of place, who suggested it, and done or not done. "Restaurants to try in Chicago" and "comedies on my watch list" are both one filter away.
- **Searching everything:** list items are part of the main search too. Searching a title shows which lists it is on, and plain-language questions cover lists ("what's on my reading list that Sam recommended?").

### Tags

A tag is a word on an entry or a thing. It can also have details, which you choose once for the tag and fill in each time it is used. Three tags come with some:

| Tag | Its details to begin with |
|---|---|
| gift | what it is, from, to, occasion |
| concert | who played, seats |
| car | what was done, cost |

- **One system for all of them:** nothing in the app is made for gifts, or for any other tag. A new tag with new details needs no change to the app.
- **What a detail holds:** someone or something from the log, or plain words. The day and the year come from the entry.
- **Several at once:** a note that tells of three presents has a line for each, with who gave it to whom. So has a note about two things done to the car. It is one entry all the same, and three lines on the list.
- **What it is for, in your own words:** "dreams I had at night". The assistant goes by that when it tags a note, and by nothing else then, also for one of the tags it knows itself.
- **Older entries too:** when you say what a tag is for, the assistant looks through what was logged before and shows what fits together, for one yes. What you leave out does not come up again.
- **A page for each tag:** everything that has it, a line each, with what it says for the details. They are named, ordered, added and taken out there. A tag gets another name there, or is deleted.
- **A page with all of them,** each with what it is for. New ones are made there.
- **A list that fills itself:** a list can show everything with a tag, with its details beside it. It can be narrowed by each detail and by year: gifts, to Mom, Christmas, 2025. What you log later is on it by itself. "Add a blanket for Mom to my gifts list" logs it for today.
- **Worked out from your notes:** you write the way you talk, and the assistant finds the tags. "Gave Mom a wool blanket for Christmas" is a gift, from you, to Mom, for Christmas. A # is never needed, and what the note does not say stays empty.
- **What has not happened yet** goes on an ordinary list that ticks off, such as "Gift ideas".

### Ranking

1. Give a reaction: loved, liked, fine or disliked.
2. Answer up to four "which was better" questions against things with the same reaction.
3. The item lands at a position in the ranked list for its category.

Four yes-or-no comparisons can tell apart at most 16 positions. With more than 15 other items in the same reaction group, the position is approximate and marked provisional. It is refined by an occasional tie-breaker question in later sessions, and you can always move an item by hand.

A restaurant has one rank however many times you visit. Each visit has its own reaction, and after a repeat visit the session asks one question: keep its place, move it up, or move it down.

The latest answer about each two is stored, so order can be recomputed. Ranked lists exist per category (restaurants, movies, shows, books) and can be custom with a tag filter, such as "best ramen". Imported favorites lists keep the order they arrive in. Ranking is something a list can have, not a separate feature: any list from the section above can be switched to ranked.

### Search

- **Exact:** filter by thing, tag, role and date. Each thing has a page with its full history and a "last time" line.
- **Text:** full-text search across entries, journal text and quick notes.
- **Questions:** the model interprets the question and the database answers it from confirmed records, with links to the entries.
- **Lists:** all three cover lists and their items, including things that are on a list but have never been logged.

### Trips

1. The app looks for days away from home that follow each other, in all that the log says about where you were.
2. Once you are home again, the start page offers the trip with a name, such as "Denver 2026", its photos and its days. Older ones are on a page of their own.
3. One tap puts that tag on everything of those days. Give it another name first, or leave something out.

A trip is nothing but a tag, so it has a page, can fill a list, and can be shared. Whatever is not found, you make by picking the entries yourself.

### Sharing

1. Open "Share" on a tag, on a day, or on what happened on this day years ago. A trip or an album is a tag, such as "Japan 2018".
2. Choose which entries and photos go on the page and what it says, and see it the way others will. Your other photos of those days are there to pick from.
3. Share it. The server writes a page and smaller copies of the photos into a folder with a name nobody can guess, and you send the link.
4. Caddy passes that address on to a small file server that sees nothing but the folder the pages are in.

Rules:

- Nothing of yours goes on a page by itself but dates, where it was, and photos. Your words and who was there are added by you, and before you share it says whom the page names. A place called after somebody ("Mom's house") is only its town until you name people, and home and work are never said.
- What you were shown is what goes up. When your log says something else by the time you press "Share", because an entry was changed on the phone or a name was put right, you see the page as it is now and whom it names, and share that.
- A page never changes after it is shared. Sharing it again puts the new one in the place of the old one, at the same address.
- The files decide, since a database flag cannot stop a file server. A page is up while its folder is there, and both taking it down and its time running out delete that. At every start, and every minute after that, whatever is over or unknown is deleted. So neither a restart nor a restored backup brings one back.
- One that was taken down gets a new address when it is shared again. Whoever had the old link does not have the new one.
- The copies of photos say nothing about where or when they were taken, or with what.
- The preview of a link says only that something was shared. A title and a photo in it are a choice for each page.
- Viewers need no login.
- Taking a page down stops new requests. It cannot recall a preview that a messaging service has already cached, nor a photo that someone saved.

## 7. Backfill format

One JSON object per line, in the same shapes the app uses. The identifiers in this example are placeholders.

```jsonl
{"type":"header","format":1,"source":"my-notes"}
{"type":"thing","id":"p:grandma","kind":"person","name":"Grandma Jo","aliases":["Grandma"],"data":{"relationship":"grandmother","birthday":"03-14"}}
{"type":"thing","id":"pl:joes","kind":"place","name":"Joe's Diner","data":{"category":"restaurant","city":"Springfield","country":"US"}}
{"type":"thing","id":"d:short-rib","kind":"dish","name":"Short rib","data":{"place":"pl:joes"}}
{"type":"thing","id":"w:medium-raw","kind":"work","name":"Medium Raw","data":{"medium":"book","creators":["Anthony Bourdain"]},"ids":{"isbn13":"9780000000000"}}
{"type":"entry","id":"e:joes-2019-05","date":"2019-05","title":"Dinner at Joe's","links":[{"thing":"pl:joes","role":"at"},{"thing":"p:grandma","role":"with","detail":{"medium":"in_person"}},{"thing":"d:short-rib","role":"ate","detail":{"reaction":"loved"}}],"tags":["birthday"]}
{"type":"entry","id":"e:medium-raw-2026","date":"2026-12","links":[{"thing":"w:medium-raw","role":"read","detail":{"progress":"started","format":"print"}}]}
{"type":"tag","id":"t:gift","name":"gift","about":"Presents I gave and got","details":[{"name":"What it is","kind":"words"},{"name":"From","kind":"person"},{"name":"To","kind":"person"}]}
{"type":"entry","id":"e:blanket-2025","date":"2025-12-25","tags":["gift"],"tagDetails":[{"tag":"gift","detail":"What it is","words":"wool blanket"},{"tag":"gift","detail":"From","words":"me"},{"tag":"gift","detail":"To","thing":"p:grandma"}]}
{"type":"list","id":"l:favorite-books","name":"Favorite books","ranked":true,"items":["w:medium-raw"]}
{"type":"list","id":"l:gifts","name":"Gifts","tag":"gift"}
{"type":"list","id":"l:to-try","name":"Restaurants to try","ticksOff":true,"suggests":{"kind":"place","category":"restaurant"},"items":[{"thing":"pl:joes","note":"Get the short rib","suggestedBy":"p:grandma","done":"2019-05"}]}
```

Rules:

- The first line names the source. Every record has an `id` that stays the same each time that source is exported or rewritten.
- Owner, source, record type and `id` together identify a record across imports. Later lines also use `id` to point at earlier ones.
- The importer only inserts. A record imported before is skipped if unchanged and reported as a conflict if the file now differs; it is never overwritten.
- A thing matches an existing thing only by an outside id or by the same source and `id`. A name or alias match is listed as a candidate for you to decide, and the decision is remembered for the next time.
- A `with` link must state its medium.
- An entry says when it was, as `date`: a day, a month, a year, or `"unknown"`. Leaving it out is a mistake.
- A thing may have `tags`, like an entry. A tag goes by its name, whatever its capitals, and needs no record of its own.
- What an entry says for the details of its tags is in `tagDetails`, each a `thing` or `words`. Whoever writes is `"me"`. "Gift", "car" and "concert" have their usual details. For any others a `tag` record says what a tag has details for and of what kind: `words`, `person`, `place`, `dish` or `work`. It can also say what the tag is for (`about`) and that the assistant leaves it to you (`byHand`).
- An entry that tells of several things with one tag says with `set` which of them a detail is about: 0 is the first and needs not be written, 1 the second, and so on.
- A tag you have already stays as it is. It only gets a detail that something in the file needs.
- A list with a `tag` fills itself with whatever has that tag, and has no items.
- A list item is either a thing's `id` or an object with `thing` and optional `note`, `suggestedBy`, `done`, `reaction` and `added` (the day it was put there). Plain words have `line` in place of `thing`: `{"line":"Passport"}`. A list may hold things of any kind. Its items may come in over several imports, and a list you have by the same name gets them after its own.
- Unknown fields are rejected with the line number. A file with any mistake in it changes nothing.
- A dry run reports what would change without changing it.
- Every import is a batch. Undo removes what the batch inserted; a record edited or used since the import is reported, not removed.
- Something from an import that you delete does not come back with the next one.
- Export writes this same format. It is a portable copy with no lock-in, not the backup; see section 13.

What only an export says, under the source `clio` (what the app was called when the format was made). Another source can leave all of it out:

- The ids are the log's own. Importing one keeps them where they are free, so a record whose id is in the log is that very thing, and one you deleted since comes back.
- An entry also has `written` (the moment it was written down), `photos` and `events` (what it was built from in Immich and the calendar), and `fromNotes` and `fromFiles` (the quick notes it was built from).
- A thing on a list also has `doneBy` and `notBy` (the entries that did it, and the ones you said did not), `guess` (on a ranked list, its place is not settled) and `fromNote`. A list also has `fromNote` (the note that asked for it), `leaveOut` (things you did not want on it) and `better` (which of two was better, in the order you said so).
- Every tag has a record, and its details have ids. So a tag or a detail that has another name since is still the same one.
- `{"type":"day","id":"2026-12-20","status":"reviewed","told":"..."}` is what you told about a day and whether you are done with it.
- `{"type":"note",...}` is a quick note with its files. Notes are there to be read and are not imported.

Importers, each of which converts a source into this format:

| Source | Notes | |
|---|---|---|
| Goodreads | Its library export file | Built |
| Lists pasted from your notes | One thing on each line, read by rules; you put it right before import | Built |
| Dated notes, pasted | Rules find the dates, a model reads what is said about each, and you put it right before import | Built |
| Immich history | Who you were with and which towns you were in, from faces and GPS, for the years before your log begins | Built |
| Google Timeline | The export made on the phone, or an older download from Google: trips, and the places you kept going back to | Built |

## 8. Connectors

| Connector | Provides | Phase |
|---|---|---|
| Immich | Photos per day with time and GPS, recognized people, thumbnails | 2 |
| Calendar feed | Events with time, title and location | 2 |
| Open Library, TVmaze | Details and covers for books and shows | 3 |
| Wikipedia with Wikidata | Director and year for films, and a link to the article. No posters | 3 |
| Place suggestions, optional | Nearby candidates for a stop | 3 or later |
| Jellyfin | What was watched and when | 7 |
| Audiobookshelf | Listening progress and finished books | 7 |
| Phone gallery | Photos for people without Immich | 7 |
| Navidrome, Calibre-web | Music and ebook history | Later |
| Gmail | Receipts and reservations | Deferred |

Notes:

- **Immich:** use a read-only scoped key. The server runs v3.4.2 and the search interface changed during 2026, so build against that server's own interface description, not older examples.
- **Calendar feed:** the address is a credential. Encrypt it, keep it out of logs, and make it replaceable. Confirm the account exposes it, since administrators can turn it off. iCloud and Outlook feeds work by publishing a calendar, so they get their own setup notes later and are never required.
- **Place suggestions:** not needed for the core loop. Two options when wanted:
  - An open place dataset held on the server, such as Foursquare's open places or Overture. Its names can be stored and exported.
  - Google Places. Google allows storing its place id but restricts copying names and addresses, so store only the id, show results with attribution, and keep your own name for the place. The server caps lookups at about 150 a day. A working key is already in `.env` as `GOOGLE_PLACES_API_KEY`.
- **Jellyfin and Audiobookshelf** are in phase 7 only because the nightly loop does not depend on them. Both are small and can move earlier.

## 9. Models

| Job | Runs on | Notes |
|---|---|---|
| Speech to text | Local GPU | Whisper large-v3, served by the `whisper` service in the stack (speaches). Loaded on demand, released after five idle minutes |
| Search embeddings | Local GPU | A small embedding model |
| Extraction and follow-up questions | Local GPU for now: Gemma 4 E4B in llama.cpp, wholly on the card, released after five idle minutes | The provider setting. What it scores is at the end of the README |
| Answering questions about the log | The provider setting | Phase 3 |
| Reading the dated parts of pasted notes | The provider setting | One small form for each part and then its tags, about two seconds on the local model |

- **Provider interface:** one internal interface with two adapters. An OpenAI-compatible adapter covers a local model server, Groq and OpenRouter. Claude goes through Anthropic's own SDK.
- **Paid benchmark:** Claude through the Anthropic API, `claude-opus-5-6` by default. A smaller model is a cost choice to make after seeing the comparison. Not done yet: there was no key, so Claude has only been tried against a stand-in.
- **A stronger model:** on 2026-12-24 the owner asked whether one would help, since the small one seems to be about as good as it gets, and decided to use an API key. A slightly larger local one was no help (see phase 2). What a strong one should be better at is what is still weak: long notes, "her" and "them", and what is meant and not said. Setting the key has Claude read everything from then on. There are four small requests to a short note and twelve to a long one, made for the small model. A strong one may do as well with fewer.
- **Going over the week**, the owner's idea from the same day, not built: the local model reads each note right away, and once a week the strong one reads them all again. There for it already: a note can be read again at any time (`read_state`, and `readBetter` in `fill.ts` for many at once), an entry somebody changed is left alone, and what you answered stays. Missing: a setting for a second model, a way to choose the notes, a list of what changed with a way back, and saying which model read a note last.
- **Output:** every model reply is structured and validated against the shared record definitions; an invalid reply is retried once.
- **GPU memory:** the 12 GB card is shared with Immich's machine learning. Measured on 2026-12-22: speech takes 3.8 GB while loaded, the language model 5.3 GB, and both together with what is always there 9.5 GB. Each loads on demand and lets go when idle.
- **On the card or not at all:** the processor is too slow to run a language model, so a model that does not fit is never spread over both. When the card is full the assistant says to try again in a moment.
- **Free cloud tiers:** some train on what you send. Gemini's free tier does, and Google says not to send personal information to it. Show that next to each provider in settings.
- **Gemini Helium**, which the owner asked about on 2026-12-24, six days after it came out: that rule is still in the terms, and people at Google may read what the free tier is sent. Its limit is not published for Helium. For the Flash models before it others measured 20 requests a day, and a short note takes one to four, a long one eleven to thirteen. Paid, it is $1.50 for a million tokens in and $7.50 out, nothing is used to make Google's products better, and it goes through the adapter that is there (`gemini-helium` at Google's OpenAI-style address). Not tried yet.
- **When a model cannot be asked**, because the key is wrong, its credit is used up, its name does not exist or it does not answer, notes wait and none counts as failed. The app says which of these it is and what to do, and goes on by itself.
- **Real days in the comparison:** the outside review advised fictional days and local-only processing by default. The owner chose to keep real days and is fine sending journal text to cloud providers.

## 10. Build phases

Each phase is usable on its own. Phases 4 to 7 are independent and can be reordered.

### Phase 0: foundations

- Repository, shared record definitions, Postgres, server, Compose stack on the media server.
- Login by emailed link or code, with your account created in advance and sign-up turned off.
- API on localhost, published to the tailnet with Tailscale Serve.
- App shell that installs on the phone and opens in a desktop browser.
- A small fixture file of people, places, dishes and entries, loaded by a script. The general importer waits for phase 5.
- Widget trial: three buttons that open the app from a cold start on the actual phone.
- Nightly backup of the database, uploads and key material.

Done when:

- You log in on the phone and the desktop and see the fixture's records.
- A second email address cannot create an account.
- The API does not answer from outside the tailnet. (True when this phase was finished. The desktop page was made public afterwards, see Reachability.)
- A widget button opens the app from cold.
- A backup restores onto a clean instance.

### Phase 1: quick capture

- Capture screen for text, photo and voice, built to the durability rules in section 6.
- Home-screen widget with Note, Photo and Voice buttons.
- Voice transcription on the server.
- Inbox of quick notes on the phone.
- Then the share sheet, then a quick-add notification.

Done when a note takes two taps from the home screen and this test passes:

1. Offline, with location denied, take a photo and a voice note.
2. Close the app and clear only its cache.
3. Reconnect, and interrupt the first sync after the server saves but before the phone hears back.
4. Reopen and let it retry.

Every note and attachment must arrive exactly once and be usable with Immich disconnected.

### Phase 2: from notes to entries

Built in four steps, in this order. The first three made an evening session where nothing joined the log without a yes. Step 4 turned that around after the first day of real use.

**Step 1: confirm by hand.**

- A day view on the desktop listing that day's quick notes.
- Entries and links created and edited by hand, on the same cards the model will later fill in.
- Minimal person and place pages on the phone.
- Entries record the notes and media they came from, and late material reopens the day.

Check, with Immich, the calendar and the model all disconnected:

1. Capture "Dinner at Joe's with Grandma, had the short rib" from the widget while offline.
2. Reconnect and confirm it that evening on the desktop.
3. Find it the next morning under both Grandma and Joe's on the phone.
4. Repeat with a photo that arrives after the day was reviewed.

Built 2026-12-21. What was settled while building it:

- A new person, place, dish or work is made in the same save as the entry that first names it, so nothing new exists until you save. A new dish belongs to the place the entry is at.
- A new name that is already in the log holds the save and asks: the same one, or a different one.
- How you were with someone is asked for the first person on an entry and carried over to the next ones, where it can be changed.
- Late material is a note, a file, or the words of a recording that reach the server after the day was marked reviewed or skipped. A dismissed note reopens nothing.
- Entries made by hand are dated to a full day. Entries from the backfill that carry only a month or a year are shown but not edited here.
- Finishing a day covers what was on the page. A note that reached the server while an older page was open brings the day straight back, marked new.
- An entry being written survives leaving the day (the back button, a link) until the app or page is closed. Closing a browser tab with one half written asks first.
- A save or delete whose answer was lost can simply be pressed again. Nothing is made twice.
- Found while checking: on the phone, a send that started just as the connection changed could stay unanswered forever and hold up every note behind it until the app was restarted. Every request now gives up after a time limit, and the phone tries again by itself: after 15 seconds, then a minute, then every five minutes.
- Not built: editing a person or place itself (name, other names, birthday). It waits for phase 3.

**Step 2: assisted session.**

- Narration by typing or talking, extraction, follow-up questions, confirmation.
- Matching that asks when a name is ambiguous.
- Missed-day queue with compact catch-up.
- Nightly notification with the count of open days.

Then use it for a week before adding anything, and time a normal night.

Built 2026-12-21 and checked with a stand-in for the model. Since 2026-12-22 a small local model reads the days, tried on made-up days only so far. What was settled while building it:

- What you tell about a day is saved as you type and kept exactly as written, with or without an assistant. Words typed just before leaving are sent on the way out: leaving the day, putting the app away, closing the browser tab.
- The assistant is off until the server is given a model: an Anthropic key, or the address and model name of a service with an OpenAI-style API. Until then the day page keeps what you tell and says entries are written by hand.
- One request per run. The model gets what you told, the day's quick notes (typed ones and the words of recordings), what is already saved or turned down, the questions already asked with their answers, and the names of your people and places. It answers with entries and questions in one reply, checked against the shared record definitions. A reply that does not fit is asked for once more; a refusal or an outage is reported in plain words and not repeated.
- A run takes longer than a request may, so it works in the background and the day shows "Reading your day…" until it is done. A run that has not finished in three minutes counts as failed and can be tried again.
- A suggestion is not an entry and has no copy of one. Only its id and whether it is open, accepted or turned down are stored. Accepting it saves an entry under that id through the same save as an entry by hand, so step 1's rules hold unchanged: nothing new exists until saved, a name already in the log holds the save and asks, and a repeated save makes nothing twice.
- Names. A name that is exactly one thing's name or other name is that thing. Failing that, a name whose words all appear in exactly one thing's name is that thing: "Sam" for Sam Rivera, "Joe's" for Joe's Diner, but not "Sam" for Samantha. Several fits make a question that holds the suggestion until answered, with "someone new" among the answers. No fit is a new thing, made when you accept. The same new name in two suggestions is one thing. The answer is remembered for later runs on that day.
- Questions, in this order: which of several is meant, how you were with someone, what the model asks (three at most), how something new was, and one open prompt. Five a day, two when catching up, counted across runs, each skippable, and "That's enough" ends them for the day. Answers to the first, second and fourth kind go onto the suggestion at once. An answer in words waits for "Update suggestions", which has the model read the day again with everything settled so far.
- Question forms built: pick one of the candidates, choice, reaction, free text. Comparison waits for ranking in phase 4.
- An open day is any day from the log's first day to today that is not reviewed or skipped. The first day is the earliest quick note, or the first day the app was used to review or write an entry. Imported records do not start the log.
- Catching up starts at the most recent open day and walks back. Yesterday still gets the full session. An older day is a catch-up day: two questions at most, and a "Nothing notable, next day" button while it has no entries.
- The evening reminder is the phone's own, so it comes with no connection. A week of nights is scheduled ahead, each written with the count it will have that night, and worked out again whenever the app opens, a day is finished, or notes are sent in the background. The hour is 7 to 10 PM, 9 by default. It is off until switched on at the bottom of the start page, and tapping it opens that evening's day. Android may deliver it some minutes late, up to an hour: exact timing needs a special permission the app does not ask for.
- Talking. The microphone on the phone's keyboard types into the box on any day. For today there is also "Record a voice note" under the box: the recording is transcribed on the server like any voice note, and its words join the day's notes, which the assistant reads. A recording belongs to the day it was made on, so there is no recorder for an earlier day's narration.
- Not built: a recorder that writes straight into the narration.

The first local model, 2026-12-22. Six small models were tried on seven made-up days (`model:try`), chosen for size first, since the card is shared:

| Model | On the card | Right | A usual day |
|---|---|---|---|
| **Gemma 4 E4B** (in use) | 5.3 GB | 92% (97 of 105, three runs) | 4 s |
| Gemma 4 12B | 7.6 GB | 86% | 9 s |
| Granite 4.2 8B | 5.5 GB | 66% | 6 s |
| Qwen 3.5 9B | 5.2 GB | 57%, one day not answered | 14 s |
| Qwen 3.5 4B | 2.9 GB | 51%, one day not answered | 4 s |
| Granite 4.2 3B | 2.4 GB | 31%, or 63% when left to think for most of a minute | 1 s |

- The numbers for the others are from one run each, before the fixes below and before the instructions were tightened, so they compare only roughly. Before those, Gemma 4 E4B was at 77 to 86% as well. The next one to try is Gemma 4 12B: one setting, and it still fits next to speech.
- Two mistakes were common to small models and are now caught by the app whatever the model: choosing between two people of the same name instead of leaving it to be asked, and naming a person or place that nothing in the day points to.
- Letting the model think first took three times as long and got no more right.
- It stopped too soon: with two or three things in a day it often wrote the first entry and forgot the rest (on one day, every other time). It now writes a short outline of the day first. Whatever in the outline or in your own sentences no entry came out of is asked for once more, which takes two or three seconds on those days. The day it cut short most went from 57% to all right in seven runs.
- Tags: it put "dinner" on every dinner. Only a tag you already use, or a word you wrote with a # in front, was suggested after that. By now tags are worked out from the notes, see phase 4.
- Two more things are now up to the app and not the model: something saved or turned down is not suggested again, and when you went out to eat without saying where, you are asked.
- With four more made-up days, three of them with photos, it scored 93% (162 of 174, three runs), 5 s on a usual day.
- Later that day: more of the small slips are now put right by the app. A place that is only in the title, ramen that was "drunk", how you liked something when you said so right after naming it, filler such as "got home around nine", text that only repeats the title, the same question twice, and answers to pick from with made-up names.
- To see whether that helps on days nobody had looked at, six new ones were written before the model was tried on them. The first try got 97% right (102 of 105, three runs). After two more fixes that came out of them, all 19 days are right (315 of 315), which mostly says that these days can no longer tell a better model from this one. The next ones have to be real.
- It runs at a temperature of 0.2. At the model's own setting of 1.0 it made 16 mistakes in 525 checks, against 8. Some of that may be chance, but the mistakes at 1.0 were also worse: once it put someone at something they had missed.
- What to expect still: now and then it leaves out something small, or makes two entries of one coffee.

**Step 3: connectors, one at a time.**

- Immich, then the calendar feed.

Immich, built 2026-12-22 and checked against a throwaway Immich of the same version with made-up photos. What was settled while building it:

- The server is told where Immich is (`IMMICH_URL`). Each person connects their own account on the Connections page with a key made in Immich that has four permissions and no more: `asset.read`, `asset.view`, `person.read`, `user.read`. A key that could change anything is turned away. It is stored encrypted and never shown again.
- A day's photos are read from Immich each time the day is opened, and nothing is copied or kept. So there is no `signals` table yet: a face named later or a photo that was still on its way is simply there the next time. A day looks and works as before when Immich is away.
- A stop is photos within 250 metres of each other with no gap over three hours. A photo without a location joins the ones taken within 45 minutes of it.
- Left out: what is not on your Immich timeline (archived, hidden, trashed), and photos a partner shares with you, which say nothing about where you were. Neither do screenshots. They were left out too at first, and are a stop of their own since 2026-12-24 (step 4).
- The day a photo belongs to is the date on the clock where it was taken.
- A place learns where it is from the photos of the first entry at it that has any. After that, a stop within 150 metres suggests it. Several places that close make a question. Notes teach a place nothing: they are often written later, somewhere else.
- Who Immich's people are is asked once each, on the day they turn up: someone in the log, someone new, or leave them out. Someone new joins the log with the entry that names them. You yourself are not asked about when the name matches the Immich account's. Answers can be taken back on the Connections page.
- An entry keeps which photos it was built from, with when and where they were taken, and shows the pictures from Immich.
- Phones back up at odd hours, so a photo may reach Immich days later. It finds its entry all the same: the assistant looks again now and then for two weeks (step 4).
- The model is told nothing about photos. Which entry they belong to, and who and where come from them, is worked out by fixed rules in the run each night (step 4). So "went out for dinner, had the ramen" becomes the dinner at Joe's with Priya, and "coffee with Sam" becomes the right Sam.
- Photos of something you did not tell about are never made into an entry. The day page offers them as stops, one tap from one.
- A photo on a note is known again in Immich and counts once (step 4).

The calendar feed, built 2026-12-22 and checked with a made-up calendar. What was settled while building it:

- Each person adds their own on the Connections page, up to ten, by pasting the "Secret address in iCal format" from Google Calendar's settings. It is read once to see that it is a calendar, stored encrypted and never shown again. To replace it, reset it in Google and paste the new one.
- The address could be anything, and the server sits on a home network. So it is followed only over https and only to addresses on the public internet, redirects included.
- A feed is the whole calendar, whatever day is asked for. A copy is kept in memory for ten minutes, never on disk. When the calendar does not answer, the last copy will do for up to a day.
- An event says what was planned, not what happened. It is shown on the day between the notes and photos, all-day ones on top, and goes no further until you make an entry of it. The entry keeps the event's title and time.
- Left out: what was called off, what you declined, and a location that is only a link to a call.
- Hours are by the clock where you were: the timezone of the day's last quick note, or else of where you connected the calendar.
- People and places from your log are recognized in an event's title, its location, and the names of whoever else was invited, up to twelve. A wrong name is worse than a missing one, so a first name counts only after "with", and a name that fits two people counts for neither. A place that is new gets its name from a location like "The Blue Door, 5 Elm St, Austin"; an address, a town or a meeting room gives none.
- The model is not told about the calendar: a plan is not something that happened, and a small model makes entries of whatever it is shown. Fixed rules find the event an entry is about, by what the two have in common, and then add only who was there and where it was, when you did not say (step 4).
- What you said goes first. Another person, another place, another meal or a phone call rules an event out. So does a second event or entry that fits as well, and so do words that say it was cancelled. An event that lasts all day fills in nothing.
- An event you did not tell about is never made into an entry. The day page offers it, one tap from one.
- iCloud and Outlook publish the same kind of feed, so their addresses should work, but this has not been tried.

- The same days run through local, free cloud and paid models to pick a default.

**Step 4: a note is an entry, a run each night, and a review queue.** Asked for on 2026-12-22, after the first day of real use, and built the same day, with photos and the calendar in the run each night the day after; what was settled is below. In the owner's words: "some days I won't be able to go in and review notes or anything", and "a note should just be an entry".

- What you send from the phone is in the log right away, and the assistant fills it in by itself, as described in section 6 under "From a note to an entry". There is no inbox to work through, and no "Suggest entries" to press.
- Behind an entry, the note stays as you wrote it, with its recording and photos. The two are kept apart there because one note can hold two things and two notes can be about the same dinner. It is also what makes it possible to undo a reading, or to read everything again with a better model. You only ever see entries.
- No day has to be closed. "Done with this day" and "nothing notable" go, and with them the count of days you have not looked at. The owner: "if the day is over, the day is over".
- You can open any earlier day and add a note to it. It becomes an entry on that day, not on the day you wrote it, and the assistant fills it in like any other.
- The nightly run is on the server, after the nightly backup, for every day that is over and has something new. A day that gets a late note is gone over again.
- The assistant changes only what it filled in itself. What you wrote or changed stays.
- What the assistant filled in is marked until you change it or say it is right. An answer that rests on it says so.
- One tap puts an entry back to your own words, and one takes apart what a night put together.
- Someone or something new gets a page without asking. A name that could be one you have already goes into the review queue. Since 2026-12-24 a person who may be meant is on the entry meanwhile, as the assistant's best guess; a place counts for none until you answer.
- What you ask for outright is done: "add Dune to my watch list" puts it on the list. Where something goes on a ranked list stays a question.
- On a day without notes, nothing is made up. Its photos and calendar stay on the day page, one tap from an entry, as now.
- Notes that are still waiting when this is switched on go the same way.

What the first real notes showed on 2026-12-22:

- They were whole paragraphs, one about each thing, and each became an entry of its own with a fitting title.
- One was shortened, and two of its sentences were gone from the suggestion. An entry's text has to be the note's own words, as with old notes, and never written by the model. That also makes long notes faster to read.
- An author, an actor and someone from a book were suggested as people in the log. A new name that only comes up along with a book or a film is not someone the owner knows, and a show that is only compared with was not watched.
- "4 stars" was not understood as how a book was, so the app asked about something that had been said.
- It asked how home was, and who else was in a crowd. Where someone lives is asked once and then known, and a question has to be about something worth keeping.
- A plan and a memory counted as that day: whoever came up in them was down as "with you, in person". Then "when did I last see them" gets a wrong answer, the worst mistake there is here.

All of it was put right the same day. Right answers for 30 made-up notes of that sort, some of them whole paragraphs, were written down first:

- On the 16 the changes were made with, all are right now (29 of 29 facts). The 14 kept apart were tried once at that point, and 7 were right, with 23 of 29 facts. After looking at those mistakes too, 13 are, with 28 facts. The parts of old notes went from 143 to 145 of 150. A note takes a second and a half.
- What helped was how it is asked, not a bigger model: a long note is read in parts, with the small form that was made for old notes. Gemma 4 12B was tried on the same notes. It found a few more facts (26 of 29 on the ones kept apart), made about as many mistakes, took almost twice as long, and needs 8 GB of the card where the small one needs 5.5. The two do not fit side by side. It was to get another look once joining notes and finding tags could be measured. The small one does both well enough, so it stays.
- A note that speaks of another day too, a plan or a memory, is gone over once more. Each thing found in it is held against the note, and the model has to copy the words it goes by before it says when that was. Rules settle what those words make plain. Of 16 made-up notes about this, 6 were right before and all are now. Of 10 kept apart, tried once, 8 were. A second round was about people who are only the reason for something ("the cookbook Nora wouldn't stop talking about"): 14 more notes, of which 23 of 28 readings were right before the new rule, and 8 kept apart, all right at the first try. The other notes keep their scores (309 of 313 facts in the parts of old notes). When a meal says "we" and the only person named seems to be from another day, the assistant asks who was there and offers that person first.

Built 2026-12-22. What was settled while building it:

- What you type, photograph or say is an entry when it reaches the server. Who, where and what follow within a minute, usually in seconds. While the model is busy or away the entry says so, and is filled in when it is back.
- Each thing that happened in a note becomes an entry of its own. Its text is always your own words, shared out so that nothing is lost.
- An entry says "Filled in for you." until you change it or say it is right. "Just my words" takes out what was added, and "Fill it in for me" has it tried again.
- The day page has one box and nothing to finish. The inbox, the suggestions, "Done with this day" and the count of days not looked at are gone.
- "Another day" opens any day you type, such as "Dec 12". A note for an earlier day is dated to that day and has no time and no location, since those would be from when you wrote it.
- What is typed in the box and not added yet stays on the device, also when the page is closed.
- The questions stand on their day and, from all days, on a page of their own. Asked so far: which of several is meant, whether a new name is one you have ("Danna"), how you were with someone, who was there and where it was when a meal leaves that open, which list, and how something new was. The first ones come from rules about names. Which gaps are worth a question is a rule too: never who else was in a crowd, or how home was.
- What a note asks for outright is done. A note that only says "add Dune to my watch list" puts it there and is no entry. It stands on its day as a line, with a way back.
- Two notes about one thing are made one entry by hand: open one of them, and the others of that day offer to become part of it.
- Deleting an entry takes its note off the day. Until you put it back, it waits at the bottom of the page.
- Notes that were waiting became entries at the first start of the new version, and what had been told about a day became a note.
- An app from before keeps working. Where it asks for suggestions it is told to update.
- Not built: answers that say they rest on something that was filled in for you.

The run each night, built 2026-12-22:

- A day is over at four in the morning, where you are. The server looks every ten minutes for days that are over and whose notes changed since it last went over them. So a note added to last Tuesday has that day gone over again about ten minutes after you stop writing.
- The model is asked one thing: which earlier note is each one about the same thing as. Rules have the last word. Two meals are two things, and so are two places, two films, a call about a dinner and the dinner, and seeing the same person again hours later. What only the model puts together, with no name, meal or word in common, becomes a question.
- Joined, the first note that says who, where or what gives the title. The others' words follow in the order they were written, each in its own paragraph, and nothing is left out. Everyone and everything named in any of them is on the entry, and a dish belongs to the place that only another note named. The entry says "Put together from 3 notes".
- "Take apart" makes each note its own entry again, and it is not joined to anything after that. "Just my words" does the same and takes out what the assistant added.
- An entry you wrote, changed or said is right is not joined by itself. The assistant asks: "Is this about the same thing as "At Joe's with Dana"?" A no is remembered.
- A photo without words goes to what was written at that spot within two hours, or within half an hour when there is no location.
- "Which Sam?" is answered by the rest of the day when only one of them is in it. That holds for that day, and does not count as an answer of yours for any other.
- The questions of a day that is not over stand on that day only. The page with all questions, the start page and the evening reminder have those of days that are over.
- When the reading gets better, notes of the last two weeks are read again by themselves, as long as nobody has changed what came of them.

How well it joins, on made-up days with the right answers written down before any model saw them:

| | Days all right | Pairs found | Joined wrongly |
|---|---|---|---|
| 30 days kept apart, each tried once, in three rounds | 24 | 31 of 35 | 4 |
| All 52 with the rules as they are now | 51 | 58 of 59 | 0 |

After each round its mistakes led to better rules, so the first line is what to expect of new days, or a little less than that. All wrong joins were about the same person at two times of the day. The small model is good enough for this, and a day takes about a second and a half on top of reading each note.

Who and where from photos and the calendar, built 2026-12-23. What was settled while building it:

- After going over a day, the assistant holds its photos and its events against its entries. An entry gets the photos that are of it, whoever is in them, and the place of yours where they were taken. From the calendar it gets who was to be there and where. Nothing you wrote changes, and an entry of yours is left alone.
- Fixed rules decide, and no model. They go by the time in your words ("lunch", "this morning") and when you wrote them, by who and where you named, and by what kind of thing it is. Short forms and slips are understood ("luch w omar"). "Great dinner, we should go again" is about the dinner, "I was going to go to yoga" is about nothing you did, and what somebody told you on the phone is not about your own day. People take photos of a dinner, a game or a day at the zoo, not of a book or an oil change. A note that tells of several things in a row is taken apart for this, so the photos of the zoo are not those of the dinner.
- A photo shows what was, and a plan only what was meant to be. So an event counts when something else says that it took place: you write about that very thing ("the concert was loud", or "no cavities" after the dentist), name the same person or place, or were there when you wrote it. Whoever stayed away is left out. "Lunch Dana" is a lunch with Dana.
- Where it could be and need not be, the assistant asks: "Was this "Lunch with Sam" from your calendar?", or "Are your photos from 7:05 to 8:10 PM from this? They show Grandma and Dana at Joe's Diner.", with the photos next to the question. It asks about a photo from 2:50 PM when you had lunch, too, and about a dinner in the calendar when all you say is that the evening was lovely. At most three such questions wait for one day, none about a day more than two weeks ago, and what got a no is not asked again.
- Somebody Immich knows and the log does not becomes a person in it, once they are in the photos of an entry. When the name could be somebody in the log, such as "Sam O" and Sam Okafor, the assistant asks once for all photos.
- The entry says what it has from where: "From your photos: Dana and Joe's Diner." "Just my words" takes all of it off, for good.
- It is worked out anew each time, since a photo may arrive days later and somebody in it may get a name only then. So the assistant looks at the last two weeks again and again, first every hour and then less often, and at all days after a new connection. When Immich or the calendar does not answer, an entry keeps what it has, and the day is looked at again: after an hour, then less often, but at least once a day until both answer, however long ago that day was.
- What you write after midnight is about the evening before, and so are its photos.
- A photo you put on a note is mostly in Immich too. The assistant knows it again there by the exact length of the file, on the days around it: Android takes out where a photo was taken before it hands it to an app, so nothing that looks at the contents would match. It counts once, and it says when and where it was taken and with whom. Now and then two photos are exactly as long as each other. Then it goes by when they were taken and when you wrote, and where that does not tell, the note's photo is just a photo. The other photos from then and there are of that note as well. This goes for an entry of yours with a photo on its note, too, as far as the photo itself goes.
- A photo of an old photo, a card or a screen does not mean that whoever is in it was there. A photo of a broken sink says when that was, and nothing about who was home.
- Not built: knowing a photo again that the phone converted before it was added, as an iPhone does, and the names of places that the log does not know yet.

How good the rules are, on made-up days with the right answers written down first:

| | As they should be | Something added that should not be | Less than there was, or a question |
|---|---|---|---|
| 114 entries kept apart, tried once, in two rounds | 87 | 6 | 21 |
| 112 notes by somebody who had not seen the rules, tried once | 70 | 4 | 38 |
| 68 notes by somebody else again, tried once, with what the 112 showed worked in | 51 | 3 | 14 |
| 47 notes by a third, with photos on them, tried once | 37 | 2 | 8 |
| Those 227 with the rules as they are now | 210 | 2 | 15 |
| All 542 days written with the rules at hand | 542 | 0 | 0 |

The third and the fourth line are what to expect of real days, or somewhat better, since what they showed is worked in too. The three of the third were photos taken for a meal at the edge of its time, like one from 10:50 AM for "breakfast out", and the assistant asks about those now. One of the two after that was a picture of the TV, with somebody on it who looked like a friend. What was less in the first round was often how people write: "we should go again" after a dinner made the assistant think of another day.

Of the 17 that are still read differently than their authors had in mind, twelve only leave out something: that it was at home or at work, an event that lasts all day, or which of two places next door to each other it was. The 120 days by others are among the tests, with those 17 marked.

Long notes, built 2026-12-24. The notes people really write get long: a whole day in one go, with a phone call in the middle of the groceries and a memory in the middle of dinner. Read in one go, the small model kept to the first few things that have a name. It overlooked whoever was named in passing, and took for company who was only spoken of. What was settled while building it:

- A note of more than forty words is asked about in small steps: who is named, which places, which dishes and titles, what the main things were, how you had to do with each person, when each thing was, and how you liked it. That is ten small requests, about fifteen seconds in all. Shorter notes are read in one go as before, since there it made nothing better.
- One kind of thing at a time is what helps most. Asked for people alone, the model names all of them. Asked for people, places, dishes and titles together, it forgets every tenth.
- Asked when somebody was there, it takes whoever did something that day for company. So it is asked what each of them did, and whether you were together, talked on the phone, wrote, or only spoke of them.
- Fixed rules have the last word, from the note's own words. Where only your neighbor was, you were not. An actor is nobody you were with. What was dreamed, wished for or called off did not happen. What only turns up in a list counts when the note says outright that you had it, saw it or were there.
- Each main thing becomes an entry of its own, with the sentences that tell of it. No sentence is lost and none is there twice. When it is not clear where one thing ends, it stays one entry.
- How something was is filled in only where the words about it say so.
- Notes of the last two weeks that are that long are read again, as long as nobody changed what came of them.
- Broken on purpose in 156 places, one at a time. Every pattern in the rules was also switched off once, and once made to match everything. The tests notice each of these now, but for two on which nothing depends.
- Not built: knowing that "Kels" further down is Kelsey, and one dish by its name where the note has several ("Salads").

How good it is, on long notes that others made up, with what is right for them written down first. Nobody had looked at them, and each set was tried once:

| | Found before | Found now | Made up before | Made up now | All right before | All right now |
|---|---|---|---|---|---|---|
| 30 notes, with the first version | 79 of 112 | 86 | 12 | 21 | 6 | 9 |
| 40 more, with the second | 89 of 163 | 130 | 22 | 36 | 4 | 6 |
| 40 more, with the one in use | 139 of 181 | 163 | 27 | 31 | 9 | 11 |
| Those 110 with the rules as they are now | | 419 of 456 | | 38 | | 55 |

The third line is what to expect: nine of ten things found instead of not quite eight, and as many made up for each thing found as before. Every set showed something the ones before it had not, and what it showed is worked in, so the last line is better than new notes will be. The first two rounds did well on the notes the rules were made with and much worse on new ones, which is why there were three. Still, only one long note in four is right in every detail. What is wrong is mostly small: pork chops that were taken out for dinner and never eaten, a mother who only left food on the stove, a book that a friend talked about. The short notes, the parts of old notes and the ones about plans and memories kept their scores or gained a little.

People whom a short note only names in passing, built 2026-12-24. A short note was still read in one go, and the model kept to whoever stands beside a "with". "Teo up on the table screaming" and "Anh dropped a whole tray of eggs" said nothing of Teo and Anh, and with that "when did I last see Anh?" had the wrong answer. What was settled while building it:

- A short note is also asked for a list of everybody it names. Whom the first reading left out is then asked about the way it is done for long notes: what they did that day, and how you had to do with them. That is one small request more for each note, and a second one where somebody was left out.
- In that second question the answer may also be a pet or a business, since nothing else has sorted these out in a short note. Rules know most pets by what is said around their name: "took Murphy to the vet", "her cat Habeas".
- Whoever has you over was there. "Friendsgiving at Zeynep's" is somebody's home and "pancakes at Percy's" is not, and only the model can tell.
- That there was a call or a message counts only when the note says so. "Us for Noa: a paint set" was a message to Noa otherwise.
- "Kofi's party today" was on no day at all, by the question which day things were, because it looked for Kofi and found a party. A rule puts that right.
- Tried and dropped: a second opinion about everybody whom that question had thrown out. It brought Kofi back, and also a friend who only had a say in which escape room to book for next week.
- Tried and dropped: asking which of the names are animals, by itself. The answer had eight people for animals.
- Long notes keep the questions they had. Their scores were measured with those.
- Short notes of the last two weeks are read again, as long as nobody changed what came of them.
- Broken on purpose in 47 places, one at a time. The tests missed seven at first and notice each now.

How good it is, on 80 short notes by two others who did not know the rules, with who was there written down first:

| | Before | First version, with nobody having looked at the notes | Now |
|---|---|---|---|
| There, of 59 | 45 | 53 | 55 |
| Put there wrongly | 2 | 9, six of them pets | 3 |
| Called, wrote or seen on a screen, of 11 | 7 | 9 | 10 |
| Notes all right, of 80 | 63 | 63 | 72 |
| Seconds a note, tags included | 2.7 | 3.6 | 3.5 |

The last column is with the notes at hand, so new ones will come out a little worse. The notes are in the repository now (`model:try --who`). Still wrong: "hope won best speaker", where nothing but the sense says that Hope is somebody, and a bride on the other side of the planet.

**Everybody a note names**, asked for on 2026-12-24: "All people should be tagged in notes, even Authors", and "if I only list a first name the system should use its best judgement to guess, but then it should ask me to verify in the review of the day." Until then only whoever was there was on an entry, and an author was left out on purpose. What was settled:

- Whoever was there is on the entry as before. Everybody else the note names is on it as "mentioned": somebody you write to about a plan, whoever a present is for, the author of a book, an actor. A mention never counts as seeing them, and their page says how often they came up beside when you last saw them.
- An author or an actor is marked as famous. They come last in the list of people, a first name never means one of them, and nobody asks who they are. That can be put right on their page. Characters in a book, a film or a game, animals and businesses are nobody.
- With only a first name, the assistant makes its best guess: whoever has the most to do with the others on that entry, then whoever your log has the most of lately. They are on the entry at once, and the review of the day asks: "Is "Sam" Sam Okafor?" One tap says yes, somebody else, someone new, or to leave them out. Or you write who it is.
- A first name nobody in the log goes by gets a page of its own, and the question "Who is Mirela?", once, however many notes name them. "Mirela Sands, my old roommate" gives them the whole name and says who they are to you, everywhere. When that is somebody you have already, the two become one.
- "My cousin Theo" says who that is, so nobody asks. Neither does "Mom", nor a whole name.
- As long as a guess is open, no shared page names them.
- Notes from before are gone over once more for this alone. Only people are added, and questions about them, also on entries you changed yourself.

How well it finds them, with the small model on the server: of 156 people in 54 notes that somebody else made up, 147 were on their entries at the first try. Half of those notes had some other mistake, mostly somebody from a show or a game who was taken for a friend, or a cockatiel. They were hard on purpose: no capitals, no full stops, two names for one person. On the 45 notes that the work was done with, it is 66 of 67. A note takes two seconds longer for it. "At tamikas recital" was read as somebody called Tamikas, which a rule puts right since then. The notes are in the repository (`model:try --named`).

**Screenshots with notes**, asked for on 2026-12-24, when one of a chat did not turn up with the note about it. Until then every screenshot was left out, since it says nothing about where you were. What was settled:

- In the run each night, a screenshot goes on the entry that is about the same thing: the chat where Omar offers his tent, on the evening you write that he is lending it to you. A booking, a recipe or a map works the same way.
- It goes by what is written in it. Immich reads the text in pictures by itself, and the key that is connected already may ask for it, so there is nothing to set up. Only the phone has to back its screenshots up to Immich.
- Fixed rules decide, and no model, because a chat has the words of other people in it. They are held against your notes while the day is gone over, and are kept nowhere: not in the database, not in a log.
- It is the same thing when the two have somebody in common and what it is about, the very place or title, a sum, a time that was agreed on, or several words that are not in every chat. A name alone is not enough, since you write to your best friend every day. Of a chat in several pictures all go along, and none is on two entries.
- What sort of page it is matters. An article happens to have words in common with a note and says nothing about it, and so does a post that is there for everyone. A recipe is about a dinner you made and not about one you ordered. What names another day than the one you wrote about, like tickets for next month, is at most asked about.
- When it could be and need not be, and it was taken around the time you wrote, you are asked: "Is your screenshot from 5:10 PM about this?", with the picture next to the question. That comes after the question about photos, never both at once, and there are three such questions a day at most.
- Whoever you were writing with was not there. So a screenshot adds nobody and no place to the entry, and says nothing about when it was. It is on no shared page. One that you delete in Immich comes off its entry.
- On the page of a day, screenshots are a group of their own, and any of them can be put on an entry by hand. A long one, like a whole chat in one picture, is as wide as the page when it is opened, and scrolls.
- Not built: making an entry of a chat nobody wrote about, and saying what is on a picture without words.

How good the rules are: two others who did not know them made up eighty days, each with notes and the screenshots of that day, and wrote down what is right for each of the 411. At the first try 226 came out that way, and of the 62 that were put on an entry 20 had nothing to do with it, which is far worse than leaving them out. So the rules were made anew with the first author's days at hand. On the second author's, which nobody had looked at by then, 119 of 204 were right, and 8 of the 38 that were put on an entry had nothing to do with it.

Since then the second author's days were used too. Now, of the 135 screenshots that belong to an entry, 60 get there by themselves, 27 after a question, and the others have to be put there by hand. One was put on the wrong entry, and of the 213 that belong to none, none was put on one and 12 are asked about. What is still missed mostly takes somebody who understands what a chat is about: in one it says "shes dead", and that is the coffee machine at work.

The number to believe is that of a third author's 40 days, which nobody had looked at before they were scored: 109 of 189 came out right. Of the 62 that belong to an entry, 20 got there by themselves and 18 after a question. Of the 27 that were put on an entry, 6 did not belong there, which is still too many.

The review queue, asked for the same day as the run each night, "to handle ambiguity and provide clarification after Clio goes over the whole day":

- One page, on the phone and on the computer, with everything the assistant was not sure about, from all days. The start page says how many questions there are.
- It is filled at the end of the nightly run, so the rest of the day gets to answer first. "Sam" is not asked about when another note that day says "Sam Okafor".
- The follow-up questions from step 2 stay, and the queue is a second way to them. When you tell about a day yourself, the assistant asks right then, one question after the other. For a day nobody opened, the same questions wait in the queue, also about what is missing ("Who was at dinner?"), and are asked the same way. An answer in words is read right away and may lead to one more question.
- The owner likes that flow and tried it for the first time on 2026-12-22. Its questions were needless in places, see above.
- What goes in: a name that fits two people or places, a new name close to one you have, notes that were joined or split when that was not clear, photos and events that may be of an entry and need not be, who somebody in your photos is, and a tag or a detail that was a guess.
- Rules decide what counts as unsure. The model is not asked how sure it is.
- A question shows your own words next to what the assistant made of them. One tap answers it: right, one of the choices, or just my words. Or you write what it was, and the assistant reads the entry again with that.
- An answer is remembered, so the same thing is not asked twice.
- What changes who, where and when comes first, then the guesses, then how you liked something new and where it goes on a ranked list. A handful a night at most, so it stays a matter of a minute or two.
- Leaving it alone costs nothing. The entries are in the log either way, and a question can be skipped for good.

Check:

1. Send "Coffee with Priya at Joe's" from the phone. It is in the log at once, and a minute later it is on Priya's page and on Joe's.
2. Send three notes about one dinner and one note that names two things, and open nothing. The next day the dinner is one entry, and the other note became two.
3. Name "Sam" with two Sams in the log. The entry has the likelier one, and the next morning the review queue asks whether that is right and shows the note. One tap puts the other one on the entry and on that Sam's page.
4. Change an entry by hand. The next night leaves it alone.
5. Take apart what a night put together. Your own words are all still there.
6. Open a day from last week and add "Lunch with Dana". It is in the log on that day, and on Dana's page with that date.

Done when: a full week is logged, including days that nobody opened, and it is known what the nightly run got wrong in it.

### Phase 3: browse and search

- Timeline, thing pages with history, "on this day".
- Lookups: Open Library for books and TVmaze for shows, both with covers, and Wikipedia for films (TMDB, the first idea, does not allow this use).
- Tags.
- Filters, full-text search, and questions in plain language.
- Optionally, place suggestions.

Done when:

- "When did I last see Grandma?" and "Where and what did I eat?" are answered on the phone in under ten seconds.
- After a later phone call, a mention and an unconfirmed photo are added, the last visit still points at the dinner. For the imported example it reads "May 2019".
- Joe's page shows the short rib and its "loved" reaction.
- A second person called Grandma, a second restaurant with the same name, and a same-named dish at another place each produce a question, not a merge.

Browsing and searching, built 2026-12-22. What was settled while building it:

- One page, "Your log", does both: a search box, the four kinds of things, years and tags. With nothing chosen it is the timeline, newest first, under the month each entry is from.
- Typing a name is the quickest answer to "when did I last see Grandma": the name comes first, with the last time that counts, how often there was one, and how you found it. A call or a mention is in the list below and does not count.
- Words are looked for in everything an entry says: its title and text, its tags, and the names of whoever and whatever is in it. All of them have to turn up. The last one may be half typed, "hiked" finds "hiking", and "cafe" finds "Café".
- Quick notes and what you told about a day are searched too. They are shown only for days where no entry says the same, since the entry already leads to its day.
- Each word is looked up in an index, so a made-up log of ten years (11,000 entries, 20,000 notes) answers in 5 to 55 ms on a laptop.
- "On this day" shows entries dated to the same day in earlier years. One known only by its month is not shown.
- The start page no longer lists everything: search, the days of the last month, this day in earlier years, the last five entries, and a line for each kind of thing.
- A tag on an entry opens everything with that tag. A place's page lists its dishes with how you last found them.

Questions in plain language, built 2026-12-22. What was settled while building it:

- They are asked in the search box. What reads as a question gets an "Ask your log" button, and Enter asks it. So do words that the search found nothing for.
- The model does not answer. It fills in a small form that says what to look for: who, what was done, which dates, the last time or how often. The database finds the answer among confirmed entries. So a question can be misread, but an answer is always something the log says.
- The answer comes in a few words (a date and how long ago, a number, how you liked it), then how the question was understood, then the people or places it is about and the entries it rests on. A misread question shows in the second line.
- Two people of one name are both looked for, each with their own last time. A name that nobody in the log goes by never gets a date: the words may be about someone else, so only the entries that say them are shown.
- "See" is only in person, and "talk to" is a visit or a call. A meal at a restaurant counts as eating there, whether or not the dish was written down.
- The model is sent the question, the names in the log that share a word with it, and a list of dates ("last weekend", "Thanksgiving") worked out by the server. Nothing about a question is kept, on the server or in its log.
- A small model is good at dates and at telling a dish from a place, and careless with the rest. Most of that can be read off the question's own words, so fixed rules put it right. The local model reads a question in about a second. On 33 questions kept apart it got 27 right the first time; after more rules, all 62 made-up questions come out right, give or take one from run to run.
- Not covered: comparing ("did I see Sam more than Dana"), sums, and anything that takes two steps to work out. Those come back as a list of entries.

Looking titles up, built 2026-12-22. What was settled while building it:

- Books come from Open Library and shows from TVmaze. Neither needs a key, and both allow keeping what they say. TVmaze asks for a link back and Open Library likes one, so a book's or show's page links to its page there.
- A title is looked up when the button is pressed, not while typing: from the card when adding a new book or show, on a suggested entry before accepting it, and later on its own page. The server does the asking. The catalog gets the words and a neutral client name.
- Picking one fills in who made it, the year and the cover. A book the log only knew by name keeps your name for it, unless that is the same title spelled another way. A wrong pick can be replaced or taken back.
- The same book or show under another name is recognized by its number in the catalog, and makes a question like a same name does. The film of a book is a different thing and makes none.
- A cover is stored on the server the first time it is shown, so it is in the backups and stays when the catalog is away.
- Open Library keeps a book under the title and the author's name it was first published with. The English title is taken from an edition and the author's name in Latin letters from the author's record, so "norwegian wood" finds Norwegian Wood by Haruki Murakami.
- Tried on 16 real titles, among them common words ("The Road", "Educated"), translations and half titles: the right one came first every time. TVmaze answers in about half a second, Open Library in 1 to 7 seconds.
- TMDB was the plan for films and shows. Its terms, read on 2026-12-22, forbid use "in connection with [...] a machine learning (ML) or artificial intelligence (AI) based Application" and keeping its data for longer than six months. This app does both, so films come from elsewhere.

Films, built 2026-12-24. What was settled while building it:

- Wikipedia finds a film and Wikidata says who directed it and when. Both are free, need no key, and let you keep what they say. A film's page links to its article.
- One small request to each is enough, about a second together. The one to Wikipedia holds two searches. The first goes by titles, and knows other names and typing slips too: "her" finds Her and not the hundred films with "her" in their title, "knives out 2" finds Glass Onion, "ratatoille" finds Ratatouille. The second goes by the words in an article, for half a title.
- Wikidata has a search of its own, and it does not know which "Moonlight" people mean. Wikipedia's does, and it gives the film's number in Wikidata along with it. That number is what is kept, so a film is the same one under any name.
- Films called exactly that come first, the best known before the rest, then others with all of the words. Only when nothing is called that are the likeliest shown. Films made for television are found as well, and a series, a game or a book of that name is left out.
- They like to know how to reach whoever runs a program that asks them, and allow ten requests a minute to one that does not say. The app says nothing about you unless you fill in `LOOKUP_CONTACT`, keeps to that number, and leaves them alone for a while when they ask for it.
- No posters. The ones in Wikipedia are there under rules that hold for Wikipedia only. OMDb has posters for a free key, if they are wanted one day.
- Tried on twenty films with the right answers written down first: 17 came first and 18 were there. "Her" and "The Bear" were not, since the first version had only the search by words, and that is where the search by titles comes from. Then on 22 more, picked for having everyday words as a title ("It", "Go", "If", "Room"), once: 21 came first, and all were there.
- Broken on purpose in 57 places, one at a time. The tests missed twelve at first and notice each now.

### Phase 4: lists and rankings

- Generic lists as described in section 6: any kind of thing, ranked or not, ticking off or not, with reordering by hand. Favorites, "To watch", "To read" and "Restaurants to try" are all the same feature.
- Adding to a list from a thing's page, a search result or a lookup, without needing an entry. Adding by saying so in a note.
- Making a new list by saying so, with the first things on it, and plain words on a list. Asked for and built on 2026-12-22.
- Tags worked out from your notes, with no # needed. Asked for and built on 2026-12-22.
- Tags with details, and lists that fill themselves from a tag. Asked for on 2026-12-22 in place of a phase for gifts. Built on 2026-12-23, and filled in by the assistant from a note since the same day, as well as started and added to by saying so, and asked about.
- Filtering and searching inside a list, and list items in the main search and in plain-language questions.
- The tick-off offer when a logged entry matches an item.
- Reaction and comparison flow that gives an approximate position and refines it later.
- The repeat-visit question.
- Ranked lists per category and custom lists by tag.
- Ranking questions join the nightly follow-ups.

Done when:

- A new restaurant gets an approximate position in four taps or fewer, can be refined later or moved by hand, and a repeat visit asks whether to move it.
- A film that has never been logged is added to "To watch" from a title lookup, and a restaurant to "Restaurants to try" by name.
- Searching the film's title from the main search shows it and the list it is on. Inside "Restaurants to try", filtering by a city shows only that city's places.
- Logging that you watched the film offers to tick it off, and the ticked item links to that entry.
- "Start a list of ramen places to try, with Kasama and Wasabi on it" makes that list with both on it, from a quick note and from the Lists page, and one tap takes it back. Saying more about it later adds to the same list.
- "Got Mom a blanket for Christmas", typed as a quick note with no #, becomes an entry tagged as a gift to Mom for Christmas with nothing more to do. A plain dinner gets no tag.
- "What did I give Mom last year?" has an answer, and the list of gifts can be narrowed to Mom, to Christmas and to a year. A second tag, with other details, works the same way with no change to the app.

Lists, built 2026-12-22. What was settled while building it:

- A list has a page of its own, and the start page shows the first few. Adding stays open for the next thing, so a whole list goes in without going back and forth. The newest goes on top, on a ranked list at the end.
- A film, a book or a restaurant is on a list with its name and one tap that says what it is. A book or show can be looked up on the way. A name that is in the log already is offered first, and a second one of the same name makes the same question as in an entry.
- A thing is on a list once. What a list is mostly for only decides what adding offers first.
- An entry offers to tick something off when it was confirmed after the thing was put on the list. The offer is on that day and on the list. A chapter does not finish a book and an episode does not finish a show, unless you said so. "Not yet" is remembered for that entry, and so is putting something back.
- A ticked item keeps the date of its entry, also when the entry moves to another day, and leads to it. Ticking by hand works too and takes today's date.
- What was ticked off stays in its place until the page is left, so a slip of the finger is easy to put right. After that it is under "Done".
- From six things on, a list can be searched and narrowed down by city, by who made it, by decade, by tag and by who suggested it. Only choices that make a difference are shown.
- What is known about a person, place, dish or work can be corrected on its page: its name, other names, facts and tags. This came with lists, because a restaurant added by name has no city yet. The city can also be filled in on the list itself.
- Deleting a list, or taking something off one, leaves the things in the log.

Ranking, built 2026-12-22. What was settled while building it:

- The questions are asked on lists that are ranked and do not tick off. A ranked list of things still to do keeps the order you give it by hand.
- "How was it?" puts something in the middle of what you found the same, and each "which was better?" halves what is left. The place is exact among fifteen after four of these. In four taps, with the first one saying how it was, it is within seven places among a hundred.
- An answer moves it right away, so stopping halfway costs nothing. As long as the answers leave more than one place, it is marked as a guess ("~12"). "About the same" puts it right after the other one, and "Can't say" offers another to compare with. Going back and answering again replaces an answer.
- What you say last counts most. A new reaction drops the answers it contradicts, and about the same two only the latest answer is kept.
- Moving something by hand settles its place, and nothing else moves with it. "Find its place" on the list starts the questions for anything on it.
- The day page asks about something new when its list is for something in particular: a medium, a category of place, or a tag or word such as "ramen". "Not on this list" is remembered. Home and work are never asked about, and neither is a chapter or an episode.
- After a repeat visit it asks whether that is still its place. Up or down is one place at first, and further only when the next answers say so.
- With nothing from the day to ask, at most one question every 12 hours settles a guess, on today's or yesterday's page.
- What you answer about something from the day is written in its entry too, so it is not asked twice.
- Something added by hand to a ranked list goes to the end and is not a guess there, so a list typed in its order keeps it.

Saying what goes on a list, built 2026-12-22. What was settled while building it:

- "Add Dune to my watch list", "Sam says I should read Babel" and "I want to try Kasama" are offered for the list they belong on, from what you told about the day and from quick notes. Nothing goes on a list without a yes.
- A rule finds the sentences that sound like it. Only then does the model get one more small request, about just those sentences, so most days cost nothing extra.
- It is offered for the list you name. When you name none, it is the first list with things still to do that it fits on. A list you name and do not have is asked about, never guessed.
- A sentence that is only about a list is kept out of the request about the day, so it does not become an entry.
- When you have no list for films, books or restaurants still to try, the usual one is offered along with it, and made when you accept.
- Something in the log already is that thing. A longer or a second name makes a question, and a book is not taken for the film of the same name.
- Who recommended it is filled in when you said a name.
- What you turned down is not offered again for that day.

Asking about lists, built 2026-12-22. What was settled while building it:

- "What's on my reading list that Sam recommended?", "Which restaurants do I still want to try in Chicago?", "What's my favorite restaurant?", "Is Dune on my watch list?" and "Who recommended it?" are answered from the lists, in the same box as every other question.
- That a question is about lists, and about which one, is read off its own words by rules. The model is told nothing about lists. It finds the names and the dates, as before.
- The answer shows the list something is on, its place there, who suggested it and your note, and leads to both the list and the thing.
- "What did Dana recommend?" may be about either. The lists come first, and the log when they have nothing.
- A list that does not exist is said not to exist. A word that nothing on the list says, like "vegetarian", is left out, and the answer says that too.
- The rules were tried on questions they had not been written for, made up by the small model itself: four sets, each scored once before the rules learned from it. 20 of 27 were read right, then 27 of 39, 29 of 33 and 37 of 40.

Making a list by saying so, asked for and built on 2026-12-22:

- "Start a list of ramen places to try: Kasama, Wasabi" makes the list at once, with both on it. The first plan was to show it and wait for a yes. That went with the rest of the yeses in phase 2, step 4: it is there, the day and the Lists page say so, and "Undo" or "Just my words" takes it back.
- "We should make a list of hikes" is only a thought. The list is made after a yes.
- It works from any note, and from a box on the Lists page that answers in a second or two. What you say there about your day goes in the log all the same.
- What you say is read as a whole: the name of the list, whether its things get ticked off or have an order, and what goes on it to begin with. A name that is in the log already is asked about, as everywhere else.
- When you have a list by that name, or by nearly that name ("Austin packing list" for "Packing for Austin"), the new things go on it. There is never a second one.
- "Add milk and eggs to the shopping list" starts the list if there is none. When another list could be meant, it asks which.
- A list takes plain words now: things to pack, to buy, or a wool blanket on "Gift ideas". They are found by the search and in questions about the list, and are ticked off like the rest. Wanted again after that, they go back on.
- A note that says nothing but this is no entry, so the day is not full of milk.
- Many notes say two things in one breath: "Had lunch with Sam at Joe's and put Dune on my watch list". Read whole, the model had you watch Dune, or lost the lunch. Rules now part such a sentence, and the model gets each half by itself.
- By hand works as before.

How well it does, on made-up notes with their right answers written down before any rule. The ones kept apart were scored once before anything was learned from them:

| | Kept apart, the first time | All of them now |
|---|---|---|
| Something on a list | 22 of 24 | 51 of 51 |
| A new list | 16 of 18 | 45 of 46 |
| Both what happened and a list, in one breath | 14 of 16 | 34 of 34 |

- Before the sentences were parted, 5 of 18 notes that say both came out right.
- Recommendations were still overlooked in such notes: of "picked up Sam and we got pizza, he recommended The Bear" the model kept the pizza. Since 2026-12-23 it gets only the half that recommends something, with "Sam" in place of "he". Of 10 new notes kept apart for this, 6 came out right before and 7 the first time after. All but one are now: nothing in it says whether Past Lives is the film or the book.
- The same day it turned out that "dinner with Sam and Dana, he recommended Dune" lost Dana, because a single word after "and" was taken for part of the wish. Everybody stays now.
- A rule decides that a note asks for a new list, not the model. It is right on all of the made-up ones and stays quiet on the 300 other notes and questions in the tests.
- What it does not do yet: take something off a list by saying so, or tick it off ("got the milk").

Tags worked out from your notes, asked for and built on 2026-12-22. In the owner's words: "I want to just be able to type my notes and have them automatically categorized."

- Tags come from what a note means, not from a word in it. "Got Mom a blanket" is a gift, and "Oil change, $60" is about the car. "On my way to work" is not about work.
- The tags you use already come first, each with what you used it for. A tag of a trip that is over ("Japan 2018") takes nothing new.
- Besides those there are fifteen that most people could use: gift, work, health, exercise, travel, home, car, money, pet, cooking, concert, sports, party, holiday and news. One of them is only made when something is first tagged with it. The assistant makes up no others, so a dinner is never tagged "dinner".
- A tag is on the entry without a yes, like everything the assistant fills in (phase 2, step 4), three on a note at most. When a note is two entries, each tag goes on the one that has the words for it.
- A cross next to a tag takes it off. It stays off when the note is read again or joined with others, and the rest of the entry is still the assistant's to improve. On an entry of your own, tags are changed where the rest is.
- A # still works, for when you want to be sure.
- Notes of the last two weeks got their tags when this was switched on.

How well it does, on made-up notes with their right tags written down before any model saw them. Half of them should get none:

| | Notes right | Tags found | Wrong ones |
|---|---|---|---|
| 26 short notes kept apart, tried once | 25 | 18 of 18 | 1 |
| 24 long notes kept apart, tried once, with the first way of asking | 15 | 6 of 9 | 7 |
| 20 other long notes kept apart, tried once, with the second look | 16 | 9 of 14 | 0 |
| 10 notes about tags of one's own kept apart, tried once | 6 | 2 of 5 | 1 |
| All of these and the ones the rules were made with, 221 notes, as it is now | 206 | 120 of 130 | 5 |

- In a long note the model took what somebody else did, or a memory, for what the day was about. So a long note is held against its tags once more, the way it is done for people: "The writer cooked or baked something" was true today, earlier, later or never. Only then did long notes come out right.
- The other way round, it reads past things in a long note. Words that nearly always mean one of the tags ("recital", "the mechanic", "Halloween") are asked about in the same second look.
- A tag of your own is known by what you used it for, until you say what it is for (see below), and that misled it: "birthday" had been on a dinner at Joe's, so the next lunch at Joe's got it too. Now the model says what the tag is for and what the note tells of before it says whether they fit, for the six you use most. Of the ten in the table, nine are right since.
- When in doubt there is no tag. A missing one is less trouble than a wrong one.

- For older entries that a new tag fits too, see "Older entries that a tag fits" below.

Tags with details, and lists that fill themselves, asked for on 2026-12-22. Gifts were going to be a phase of their own. The owner wants them to be a tag like any other, on tags and lists that are good enough for it. Built 2026-12-23:

- A tag has a page of its own with everything that has it. Pressing a tag anywhere opens it, except in the log, where it narrows the log down.
- What a tag says more about is changed there: a name for each detail, and whether it is a person, a place, something else from the log, or words. In a list an entry goes by the first one, so a gift is "Wool blanket" and not "Got Mom a blanket for Christmas".
- Taking a detail out takes what entries say there along, and that is asked about first. Giving it another kind keeps what was said as words.
- An entry with a tag has room for its details wherever it is changed. Where a person goes, "Me" is one tap. Naming somebody there is not seeing them, so "when did I last see Mom" does not change.
- A gift needs no other words. "Add something" on the page of the tag or of its list asks for the details first, and the date can be any year, so old gifts can go in by hand.
- A list fills itself when it is given a tag, on its form or from the page of the tag. It has no order of its own and nothing to tick off, and nothing can be put on it: what gets the tag is on it. "Gifts" is one of the lists to start with.
- A question about such a list is answered from the entries on it: "What's on my gifts list for Mom?"
- Two tags that differ only by capitals are one now. Where there were two, the one used more kept its spelling.

The details filled in from your notes, built 2026-12-23:

- When a note gets a tag with details, it is read once more for those alone. The model copies the words of the note for each, and rules hold them against the note. What it does not say stays empty.
- Whoever writes is "me". A name is whoever goes by it on that entry or in your log, and someone the log does not know stays a word: nobody new is made for a detail. "Tessa's baby" is not Tessa.
- The answer to "Which Sam?" holds for the gift as well. Two notes about one gift make one gift, and "wool blanket" takes the place of "blanket".
- It works for any tag and any details, going by their names. "Trail", "Miles" and "With" are enough for "Devil's Lake with Marcus, six miles". A tag you have given details counts before anything has it.
- On 63 made-up notes the small model on the server found all 152 details, with about 3 that the note does not say. Of the 75 in 28 notes kept apart until the rules were done it found 74, with 2 too many.

Several presents in one note, built 2026-12-24. "I gave her the scarf, she gave me a cookbook, and Dad got socks from Nora" is how a note about Christmas sounds, and all of it ended up in one heap: three things, three givers, three people who got them, and no telling who gave what to whom.

- An entry says the details of a tag once for each thing now, on a line of its own: on its day, on the page of the tag, on the list, in a question's answer, and in the form, where one can be added or taken out. Two things that all the same goes with, like glasses and a corkscrew from you to the same two people, stay on one line.
- When a note names more than one thing for a tag, the model is asked once more what goes with each, by number, with the words of the note first. What it leaves out is asked about again. Rules then hold each answer against the note's own words: "I got a linen apron" is no present from you, "Dana had me" where names were drawn is one from Dana, and "me - a case of beer" is none at all.
- It works for any tag. "New battery $140, wipers $30" is two things for the car, each with its price.
- Presents were often not noticed in the first place: with all tags to choose from at once, the small model overlooked "gift" in more than one note in four. Asked outright whether somebody was given something, it hardly ever misses. So every note with any sign of a present is asked about that by itself, which takes under a second.
- Sums of money and what is said in half a sentence ("From Ruth: $200", "her uncles gave them a goat") were read past as well. Rules find those.
- What it does not do: know who "her" is when only an earlier sentence says it, or put a present on another entry than the rest of its note's presents.

How well it does, on notes that others made up together with their right answers, looked at only afterwards:

| Notes | Rules | Presents found | With the right giver and receiver | Made up | Notes all right |
|---|---|---|---|---|---|
| 76 by two people, 110 presents, tried once | before | 78 | 14 | 10 | 33 |
| the same | new | 88 | 79 | 10 | 48 |
| 80 by two others, 191 presents, which helped write the rules | before | 133 | 16 | 8 | 18 |
| the same | new | 177 | 160 | 3 | 60 |

What those notes taught. Once the 76 had been tried, they were gone through together with the others, and a few more things came of it:

- Whoever only gets something was not there. Three of the four authors wrote a list of who gets what, like "Christmas shopping done: Mom - slippers, Dad - a drill", and the assistant took everybody on it for company. "When did I last see Mom" would have been wrong from then on. A name on such a list or in brackets, somebody for whom something was ordered, mailed or wrapped, whoever sent a parcel, and whoever is written a thank-you note are no longer taken for company. The present still says who it is from and for. In all 156 notes, 27 people had been counted as there who were not, and 11 are now.
- Every present that went unnoticed was in a note without a single sign that the assistant looked for. It knows more of them now: somebody's parcel, a jar on the step with a note, what a few people threw in for, and days such as a birthday, Christmas or Mother's Day.
- Such a day is a weak sign, though. Asked about every note with a birthday in it, the small model also saw presents in a phone call and in the suit for a wedding. So where nothing but the day speaks for one, the words the model goes by have to say more than the day. Of 550 ordinary notes, 23 have the tag now, 5 of them wrongly.
- Somebody keeps the name the note has. The model writes names out the way it knows them, and made a Tessa of "tess".

The same notes with those rules. By then everybody had seen them, so this says what the rules know and not how well they do on new ones:

| Notes | Presents found | With the right giver and receiver | Made up | Notes all right |
|---|---|---|---|---|
| The 76 by two people, 110 presents | 106 | 97 | 7 | 58 |
| The 80 by two others, 191 presents | 183 | 169 | 4 | 61 |

Talking to a list that fills itself, built 2026-12-23:

- "Make a list of all my gifts" makes one, with everything on it that has the tag. It works for the tags the assistant knows and for your own ("a list of all our trips"). "Gift ideas" and "gifts for Theo" are still ordinary lists, of things that have not happened.
- There is one such list for a tag, whatever it is called. When another list has the name already, the new one is called "All gifts".
- "Add a blanket for Mom to my gifts list" is an entry of that day in those words, with the tag and its details. So is a line like "Gifts: a kite for Leo". Mom was not there because of that, so "when did I last see Mom" does not change.
- "Dana gave me a scarf. Put it on my gifts list" is one entry and not two: the tag goes on what was told just before.
- What became an entry of its own is taken out of the rest of the note, so nothing is in the log twice.
- When an ordinary list could be meant too, such as "Gift ideas", that one comes first.
- All of this is decided by rules. The model only reads the details.
- It does not go by other days yet: "Add the scarf Dana gave me last Christmas to my gifts" is dated today. "Start a gifts list with a scarf and a kite" still makes an ordinary list.

How well it does, scored as before:

| Notes | Read right | Details found | Too many |
|---|---|---|---|
| 31 notes about lists that fill themselves, which the rules were written for | 31 | 42 of 42 | 0 |
| 18 others kept apart, tried once | 16 | 19 of 20 | 0 |
| 28 requests for a new list kept apart, 10 of them for one that fills itself, tried once | 26 | | |

What was missed in the ones kept apart is right since.

Trying it turned up three mistakes with ordinary lists, all there since saying so began: "add milk to the grocery list and Dune to my watch list" put both on one list, "Packing for Austin: socks, hat" also left an entry in the log, and "a wine list for the wedding" was called "Wine list". All three are put right.

Saying what a tag is for, built 2026-12-23:

- A tag can say what it is for, in your own words, before anything has it. The assistant then asks about it for every note, up to thirty such tags at once. What the words leave out never gets the tag: "presents I gave, not the ones I got".
- That goes for the fifteen tags the assistant knows as well. Once you say what "work" is to you, the usual rules for it no longer apply.
- "Only me" leaves a tag to you, and the assistant does not put it on any more. That is also how to be rid of one it knows and you do not want.
- There is a page with all your tags. Making one, another name and deleting are there and on the page of the tag. Another name changes nothing else: what has the tag keeps it, a tag you took off a note stays off, and its list still fills itself. Deleting says first what it comes off, and which list goes with it.
- The first way of asking did not last a night. With a tag for "birds I saw, and where", the live server put it on "Chicken wings at Joe's". Asked whether a tag fits, the small model likes to say yes and goes by a word. Now it picks what a note is about, from your tags and a few everyday things such as a meal, work or errands, and chicken wings are a meal. The whole note decides that. Which entry of it gets the tag is only asked afterwards, because a sentence by itself is easily taken for something else.
- Of 32 notes kept apart, the first way had 26 right, with 6 tags too many. The new way was tried once on those and four long ones: none of these tags went where it does not belong, and 19 of 23 were found. What it misses is mostly said in passing, like an owl in the middle of a weekend at a cabin.
- What was logged before is looked through as well, since the same evening: see the next part.

Older entries that a tag fits, built 2026-12-23:

- Say what a tag is for, or change that, and the assistant goes through everything that was logged before, the newest first. What it finds is shown together on the page of the tag, all ticked, and once it is through also among its questions. One yes puts the tag on them, with what they say for its details. Nothing gets the tag without it.
- What you leave out, or say no to, does not come up again, and a note of it is not tagged when it is read again. "Undo" takes a whole answer back.
- A tag without a word on what it is for is looked for when you ask, going by its name and what has it. One that is left to you is not, and neither is a trip that is over.
- Notes come first. While one waits, the look waits too, so a log of thousands of entries takes nothing from today. It takes one to two seconds an entry, and goes on where it was after a restart.
- An entry need not have words. A book from Goodreads is held against the tag as "Read Dune by Frank Herbert.", and a present that is nothing but its details as "gift. What it is: Wool blanket. To: Mom."
- A title goes by what the book or film is about. A film set in space was only a film to the model, so a tag for things about space did not get it. Asked first what that one is about, it finds it. The notes of today are asked the same way now.
- That must not go for every tag. A book on running is none of your runs, and telling the model so did not help. So a rule goes by what the tag is for: only one that speaks of books, films, music and the like is asked about that way.

How well it does, on made-up entries with their right tags written down before any model saw them. Most of them should get none:

| | Entries right | Found | Offered wrongly |
|---|---|---|---|
| 30 books, films and albums kept apart, tried once | 28 | 17 of 19 | 0 |
| 126 the way of asking was made with, as it is now | 118 | 52 of 58 | 2 |

What it does not do: look for a tag that came to your log with a note, until you say what it is for or ask for it, and stop halfway.

Questions about the details, built 2026-12-23:

- "What did I give Mom last year?", "Who gave me the teapot?" and "How much was the last oil change?" are answered from what entries say for the details of a tag. It works for every tag that has details and is on an entry, going by their names.
- Rules say whether a question may be about such a tag, so every other question is as quick as before. The model then says which tag, what the question says for its details and which of them is the answer. Rules hold that against the question, and look it up. The model writes no answer.
- Who gave and who got is taken from the words around a name, because the small model mixes them up. A gift that does not say from whom may have been from you, so "What did I give Mom?" shows it too.
- "For Christmas" is what a gift was for, in any year. "Last Christmas" is the weeks around it.
- When nothing with the tag says a word of the question, such as "a lamp", the answer says so and shows what fits the rest. If something else in the log says it, that is the answer.
- A question that it does not take for one of these is asked of the whole log, as before.

How well it does, scored as before:

| Questions | Read right |
|---|---|
| 33 kept apart from the first rules, tried once | 25 |
| 30 more kept apart from the next ones, tried once | 26 |
| All of those, and the 39 the rules were first written for, since then | 99 of 102 |

The details in imports and exports, built 2026-12-23:

- An export has every tag with what it is for, whether the assistant leaves it to you, and its details, and every entry with what it says there. Before this, an export knew that something was a gift but not from whom, and a gift with no other words got lost on the way back in.
- In an empty log the file makes the same tags and the same lists that fill themselves. In your own log a tag or a detail that has another name by now is known again, so old gifts come back under the names of today.
- A file from anywhere else can bring old gifts along, with who they were from and for. A name in there that is nobody in the file or your log stays a word.
- Two gifts of one day are two, unless they say the same. Something else on that day that only has the same tag is no reason to leave one out.
- Undoing an import takes the tags out again that it made, as long as nothing else has them and you did not change them. Before this they stayed behind.
- The whole of a real log went out and into an empty one this way, came out the same, and left nothing when it was undone.

Tags for old notes, built 2026-12-23:

- The dated parts of a pasted note get tags and their details the way a note of today does. "12/25/18 - gave Omar a kettle, he gave me slippers" is a gift of that day, and it is on your list of gifts once it comes in.
- The tags are shown before anything is saved. All of them are at the top with how often each was found, and pressing one leaves it off everywhere. Each part shows its own, with what it says for their details, and all of that can be changed there.
- Somebody a present was for is among the names, so one put right is right on the present too. Whoever goes by that name in the note or in your log is that person, and anyone else stays a word.
- Old notes are shorter than those of today, and much of what they mean is not said: "Mom's 60th", "xmas: Dad - drill", "last night: Tame Impala". The rules learned those, and the notes of today have them too.
- A question about somebody like O'Brien got no answer, because of the apostrophe. That is put right.

How well it does, scored as before:

| Parts of old notes | Read right | Tags found | Too many | Details found | Too many |
|---|---|---|---|---|---|
| 207 the rules were made with, before there were any | 182 | 64 of 80 | 3 | 89 of 95 | 11 |
| The same, with the rules | 203 | 79 of 80 | 2 | 103 of 103 | 1 |
| 121 others kept apart, tried once | 108 | 49 of 56 | 1 | 51 of 53 | 4 |
| Those 121 with what was learned from them, so no longer unseen | 113 | 53 of 56 | 0 | 57 of 59 | 3 |

### Phase 5: backfill

- General importer with dry run, conflict report and undo.
- Goodreads importer.
- Pasted-notes importer with review.
- Immich history pass.
- A queue of old photos to write about, group by group. Asked for on 2026-12-22.
- Google Timeline importer.
- Export, as a button and as a command.

Done when:

- Importing the same file twice creates no duplicates.
- A changed row is reported as a conflict, and undo restores the earlier state without touching unrelated edits.
- The Goodreads library and the existing favorites lists are in.
- An album from Immich and a loose group of old photos each become an entry with tags on the day they were taken, from a sentence said about them.
- A full restore has been tested before any old notes are retired.

Import page and Goodreads, built 2026-12-22. What was settled while building it:

- Importing is done on a page in the browser, where the files are. It takes a Goodreads export or a file in the format of section 7. The phone says so and has no button for it.
- It looks first and says what would come in: how many books and entries, over which years, what goes on which list, and the latest few entries. Nothing is saved before you press Import.
- A book that has the name of something in your log is asked about: the same, or a different one. What is most likely is picked already, going by the author and by what sort of work it is, so a film and a book of one name stay two things. What cannot be told holds the import up until you say.
- A date you finished a book becomes an entry, "Read Dune", with your stars, your review and how you read it. Stars become what Goodreads itself says they mean: five is loved, four and three are liked, two is fine, one is disliked.
- A book you read without a date becomes an entry without one, with your stars and your review. See "Without a date" below.
- "Want to read" becomes "To read", "Currently reading" becomes "Reading now", and both tick off. A favorites shelf becomes the ranked list "Favorite books" in the order it has there. A shelf like "did not finish" becomes a list by its name, and any other shelf a tag on the book.
- The same file again brings in only what is new. What the file says differently now is shown next to what it said before, and your log keeps what it has.
- Undo takes out what an import brought in, except what you changed or used since, and names what stayed.
- A library fills the log with books called "Emma", "Home" and "The Dinner". With 480 of them, 45 of 283 made-up questions would have been read wrong, "When did I last call Emma?" among them. So a title counts only where it stands like one: after "read" or "how was", in quotes, or with its capitals where a person or a place would not be. With that rule the small model reads 101 of 102 right, 19 of 20 on questions kept apart for it, and without a library as many as before.
- An import brings "Reading now" next to "To read". Something you say you want to read goes on "To read", and "my reading list" means that one. "What am I reading right now?" is answered from the other.
- Books by a writer can be asked for: "What have I read by Toni Morrison?"

Lists from pasted notes, built 2026-12-22. What was settled while building it:

- Old notes come in two sorts, and each is read its own way. A list, "Books to read" with a book on each line, has a form that rules can read, at once and the same every time. A note about a day is a story, and that is the model's work.
- A note is pasted into the Import page as it is. It can hold several lists under their headings, with bullets, numbers, check boxes, bold, emoji, ratings, dates, authors, neighborhoods and "rec by Priya". Cells copied out of a spreadsheet work too.
- What was read is shown list by list, and everything about it can be put right: what these are, what the list is for, which of your lists it goes on, and each line. A line that is no thing, like "need to check which of these are on Netflix", is left out and shown, and can be taken after all.
- When the note does not say what a list is of, the page asks. When it was guessed from the list before it, the page says so.
- Nothing a line says is lost. What is no name, author, year, place or date stays with it as its note.
- What is ticked off with a date becomes an entry, "Read Circe", in May 2023. Without a date it is an entry without one. A list of birthdays puts people in the log with their birthdays.
- After that it is an import like any other: names you have already are asked about, the same note again brings in only what is new, and it can be undone.
- Twelve messy notes, made up by the small model, were kept apart and read once before anything was learned from them. 83 of 106 names were right, all authors that were found were right, and 20 lines were taken for things that are none. Three common forms were behind most of it. With those learned it is 98 of 106 and 13 lines, but these notes are no longer unseen. What is left are notes that ramble.

Dated notes, built 2026-12-22. What was settled while building it:

- They go into the same box as lists, and one note can hold both. Rules take it apart: a date in front of, behind or above what happened, a year or month as a heading, a trip with its year in the title. What has no date is read as lists.
- A day without its year gets the one that fits the dates around it, and says so. When a note never says a year, the page asks once, for the first date, and the others follow, also over New Year.
- 36 made-up notes were taken apart. Of the 18 kept apart for it, 134 of 144 parts came out right on the first try, and all of them after what was learned from the rest.
- A model reads each part by itself and fills in a small form: who, how you were in touch, where, what you ate and drank, what you watched, read, listened to or played. The way a day is read was tried first. It got 84% of the facts right and took five seconds for each part. The form got 96%, in one.
- Rules put the form right from the note's own words. A film you talked about was not watched, "a Thai place downtown" is no place to look up later, "at Mom's" is a visit to Mom, and a dish nobody praised has no praise.
- The text of an entry is always your own words, all of them. When a part becomes several entries, its sentences are shared out among them. A model never writes any of it.
- On 97 parts kept apart, 94% of the facts came out right. With what was learned from those it was 92% on 70 fresh ones, written as a teacher, a student, a father of two and a nurse would. 50 of those 70 needed no correction at all. With what was learned from these it is 96% and 60 of 70, but they are no longer unseen. Often what counts as wrong is a matter of words, like "pasta from scratch" for "pasta".
- So everything is shown before it comes in, each part with its own words next to what was read out of it. All names are on one card, and one put right there is right everywhere.
- "Sam" is asked about when it could be two people in your log. The answer is kept, and the next note says which Sam it takes that for.
- A part is known again by its date and its words, so a note pasted again, with a few lines more, has only those read. One import and one undo for all of it.
- What your log may have already, told in other words, is shown next to it: "Written down already?" You say whether it is the same, or both are kept. At first a part was left out when the log had the same person on that day, and with that a dance with Pat was lost to a breakfast with Pat.
- The title above the days, "Japan trip 2018", becomes a tag on them, unless you leave it off. "Journal" does not.
- Without a model, or when it cannot be reached, a part goes in the way it is written.

Without a date, built 2026-12-22, after the first import of a real Goodreads library. What was settled while building it:

- At first a book you read without a date went on a list called "Read, date unknown", because an entry had to say when. In a real library that can be most of them. So a search said "Not read yet" about books that were read, and "How many books have I read?" left them out.
- Now an entry can have no date. It counts, it says how you liked it, and it answers "Have I read it?" with yes. It is on no day and in no year, and never the first or last time.
- In the log these entries come at the end, under "Date unknown", by title.
- Every entry can now be changed from wherever you see it, in the log and on the page of a book, not only on its day. The box says "When" and takes "Dec 21, 2026", "May 2019", "2019" or nothing, so a year can be put in later.
- Books that came in before this got their entries with the update, as part of the same import. The list they were put on stayed as it was.
- The app never says that you have not read or seen something. It cannot know that, only what is in the log.
- "How many books have I read?" counts the ones you finished, or said nothing else about. One you are in the middle of or gave up on is not counted.

Export, built 2026-12-22. What was settled while building it:

- One button on the Import page downloads the whole log as one zip file: a short note about what is in it, every record as a line of text, and the photos and recordings of your quick notes, named after when they were taken.
- What you recorded and what you answered goes in, down to which of two restaurants was better. What the assistant made up by itself does not: suggestions you never accepted. Nor do logins, and the keys to Immich and the calendar.
- Photos that live in Immich stay there. The file says which ones belong to an entry.
- The same file can be picked on the Import page. In an empty log it makes the same log again, which a test checks record by record. In your own log it brings back what you deleted since and leaves alone what is there. What the file says differently is shown next to what your log says now.
- Quick notes are the exception: they are in the file to be read, and are not brought back in. What was made of them is. For everything as it was there is the nightly backup.
- A day you told about comes back too, unless the log has something for that day already.
- It is there without a browser as well: `pnpm --filter @forget-me-not/server log:export`, and the same inside the container.

Years of photos from Immich, built 2026-12-23. What was settled while building it:

- One button on the Import page has the server look through all your photos, in the background. Then the page says who is in them and which towns away from home they were taken in, with how many days each, and you pick who and what counts. What you pick comes in like any other import, with a look first and one undo.
- One entry for each day and place: "Chicago, with Grandma and Sam", with up to 24 of its photos. Rules alone make them, no model.
- Being at home is no news. Where you lived, and when you moved, is worked out from the photos: the town where most of a year's days are. Only what is more than 50 km from there counts as being away.
- Someone who is there on more than 100 days is not picked at first, because each of those days would be an entry of little worth.
- Only photos a camera of yours took. Pictures from messages, screenshots and photos others share with you are left out. Years in which no photo says where it was taken are often scans, so they are left out to begin with.
- Only the days before your log begins, and only what it does not say about a day already. So with more faces named in Immich you can look again, and only what is new comes in. What you deleted stays away.
- A name in Immich that could be someone in your log is asked about once, and from then on the face is known on the photos of any day.
- Immich names a photo after the nearest town on its map, whatever its size: Times Square is "Weehawken, New Jersey" there, and central Tokyo "Sakuragaokachō". So the app has a list of 2,238 cities with how far each reaches, made from GeoNames, and photos taken inside one get its name. 29 well-known spots around the world are the test for it.
- Tried against a real Immich 3.4.2 with 200 made-up photos of six years, with a move, three trips and scans.

A queue of old photos to write about, asked for on 2026-12-22 and built 2026-12-23. What was settled while building it:

- The page "Old photos" shows one group at a time: the photos, the date, where that was and who Immich recognizes. You type a few words, or say them on the phone, and the next group comes up. The start page offers the next one too. You can stop at any time and go on another day, on the computer or on the phone.
- An album you made in Immich is gone through day by day. Away from home, a group is one day in one town. At home it is what was taken in one go, without an hour's break, and a few photos with nobody in them are not asked about. A night belongs to the evening before it.
- Albums come first, then trips, then the rest by how much there is to tell, going by who is in it and how many photos there are. All of it is from before your log begins, since later photos are on the page of their day. At most 1,000 groups wait at a time. Looking through the photos again brings in the next ones, and what was left out stays out.
- What you write is a note of the day the photos were taken, so it is an entry at once, like any other note. The first plan had you confirm what the assistant made of it. Now where, who and the tag stand under the photos before you save, each one tap from being left off, and what the assistant finds in your words is put right on the day, when you like.
- One group is one entry, however much there is to tell, and its text is your own words. Photos can be saved without any, with who and where alone.
- "Sam" is the Sam in the photos, and a restaurant you name counts for more than one that is only near. Whoever Immich recognizes and the log does not know yet is asked about once, right there.
- The name of an album is offered as a tag. What you choose is kept for the rest of it.
- When the import of years of photos made an entry of the same photos, yours takes its place. There is never a second one.
- "Later" puts a group off, "Skip" leaves it out for good, and both can be said for a whole album or trip and taken back.
- Words about old photos look back, and the assistant's reading was made to be careful with that: who only comes up in a memory was not there that day. So "I remember this one! Marcus drove us" lost Marcus. Of 24 made-up texts, read twice, half came out right. Asked in words of its own, "was Marcus there on the day of the photos?", all 24 do. Of 16 others kept apart and tried once, 28 of 32 readings were right, with 33 of 36 facts.
- Reading albums takes one more permission on the Immich key, `album.read`. A key without it works too, only without the albums.
- Tried against a real Immich 3.4.2 with made-up photos.
- Not built: picking which album or trip to begin with, and pictures from messages that are in an album. The export has every entry with its photos, but not which groups are still waiting.

Google Timeline, built 2026-12-23. What was settled while building it:

- Google does not have your Timeline any more, only your phone does. So it comes as the file the phone exports, picked on the Import page, on a computer or in the phone's own browser. Files from an Android phone and an iPhone are read, and the older downloads from Google, all their zip files at once.
- The file is read on the page. Only the places you stayed at for ten minutes or more, and when, go to your server, not the ways between them. The server keeps none of it but what you import.
- What it says about a day is what photos say: towns away from home, and places in your log. Where you lived is where you slept. Home and work are left out, by their labels or by the nights.
- A day goes on until four in the morning. A stay over several days counts for each of them, but not for a morning you left before noon. A stop of under two hours on a long drive is no visit to that town, and the farthest point of a day trip is, however short.
- A phone's file has no names, only points on a map. Places you were at on three days or more are shown with what may help: "39 days, Naperville, mostly on Sundays, from about noon, for about 4 hours", with a link to look at it on Google Maps. You say "Mom's house", and each of those days is an entry there. A name your log may have already is asked about, and from then on the place is known in every later file.
- An older download does have names. Every shop is among them, so none counts until you tap it.
- A gym above a bakery is two places on one spot. Which of yours it was goes by how far each is from it, and where that is about the same, the page asks: "Which of yours was it?"
- Unlike with photos, days since your log began count too, since the page of a day does not show the Timeline. What a day says already does not come in again, and neither does what you deleted. So the file can be picked again next year.
- Where you were is nobody else's business. Which town a spot is in and what the clock said there comes from a list on the server, 226,853 towns from GeoNames.
- An entry has the day and the place. When you came and how long you stayed helps you know a place again, and is not kept.
- A made-up file of 70 MB with 30,000 visits is read in under a second. Google does not describe these files, so how they look was learned from what others wrote about theirs, and no real one has been tried. The first one may need a fix.
- Not built: who was there. Somebody's house could say that you saw them, but only you know whether they were home.

### Phase 6: sharing

In this order, each part live once it is done:

1. A page made of a tag, a day or a memory, with a link of its own. Built 2026-12-23.
2. Picking several entries in the log, by dates and one by one, to put a tag on all of them or to share them. This is how a trip or an album is made. Built 2026-12-23.
3. Trips that are found by themselves: days away from home, offered as a tag with a name. Built 2026-12-23.
4. More photos of those days from Immich, besides the ones your entries have. Built 2026-12-23.

Done when:

- A trip recap opens for someone who is not logged in.
- After unsharing or expiry, the page and its direct image addresses both stop working, including after a server restart and after restoring a backup.

A page to share, built 2026-12-23. What was settled while building it:

- A trip or an album is a tag. The first plan had tables of their own for them, but a tag does all of it already: notes, old photos and imports put it on by themselves, it has a page, and a list can fill itself from it.
- The page starts with dates, towns and photos, and none of your words. Under each entry you can take over your own words with one tap, or write something else that is only on the page.
- What you see before sharing is the page itself. The app and the server work out what is on it with the same rules, so there is nothing on it that you did not see.
- Under it stands whom it names, whether you put the names there or your own words did. "Will" and "may" in small letters are not taken for people.
- The same place, or the same company, is said once a day and not under every photo. Photos lie in full rows, as wide as the screen allows, and a phone gets smaller files than a computer.
- At most 200 entries and 300 photos fit on a page. A photo that cannot be read is left out, and it says how many are. When none can be, or Immich does not answer, nothing goes up and what was up before stays.
- A page can come down by itself after a week, a month or a year.
- The copies of photos are made anew from the picture, so nothing the camera wrote into the file is left in them. A test holds that against a photo with a place, a camera and a name in it.
- The pages are served by a container of its own that can read that one folder and nothing else, on no network but the one of the proxy. A page can run nothing and load nothing from elsewhere, and asks search engines to stay away.
- Without a public address for it (`SHARE_URL`) there is no sharing, and the app does not speak of it. The owner said yes to one on 2026-12-23, and it is on since then.
- The address of a page is what keeps it private, so the proxy in front leaves it out of its log. Scanners found the new name within a minute and got "There is nothing here" for everything they tried.
- All of it was broken on purpose in 47 places, one at a time, and the tests notice each.
- Not built: pages for a whole list, such as your favorite restaurants. An export does not have the shared pages in it, nor what you wrote only for one.

Picking several entries, built 2026-12-23. What was settled while building it:

- "Pick several" in the log turns its entries into lines to tick. A month is one tap, and so is everything a search finds, also what is not on the page yet, up to 1,000. What is picked stays picked while you look for more.
- The log can be narrowed down to days, written the way you would write them: "Nov 3 to 14, 2018", "Dec 28 to Jan 4, 2019", "Nov 2018". Without a year they are the last ones there were. What is known only by its month counts when the whole month is asked for.
- What is picked gets one tag, with one tap to take that back, or becomes a page to share. Taking a tag off many entries is not offered, because what they say for its details would be gone too.
- The page of a tag leads to the same thing, for that tag.
- A tag put on by hand says nothing about the rest of an entry. One that the assistant filled in stays the assistant's, is read again when the assistant gets better at it, and is joined with others at night. Its note remembers the tag, so it is there however often that happens, until you take it off.
- When one note has become several entries and only some of them got the tag, those are yours from then on. After another reading nobody could tell which of them it belongs to.
- An entry from an import that got a tag stays when the import is undone. One from the photo import passes its tag on to the words you write about those photos later.
- The server's part was broken on purpose in 47 places, one at a time. At first the tests missed 12 of them, among those a tag that was lost when an entry was taken apart. Now they notice each.

Trips that are found by themselves, built 2026-12-23. What was settled while building it:

- A trip is two days or more in a row away from home, with two entries or more. A day without a word about where you were does not end it, being home does.
- Where home is comes out of the log as well: the town where something of yours is in many weeks of the half year around that day, so it moves when you do. The town you work in is home too, and so is everything within 50 km. Somewhere you go more than six times a year is no trip, unless you stay for five days.
- Where you were comes from whatever says so: photos and Timeline imports, where a note was written, the place of an entry, and towns in your own words. Words alone are enough. "Flew to Denver", "breakfast tacos, day two" and "flew home" are a trip, in a log without a single place or location in it.
- So a note now says which town you were in, which it never did: the model names the restaurant and overlooks the town around it. Rules find what stands in a sentence the way a town does and is on the list of all towns, and the model is only asked whether you were there. "Mom is still in Tucson" and "we should go to Lisbon" are not asked about. All 53 made-up notes come out right, and of 26 kept apart until the end 23 did.
- A town is no restaurant. Nobody asks how Denver was, the food is not from there, and two notes are not about one thing because both are in Denver.
- "The drive home" is said every evening. It ends a trip only when you had driven there, up to two days before. "Flew home" always does.
- Many towns share a name. The one next door is meant when there is one, then the one everybody knows, and otherwise it stays open and only the name counts. "Tacos in Pilsen" is in Chicago for whoever lives there: the list of towns now has 6,007 neighborhoods that are called like a town elsewhere.
- It is called after the town where most of it was, after the state or the country when that was in many towns, and after the year: "Duluth 2018", "Japan 2019". The month comes along when there are two of a name.
- It is offered once it is over: on the start page for two weeks, on the page with your tags, and after an import that brought some in. All of them are on a page of their own, where you can give each another name, leave entries out, say that it was no trip, or tag them all in one go. Every answer can be taken back.
- Nothing is kept of a trip but its tag, and for each of its days that you gave an answer. That is in an export too. What you never answer is worked out anew each time, a quarter of a second for twelve years.
- A trip you have a tag for already is not offered.
- The tag of a trip is left to you. "Drove up north again" is another trip, so the assistant does not put "Up north" on it, and the model does not see such tags at all, or many years of them would crowd out your others. The page of the tag says so, and there you can change it.
- Notes of the last two weeks that may name a town are read again once, where nobody changed the entry.
- The real model read eight made-up stories, a few notes each. The five with a trip in them were found, the three without were left alone.
- Broken on purpose in 111 places, one at a time. The tests missed 27 of them at first, and now they notice each.

More photos of those days, built 2026-12-23. What was settled while building it:

- Under each day there is a line like "12 more photos of this day". It opens them, and the ones you tap go on the page. None is on it by itself.
- Days between two entries count too when the entries follow each other the way they do on a trip, with at most four days without one in between. A day that has no entry gets its place on the page once a photo of it is there.
- On the page a photo has its place in the day: before or after an entry, going by that entry's own photos, or by a note written that day. When nothing says when an entry was, the photos come after it.
- Photos that nothing is said about lie next to each other, whichever entry they belong to. So a page without words is an album and not a column of single pictures.
- They are the ones a day shows: your own, with nothing archived, hidden or thrown away, no screenshots, and none that a partner shares with you. Clips are left out too, since a page has only photos.
- They are asked for apart from the rest. When Immich does not answer it says so, what you picked before stays on the page, and everything else works.
- Days in a row are one question to Immich. In 12 stretches of two weeks, a real one with made-up photos gave the same as asking day by day.
- It was broken on purpose in 26 places, one at a time. The tests missed two of them at first and notice each now.
- Not built: picking good ones for you. Immich knows your favorites, and those could come first.

### Phase 7: optional releases

Each is separate and has its own check.

| Release | Done when |
|---|---|
| Jellyfin | Something watched tonight appears in tomorrow's day draft |
| Audiobookshelf | A finished audiobook appears in the day draft |
| Phone gallery as a photo source | The day draft shows the day's photos with Immich disconnected |
| Continuous location from a tracker app | A day with no photos or notes still shows its stops |
| iPhone | The phase 1 capture test passes on an iPhone |
| A reminder ahead of a birthday or a holiday. Built | A week before someone's birthday the phone says so, and leads to their page and to the lists they are on. A week before a holiday it says what you did on the last one |
| Public access and sign-up | A security review is done first; an invited person logs in and sees only their own records |
| Gmail | A reservation email becomes a signal on the right day |

Birthdays coming up, built 2026-12-23. What was settled while building it:

- The start page shows the birthdays of the next two weeks, with how old they turn when the year is known. Without any there is nothing to see.
- The phone says so a week before and again on the day, at nine in the morning. It is off until you switch it on, which the start page offers next to the first birthday that is coming up.
- The reminders are scheduled on the phone itself, 90 days ahead, and worked out again whenever the start page opens. So they come without a connection and without the server.
- It is one reminder a day at most, about everyone. Android puts two from one app into a bundle, and a tap on that opens nobody's page. A tap on a reminder about one person opens their page, on one about several the start page with all of them.
- Their page says when it is and has what your lists say about them: "Blanket for Mom" on any list, or a whole list called "Gift ideas for Mom". A first name is enough as long as nobody else goes by it. What you gave them before is there too, because gifts are entries with a tag.
- Android may take up to an hour to show a reminder that is not marked as urgent, and marking it needs a permission of its own. For a birthday that does not matter.
- Tried on an emulated phone by moving its clock: both kinds came with the app closed, and every tap led to the right page. The evening reminder and quick add now share the code and were tried again.
- Broken on purpose in 45 places, one at a time. The tests missed two at first and notice each now.

Birthdays out of your notes, built 2026-12-23. What was settled while building it:

- "Mom's birthday is March 14" puts it on Mom's page at once. The day of the note shows what was written down, with "Take it off" next to it. Taken off, it stays off, however often the note is read.
- It is read by rules alone, no model. They know "the 14th of March", "on Halloween", "a week from Saturday", "turns 40 on Friday", "my sister's", and lists like "Birthdays: Mom 3/14, Dad 6/2". How old somebody turns gives the year.
- Only what is said outright goes on a page. "I think it's in May" does not, nor does a question, nor a birthday in a film.
- A birthday dinner says that there is a birthday, not when. Then the assistant asks "When is Dana's birthday?", with the days it could be to pick from, or to type. That is asked once a person, ever.
- It asks as well when the page says another day, when there are two Sams, and when somebody is not in the log yet. Nobody is added to the log because of a birthday without a yes. Your boss's or the neighbor's is left alone.
- "Dana's birthday on Saturday" can be the day of the party, so that is asked about too. So is "her birthday is Friday" when the note tells of two people it could be, or also of somebody without a name.
- A note that only says when a birthday is is not about that day. The model took it for one all the same: people were "there" who were only spoken of, and it called the note a party. So that part of a note is taken out before the model reads the rest. Your words in the entry stay as they are.
- A note of the last two weeks that speaks of a birthday is read once more.
- Two others wrote sixty notes each, with what is right for them. Neither had seen the rules, though the second had read the few lines on birthdays in `CLAUDE.md`. Of the first sixty, 41 were read right, and one birthday was put down that was wrong. After the fixes, 42 of the second sixty were read right, and none was put down wrongly. Both sets do better by now, 57 and 52, but they are no longer unseen, so 42 is the honest number for new notes. Where it goes wrong it misses one or asks, and the most common reason was somebody who is not in the log yet.
- With the real model, 25 of 27 made-up notes came out right, and the other two after a fix.
- Broken on purpose in 194 places, one at a time. The tests missed about 45 at first and notice each now.
- Not built: birthdays out of old notes that you paste, except from a list of them, and out of the phone's contacts.

Holidays, built 2026-12-24. What was settled while building it:

- They stand among the birthdays under "Coming up", two weeks ahead, with what you did on the last one: "Last year: Dinner at Grandma's · 2 more". A tap opens that day. The last one is the last your log has something of, however long ago, so it can say "In 2019".
- A holiday the log has nothing of is not shown. Everybody knows when Christmas is, and only what is in your log is worth saying. A book you finished that day, with nobody, does not count as something you did on it, unless it has the tag "holiday".
- The phone says so a week ahead, with the same words, and not on the day itself. It is the same switch as for birthdays, and still one reminder a day at most, about everything that is due.
- Which days they are is worked out by rule, for any year: the twelve that people in the United States do something on, from Valentine's Day to New Year's Eve. The 24th belongs to Christmas, New Year's Day to New Year's Eve, and the weekend to Memorial Day and Labor Day.
- Questions go by the same list. "What did we do on Easter?" and "Where did we eat on Mother's Day?" could not be answered before, since the model was only told when four of them are.
- With the real model, 240 of 241 made-up questions came out right, three of them new and about holidays, and the last one after a fix: "Memorial Day" is no memorial to search for.
- Broken on purpose in 44 more places, one at a time. The tests missed three at first and notice each now. Easter was held against a second way of working it out, for six hundred years.

## 11. Check first

Small tests to run before or at the start of the phase that depends on them.

| Test | Why | Phase |
|---|---|---|
| Three-button widget opening the app from cold on the actual phone. Built with `react-native-android-widget` on Expo SDK 58: Expo's own Android widgets exist only in the pre-release SDK 59 | A widget is the first capture path | 0 |
| Tailscale Serve next to Caddy, which already holds port 443. Settled: Serve uses port 8443 | Two services cannot share a port | 0 |
| Delivery of the login email | Needs an email-sending service | 0 |
| Queued notes syncing with the app closed | Samsung's battery management can delay or stop background work | 1 |
| Typing a long entry in the browser build. Settled: the title and the text are ordinary browser text boxes with spellcheck on, the text box grows with what is typed, and closing the tab mid-entry asks first. Dictation was not tried; it types into ordinary text boxes | Confirms spellcheck and dictation behave in real browser fields | 2 |
| The Google account exposes the secret calendar address | Administrators can turn it off | 2 |
| Read-only Immich key: photos for a date range with time and GPS, people per photo, thumbnail fetch | The interface changed in v3 | 2 |
| Local model against a cloud model on five real days | Decides the default provider | 2 |

## 12. Deferred

- Gmail.
- Offline browsing with two-way sync.
- Continuous background location.
- Photo sources other than Immich.
- iPhone build and store distribution.
- Sign-up, billing and anything else multi-user beyond ownership and login.
- Navidrome and Calibre-web.

## 13. Backups and privacy

Backups:

- Nightly: the database, the uploads, and the key that encrypts stored credentials. Keep the key apart from the data it protects.
- The backup disk is in the same machine, so add an encrypted off-site copy. This data cannot be recreated.
- Restore onto a clean instance in phase 0 and again before retiring old notes in phase 5. Each time, open a transcript, play a voice note and open a linked Immich photo.
- Immich's originals need their own backup; this app only points at them.
- The export file is a portable copy, not the backup.
- Shared pages are left out of the backups on purpose, so that none you took down comes back with one. What you chose for each is in the database, so it can be shared again.

Privacy:

- The desktop page is public. Nothing behind it can be read without logging in, sign-up is off, and login attempts are limited (see Reachability).
- Connector credentials and the calendar feed address are encrypted and kept out of logs. The Immich key is read-only.
- Routine places are never sent to an outside lookup.
- Journal text goes to whichever model provider is selected.
- Nothing can be read without a login except the pages you share.

## 14. Costs

| Item | Cost |
|---|---|
| Android install by file | Free |
| Play Store, when wanted | One-time $25 registration fee |
| iPhone build, later | Apple developer account, $99 a year |
| Server and domain | Already owned |
| Login email | Small free tiers are common; pick one in phase 0 |
| Models | Free on the local GPU or a free tier. Paid, as a rough estimate at about 50,000 tokens in and 5,000 to 15,000 out per day: $5 to $15 a month on `claude-opus-5-6`, about half that on `claude-sonnet-5-6`, under $1 on `claude-haiku-5-5` |
| Off-site backup | Cents to about a dollar a month; photos stay in Immich, so the data is small |
| Place suggestions, optional | An open dataset is free. Google is free within 5,000 requests a month, then $32 per 1,000 |
| Open Library, TVmaze | Free, without a key |

## 15. Sources checked on 2026-12-21

- [Expo widgets module](https://docs.expo.dev/versions/latest/sdk/widgets/)
- [react-native-android-widget](https://saleksovski.github.io/react-native-android-widget)
- [Tailscale Serve](https://tailscale.com/kb/1312/serve)
- [Google Maps Platform pricing](https://developers.google.com/maps/billing-and-pricing/pricing)
- [Google Places API policies](https://developers.google.com/maps/documentation/places/web-service/policies)
- [Foursquare open places](https://docs.foursquare.com/data-products/docs/fsq-places-open-source)
- [Overture places guide](https://docs.overturemaps.org/guides/places)
- [Google Photos API changes](https://developers.googleblog.com/en/google-photos-picker-api-launch-and-library-api-updates/)
- [Google Maps Timeline on device](https://support.google.com/maps/answer/14169818)
- What the files of a Timeline look like, by people who read them: [Dawarich](https://dawarich.app/blog/whats-inside-your-google-timeline-export/), [Location History Format](https://github.com/CarlosBergillos/LocationHistoryFormat), read 2026-12-23
- [Gemini API terms](https://ai.google.dev/terms)
- [Immich API key permissions](https://immich.app/docs/api/get-api-key)
- [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), fetched 2026-12-23
- [Open Library APIs](https://openlibrary.org/developers/api) and [covers](https://openlibrary.org/dev/docs/api/covers), checked 2026-12-22
- [TVmaze API](https://www.tvmaze.com/api), checked 2026-12-22
- [TMDB API terms of use](https://www.themoviedb.org/api-terms-of-use), checked 2026-12-22
