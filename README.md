# <img src="apps/mobile/assets/images/flower.svg" alt="" width="42" height="42"> Forget Me Not

A personal life log that you host yourself. During the day you jot quick notes on your phone: a line of text, a photo, a voice note. Each one is in your log right away, and the app works out the rest: who you saw, where you went, what you ate, and what you watched and read.

It is meant to answer two questions at any time:

- When did I last see Grandma?
- Where have I eaten, what did I have, and how does it rank against everything else?

It is named after the small blue flower, which says what it is for. Until 2026-12-24 it was called Clio, after the Muse of history, and a few things behind the scenes keep that name because another one would break them.

## Progress

Last updated 2026-12-24. Phases 0 to 6 are built and running on the server, and the owner started using it on 2026-12-22. The first real notes changed the plan: the evening review is gone, a note is an entry right away, and the rest is worked out for you, tags and gifts included. All of that is built now, and so are the ways to bring in old records: books, lists, notes, years of photos and Google Timeline. Long notes that drift from one thing to the next are read much better since 2026-12-24, and short ones no longer overlook whoever they only name in passing. The run each night also takes who was there and where from the day's photos and the calendar, once those are connected. A photo you add to a note helps with that too: it is found again in Immich and shown once. A screenshot of a chat or a booking goes on the note that is about the same thing. A tag you say the purpose of finds the older entries it fits as well, for one yes. Trips are found by themselves, from photos, a Timeline or just your words, and a tap puts a tag on all of one. What has a tag can be shared as a page with a link, with more photos of those days when you want them. The pages have a public address of their own since the evening of 2026-12-23. The extras have begun: birthdays and holidays that are coming up are on the start page, a holiday with what you did on the last one, and the phone can say so a week ahead. Birthdays are picked up from your notes.

Since 2026-12-24 it has a new name, the flower as its logo, and a new look in the browser and on Android: a journal page to write on, with search, lists and tags one tap away, and a light and a dark side. The nine mistakes that another model found in a review went out with it, corrected, and are [listed below](#progress-review). Whoever takes over, a person or a model, starts with [Picking this up](#picking-this-up).

| Phase | Status | Still open |
|---|---|---|
| 0. Foundations: server, login, backups | Built | |
| 1. Quick capture: notes, photos and voice from the phone | Built | Checked on an emulated phone, not yet on a real one |
| 2. From notes to entries: the assistant, photos, calendar | Built | A week of real days, with photos and the calendar connected. Comparing the local model with a stronger one, which waits for a key |
| 3. Browse and search: pages, questions, covers | Built | Posters for films. Their year and director are looked up already |
| 4. Lists and rankings | Built | |
| 5. Bringing in old records | Built | The owner's own old notes, photos and Timeline |
| 6. Sharing trips and albums | Built | |
| 7. Extras: birthdays, iPhone, Jellyfin, Audiobookshelf and others | Birthdays and holidays are built | Optional, one at a time |

Being worked on, in this order:

- [ ] Taking photos off a day that have nothing to do with it, with a way back. They stay in Immich. Half built
- [ ] The owner's own entries as test cases: before an update goes out, every note is read again on a private copy and checked for who, where, what and tags, and then searched the way one would. That copy is never in this repository
- [ ] Moving something from one list to another in one tap
- [ ] What testers found on 2026-12-24: sharing into the Android app and its widget after Android has closed the app, and places where words you typed can get lost

What the first real day asked for, in this order:

- [x] Notes are read better: whole paragraphs, your own words kept, no strangers from books and films, nobody "seen" who only came up in a plan or a memory, "4 stars" understood, fewer needless questions
- [x] Long notes, the kind with a whole day in them: who and what is named in passing is found too, and whoever only wrote or was only talked about was not there. On notes that others made up, nine of ten things are found now, where it was not quite eight
- [x] Short notes too: "got the bus home w kit" says that you saw Kit, and a cat, a dog or the name of a restaurant is nobody. On 80 made-up notes, 55 of the 59 people who were there are found, where it was 45. The rules were made with those notes at hand, so new ones will come out a little worse
- [x] A note is an entry right away and gets filled in by itself. No inbox, no day to finish, and any earlier day can be added to
- [x] What is not clear waits as questions on one page, from all days
- [x] A run each night: notes about one thing become one entry, which can be taken apart again, and the rest of the day answers questions like "Which Sam?" first
- [x] Who was there and where from the day's photos and the calendar, in the run each night, with a question where it could be and need not be
- [x] Tags worked out from your notes, with no # needed, and one tap to take a wrong one off
- [x] Making a new list by saying so, and plain words on a list, like milk or a passport
- [x] Tags with details, like who a gift is from and who it is for, and lists that fill themselves from a tag. Gifts work this way
- [x] Those details filled in from your notes: "Got Mom a blanket for Christmas" is from you, to Mom, for Christmas, with nothing to fill in
- [x] Several presents in one note, each on a line of its own with who gave it to whom, and presents noticed more often in the first place. Whoever is only on a list of who gets what does not count as somebody you met that day
- [x] Starting such a list and adding to it by saying so: "make a list of all my gifts", "add a blanket for Mom to my gifts list"
- [x] A page with all your tags. Say what one is for in your own words and that is what counts, give it another name, leave it to yourself, or delete it
- [x] A new tag for what was logged before it, too: your older entries are looked through, and the ones it fits are shown together, for one yes
- [x] Questions about them, like "What did I give Mom last year?" or "How much was the last oil change?"
- [x] Tags and their details in imports and exports, so nothing about a gift is lost on the way out or back in
- [x] Tags for old notes that you paste, with their details, so an old gift is a gift too
- [x] Everybody a note names is on its entry, also people who only come up, and authors and actors. With only a first name the app makes its best guess and asks in the review of the day whether that is right. Coming up in a note never counts as having seen somebody. Of 156 people in notes that somebody else made up, 147 were found. Notes from before get this by themselves
- [x] Screenshots find their note. When you write that Omar is lending you his tent, the chat where he offered it is on that entry the next morning. It goes by the text that Immich has read in the picture, asks when it is not sure, and keeps none of that text. On days that others made up it finds or asks about six of ten. Now and then it puts one where it does not belong, and you take it off again
- [x] A new name, Forget Me Not, with the flower as its logo: in the browser, on Android, in its mails, and in its address. The old addresses lead there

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
- [x] Trips that are found by themselves, from the days away from home, each offered with a name. For that a note now also says which town you were in: "Flew to Denver" is Denver
- [x] More photos of those days from Immich, besides the ones the entries have, to pick from while you make a page

Phase 7, one extra at a time:

- [x] Birthdays coming up: on the start page, on the phone a week ahead and on the day, and on the person's page with what your lists say about them
- [x] Birthdays picked up from your notes: "Mom's birthday is March 14" is on Mom's page, and after a birthday dinner you are asked when it is, once
- [x] Holidays, with what you did on the last one, on the start page and on the phone a week ahead

<a id="progress-review"></a>What the review of 2026-12-24 found, all corrected the same day:

- [x] A note written on a phone without a connection goes to whoever wrote it, and to nobody else who logs in there in the meantime
- [x] Once you delete an entry or change its words, nothing of what it said is sent to a model any more, also when it was just being read
- [x] What you see before you share is what goes up. When your log changed while you were choosing, you see the new page first
- [x] Whom a page names is said before it goes up, also when the name is part of a place, like "Robin's cabin"
- [x] An import leaves nothing out because the same person comes up on the same day. Where something may be in your log already, it shows both and asks
- [x] Thirty photos at once, or a very long text, become several notes, where they used to be one that was never sent
- [x] Two of your places next door to each other: a Timeline asks which one it was, and no longer takes the first by name
- [x] A day whose photos or calendar could not be reached is looked at again until they can, also when it was long ago
- [x] Two photos with exactly the same size are told apart by when they were taken, or left alone

The review also asked for clearer words about keys and credit. When a key is wrong, its credit is used up or the model cannot be reached, the app now says so and what to do, and the notes wait.

Waiting on the owner:

- Putting the app on the phone, and trying it and its widget there. Since the new name it is an app of its own to Android, so one called Clio can be deleted
- Connecting the calendar, then a week of real days. Immich is connected since 2026-12-24
- Bringing in old lists and old notes. The Goodreads library is in
- Exporting the Timeline from their phone and picking the file on the Import page, which says how. No real one has been tried yet
- Saying whether films should have posters too. That takes a free key from a film catalog
- An Anthropic key. The owner wants to use a stronger model than the local one. Setting the key is all it takes, see step 5 under [Host it yourself](#host-it-yourself), and [Picking this up](#picking-this-up) says what to try first

[PLAN.md](PLAN.md) is the full plan: scope, vocabulary, data model and what each phase must prove before it counts as done.

## What works today

During the day:

- Write on the Journal page or expand the writing area for a longer entry. Unfinished words stay on this device until you save or log out. You can read a whole entry right in the search results.
- Journal, Search, Lists and Tags are in the sidebar on a computer and along the bottom on a phone. The sun or moon on the Journal page switches between light and dark on this device.
- Quick capture on Android: a typed note, a photo or a voice note, from the app, a home screen widget, a quick-add notification, or the share button of another app
- Voice notes turned into text on your own machine
- Every note is an entry in your log at once, in your own words. A moment later who, where, what and how you liked it are filled in, and the entry says so. One tap says it is right, another goes back to just your words
- "Drove up to Duluth" knows the town you were in, and "Mom is still in Tucson" knows that you were not
- Whoever a note only names in passing is found too, and it matters how: "got the bus home w kit" says that you saw Kit, "Dinner alone tonight, Kit is still in Denver" that you did not, and "texted Kit" is a message
- Everybody else a note names is on its entry as "mentioned": the author of the book, somebody in a plan, whoever the present is for. Each has a page that says how often they came up, apart from when you last saw them
- With only a first name, the app puts whoever it most likely is on the entry and asks you later: "Is "Sam" Sam Okafor?" About somebody new it asks once who that is, and "Mirela Sands, my old roommate" is a good answer
- A long note about a whole day becomes an entry for each main thing in it, with your own sentences shared out among them. It takes about fifteen seconds
- Tags come from what a note says: "Got Mom a blanket" is a gift and "Oil change, $60" is about the car, with no # to type. The ones you use yourself come first, a plain dinner gets none, and one tap takes a wrong one off for good
- A tag of your own, by saying what it is for: "dreams I had at night", or "presents I gave, not the ones I got". The app goes by that from then on, and shows you the older entries it fits, to put it on all of them with one tap. A tag for things about space finds "Watched Gravity" as well. Any tag can also be left to you alone

At night, when the day is over:

- Notes about the same thing become one entry: "At Joe's with Dana", "short rib is unreal" and "Dana paid" are one dinner. Every word is kept, and one tap takes it apart again
- What the rest of the day makes clear is not asked about
- "Dinner was so good" gets its photos, whoever is in them and the restaurant they were taken at. One photo on the note is enough to find the others from that dinner. "The concert was loud" gets the place from your calendar. The entry says where it has that from, one tap takes it off again, and where that is not clear you are asked, with the photos next to the question
- A screenshot goes on the entry that is about the same thing: a chat, a booking, a recipe. Whoever you were writing with does not count as seen because of it

Any day, whenever you like:

- A page per day with one box to write in, for today and for any earlier day. There is nothing to finish, and nothing counts the days you did not look at
- Questions about what was not clear, like whether "Sam" is Sam Okafor or who was at dinner, on the day and together on a page of their own. The entry is in the log either way, and any question can be skipped
- The day's photos from your own [Immich](https://immich.app), grouped by where and when you took them, each group one tap from an entry. A place you saved is suggested the next time you are near it, and people Immich recognizes are matched to your log once. The day's screenshots are in a group of their own
- What was in your calendar that day, next to your entries. An event is only what was planned: it becomes part of the log when you make an entry of it
- An evening reminder on the phone, if you want one
- Birthdays from what you write. "Mom's birthday is March 14" or "Dana turned 40 today" goes on their page, and one tap takes it off again. After "Dana's birthday dinner" you are asked when it is
- Birthdays of the next two weeks on the start page. The phone reminds you a week ahead and on the day, if you want it to, and a tap opens that person's page: how old they turn, what is on your lists for them, and what you gave them before
- Holidays the same way, from Valentine's Day to New Year's Eve, each with what you did on the last one: "Thanksgiving in 10 days. Last year: Dinner at Grandma's". A tap opens that day. A holiday your log has nothing of is left out

Looking back:

- A page per person, place, dish, book and film, with the last time and everything logged about it
- The whole log by month, narrowed down by kind, by tag and by days, written like "Nov 3 to 14, 2018", and searched by any word in it. Typing a name shows when you last saw them, were there or had it, and how you liked it
- Trips that are found by themselves: days away from home that follow each other, out of your photos, your Timeline, or nothing but your words. "Flew to Denver" on Friday and "flew home" on Sunday are enough. Once you are back it offers a name, like "Denver 2026", and one tap puts that tag on everything of those days. You can give it another name, leave something out, or say that it was no trip
- Picking several entries, a whole month or everything a search finds, and putting one tag on all of them. That is how you make a trip or an album yourself. One tap takes it back
- Questions in plain language: "When did I last see Grandma?", "What did I eat at Joe's?", "What's on my reading list that Sam recommended?" The answer always comes from your log and your lists, with what it rests on
- Questions about what a tag says more about: "What did I give Mom last year?", "Who gave me the teapot?", "How much was the last oil change?" This works for tags and details of your own too
- What happened on this day in earlier years
- Looking up a book in [Open Library](https://openlibrary.org) or a show in [TVmaze](https://www.tvmaze.com), for its author, year and cover, and a film in [Wikipedia](https://www.wikipedia.org), for its director and year

Lists:

- Lists of anything: films to see, books to read, restaurants to try, things to pack, favorites in order. Nothing on a list has to be in the log yet. When an entry says you watched the film, it offers to tick it off. A list can be searched and narrowed down, by city or by who suggested it
- Saying "add Dune to my watch list" or "Sam says I should read Babel" in a note, and it is on that list. "Had lunch with Sam and put Dune on my watch list" does both, and "add milk to the grocery list and Dune to my watch list" goes on two
- A new list by saying so: "Start a list of ramen places to try: Kasama, Wasabi", or "add milk and eggs to the shopping list" when there is none yet. In any note, or in the box on the Lists page. It is there at once, and one tap takes it back
- Tags that say more. A gift has what it is, who it is from, who it is for and the occasion, and a concert has who played. They are taken from your note, and what it does not say stays empty. "I gave Mom a scarf, she gave me a cookbook, and Dad got socks from Nora" is three presents, each with its own giver. Which details a tag has is up to you, for any tag
- Lists that fill themselves from a tag. Whatever is a gift is on your list of gifts, and it narrows down to Mom, to Christmas or to a year. Say "make a list of all my gifts" and it is there with everything on it. "Add a blanket for Mom to my gifts list" is a gift of today, with no form to fill in
- Favorites in order. Say how somewhere new was, answer "which was better?" up to three times, and it has its place. When you go back, it asks whether that still holds

Old records:

- Bringing in your Goodreads library: books, when you read them, your stars and reviews, and your shelves as lists. A book without a date counts as read all the same, and you can put in the year later. You see what would come in first, a book you already have is not added twice, what may be in your log already is shown next to it for you to say, and an import can be undone. Any other source can be written in [one plain format](PLAN.md#7-backfill-format)
- Pasting lists out of your old notes, headings, check marks, ratings and all: books to read, favorite restaurants, birthdays. You see how each line was read and can put it right before it is saved
- Pasting old notes with dates, like "5/12/19 - dinner w/ Sam at Joe's, short rib was amazing". The assistant works out who, where and what, and the tags: "xmas: gave Omar a kettle" goes on your list of gifts. Your own words stay as they are. You see each next to what it made of it, and a name you correct is right everywhere
- Your years of photos in Immich, looked through for who you were with and which towns you were in. You pick who and what counts, and every such day from before your log begins becomes an entry with its photos: "Chicago, with Grandma". Being at home does not count, and the app works out where that was and when you moved
- Old photos to write about, one group after the other: first the albums you made in Immich, then trips, then evenings with people. You see the photos with who, where and when, type or say a few words, and that day has an entry in your words with the photos on it. "I remember this one, Marcus drove us" puts Marcus there. A group can wait for later or be skipped, and you can stop whenever you like
- Your Google Timeline, from the file your phone exports: trips, days at the places in your log, and places you kept going back to. The file has no names for those, so you give them one: "39 days, mostly on Sundays, from about noon" is Mom's house, and every one of these days is an entry there. The file is read in your browser, and only where you stayed and when goes to your server
- Downloading everything as one zip file: your whole log as plain text, with the photos and recordings of your quick notes. Imported again, it makes the same log on another server, or brings back what you deleted by mistake

Sharing, once the server has an address for it:

- A page out of everything with a tag, like a trip, out of some days, out of entries you picked, or out of what happened on this day years ago. It has a link to send, and whoever gets it needs no login and no app
- It starts with dates, towns and photos, and nothing you wrote. Your own words come along where you say so, and it tells you whom the page names before anybody else sees it
- More of your photos of those days, picked out of Immich, also from a day you wrote nothing about. Each has its place in the day, before or after what you wrote
- What you see before sharing is the page itself. If your log changes while you are choosing, you see the new page before anything goes up. Once it is up it stays that way until you share it again, whatever happens to your log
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
- With no connection, notes wait on the phone and go out later, in the background. You can read them there, and delete one before it is sent.
- A waiting note belongs to whoever was logged in when it was written. When somebody else logs in on that phone, it stays where it is, out of sight, until its writer is back. One that was written while nobody was logged in asks whose it is.
- What is more than one note can hold, like thirty photos or twenty pages of text, becomes several, and the app says so before you save.

## How it is built

| Folder | What |
|---|---|
| `packages/schema` | Record definitions shared by the server and the app (Zod). TypeScript source, no build step |
| `apps/server` | The API: Hono on Node 24, Drizzle on Postgres with pgvector, Better Auth |
| `apps/mobile` | One Expo app (SDK 58, Expo Router) for Android, later iPhone, and the browser |
| `deploy` | Dockerfile, Compose stack, backup and restore-test scripts |
| `scripts` | Deploy, Android build and install, a throwaway server to try the app with, and checks that click through it in a browser |
| `fixtures` | A small sample in the import file format |

The assistant is optional and off until you give the server a model. That can be a model on the server's own graphics card (`deploy/compose.model.yaml` runs one with [llama.cpp](https://github.com/ggml-org/llama.cpp)), an Anthropic API key for Claude, or the address of any other service with an OpenAI-style API. Without one, notes stay the way you wrote them.

It reads one note at a time and fills in a small form: who, where, what. It never writes your log. The text of an entry is always your own words, and fixed rules hold every name against them, so a person or place you did not mention is left out. Rules also match the names to your log: one clear match is linked, several make a question, and a new one gets a page. An entry you changed is never written over.

A question about the log works the other way round from a chatbot. The model never answers it: it only says what to look for, and the database finds that in your log. The page shows how the question was understood, so a wrong reading is easy to spot. The model sees the question and the names in it, not the log.

The local model runs entirely on the graphics card or not at all: when the card is full it waits its turn instead of falling back to the processor. The default, Google's Gemma 4 E4B, takes a bit over 5 GB of the card while in use. It reads a short note in about four seconds, tags included, a long one in about fifteen, and a question in about one, and it lets go of the card after five idle minutes.

Photos stay in Immich. The server reads a day's photos when you open the day, with a key that can only look, and an entry keeps a pointer to the ones it was made from. The key is stored encrypted with a secret that is not in the database.

A chat on a screenshot has the words of other people in it. So what is written there is only held against your notes, by fixed rules on your own server, while a day is gone over. It is kept nowhere and sent to no model, and a screenshot is never on a page you share.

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

pnpm --filter @forget-me-not/server user:create you@example.com "Your name"
pnpm --filter @forget-me-not/server fixture:load fixtures/sample.jsonl --email you@example.com
pnpm --filter @forget-me-not/mobile web        # browser app on http://localhost:8081
```

Until `SMTP_URL` is set, login codes are printed to the server's log instead of emailed. Without `TRANSCRIBE_URL`, recordings are kept and wait for a speech service. Without `ANTHROPIC_API_KEY` or `MODEL_URL`, notes stay the way you write them. Without `IMMICH_URL`, days have no photos next to them. Without `SHARE_URL`, nothing can be shared; `.env.example` has a line to try it with.

```bash
pnpm typecheck
pnpm test                            # the server tests need the local Postgres running
pnpm --filter @forget-me-not/server model:try MODEL_URL=... MODEL_NAME=...    # score a model on made-up days
```

## Host it yourself

`deploy/compose.yaml` runs four containers: Postgres, the server (which also serves the browser app), the speech service, and a nightly backup. The speech service expects an NVIDIA graphics card.

1. On the server, run `deploy/server-init.sh` once with `BASE_URL`, `DATA_DIR` and `BACKUP_DIR` set. It writes a `.env` with fresh secrets and creates the data folders. (The first `scripts/deploy.sh` run puts the script there.)
2. From your computer, `scripts/deploy.sh` copies the code over SSH and restarts the stack. It uses the SSH host `media-server` unless `LOG_HOST` says otherwise.
3. Make your account: `docker compose exec app node dist/cli/create-user.js you@example.com "Your name"`.
4. `scripts/android-install.sh` builds the Android app and installs it on a connected phone.
5. To have your notes filled in, pick one:
   - A model on the server's graphics card. Add `compose.model.yaml` to `COMPOSE_FILE` in `.env` and set `MODEL_URL=http://model:8080/v1` and `MODEL_NAME=gemma-4-e4b`, then `docker compose up -d`. The first start downloads 5 GB.
   - Claude. `python3 set-secret.py ANTHROPIC_API_KEY < file-with-the-key`, then `docker compose up -d app`. The key is read from the file, so it never shows in a command line. From then on Claude reads everything, also when `MODEL_URL` and `MODEL_NAME` still name a model of your own. It is `claude-opus-5-6` unless `MODEL_NAME` names another Claude model. That one needs an account where Anthropic keeps requests for 30 days, which is the usual setting. `python3 set-setting.py MODEL_PROVIDER=openai` goes back to your own model and keeps the key. A key needs credit on its account. While there is none, notes wait, and the app and the server's log say so.

   The start of the app's log says which model fills notes in. `docker compose exec app node dist/cli/try-model.js --who` runs made-up notes through whichever model is set up and counts what it got right, without touching anybody's log. There are more sets like that one, see [Picking this up](#picking-this-up).

6. To share pages, give them a public name of their own that leads to nothing else, such as `share.example.com`. Add `compose.proxy.yaml` and `compose.shares.yaml` to `COMPOSE_FILE`, set `SHARE_URL=https://share.example.com`, have your reverse proxy forward that name to `clio-shares:8080`, then `docker compose up -d`. A page's address is all that keeps it private, so if the proxy writes a log, leave the first part of the path out of it. Without `SHARE_URL` the app does not offer to share.

The server publishes no port to the internet by itself. Put it behind something that gives it HTTPS: a tailnet (Tailscale Serve), a reverse proxy, or both. `deploy/compose.proxy.yaml` joins the server to a reverse proxy's Docker network.

If you make the login page public, these are what guard it:

- Sign-up is off. Only accounts you created can log in, and login mail is never sent to an address without an account.
- One caller gets five code requests and ten guesses in five minutes. One inbox gets five login mails in fifteen minutes, and there is no code to guess at that was not mailed. A code stops working after three wrong guesses.
- Uploaded files are never served as web pages.

## Picking this up

For whoever works on this next, a person or a model. `main` is what runs on the server, and nothing in it is half done.

**Read in this order**

1. This page, for what the app does and how far it is.
2. [CLAUDE.md](CLAUDE.md), for commands and conventions. It is long, and nearly every line was written after a mistake, so read the ones about a part before changing it.
3. [PLAN.md](PLAN.md), for scope and vocabulary, and the section of the phase you work on. It also says what was tried and dropped, and what was left out on purpose.

Two small files with settings are not in the repository: `.env`, and `apps/mobile/.env.production.local` with the address of the server, which the phone app gets when it is built. Each has a `.env.example` next to it.

**How a note is read**, since most of the refining happens there: the model fills in small forms, rules hold every answer against the note's own words, and what is left is saved like an entry of the owner's. All of it is in `apps/server/src/assist`. `fill.ts` takes one note after the other, `oldNote.ts` reads it (a short one in `readParts`, a long one in `readLong`), and `tagParts.ts` adds the tags with their details. What the model is asked stands next to the rules for its answer.

**Checking a change**

```bash
pnpm db:dev                               # the server tests need it
pnpm typecheck && pnpm test               # about 3,500 tests, half a minute
pnpm --filter @forget-me-not/mobile build:web      # the browser app, when the app changed
scripts/e2e/check.py                      # clicks through all of it in Chrome, on throwaway servers: two and a half minutes
pnpm --filter @forget-me-not/server model:try --who --show MODEL_URL=... MODEL_NAME=...    # or with ANTHROPIC_API_KEY set
```

- A rule gets its examples first, with what is right, and on both sides: what it should catch, and what only looks like it.
- A changed page or text needs its check in `scripts/e2e/checks`. What only the phone does is tried on the Android emulator, with `scripts/e2e/stack.sh` and `scripts/android-install.sh --e2e`.
- Whatever changes what the model is asked, or what is made of its answer, is held against the made-up notes before and after. Scores move by a few points from run to run. `--show` prints what was made of each note, and `--unseen` takes the ones kept apart while the rules were made.
- A gain on notes the rules were made with says little. What counts is new notes, written with their right answers by somebody who has not seen the rules, and tried once.

<details>
<summary>What the local model scores now, to hold another one against</summary>

| Made-up set | `model:try` | Right | With `--unseen` |
|---|---|---|---|
| Days told in one go | | 140 of 141 facts | |
| Parts of old notes | `--notes` | 144 of 150 | 68 of 70 |
| Short notes, who was there | `--who` | 72 of 80 | |
| Everybody a note names | `--named` | 43 of 45 | 28 of 54, with 147 of 156 people found |
| Whole notes of a day | `--long` | 16 of 16 | 13 of 14 |
| Notes with plans and memories in them | `--other-days` | 27 of 30 | 16 of 18 |
| Long notes that drift | `--rambling` | 419 of 456 facts in the last 110 | |
| Words about old photos | `--old-photos` | 23 of 24 | |
| Towns | `--towns` | 53 of 53 | 25 of 26 |
| Notes about one thing, joined | `--together` | 51 of 52 pairs, none wrongly | |
| Tags | `--tags` | 199 of 214 | 55 of 56 |
| Tags with a purpose in the owner's words | `--own-tags` | 31 of 35 | 29 of 36 |
| Older entries for a tag | `--older` | 118 of 126 | 28 of 30 |
| Old notes to tag | `--old-tags` | 204 of 207 | 113 of 121 |
| Details of tags | `--details` | 60 of 63 | 26 of 28 |
| Several presents in one note | `--each` | 34 of 35 | |
| Lists that fill themselves | `--filled` | 31 of 31 | 18 of 18 |
| Something for a list | `--lists` | 27 of 27 | 24 of 24 |
| A day and a list in one breath | `--both` | 28 of 28 | 25 of 26 |
| A new list | `--new-lists` | 39 of 41 | 28 of 28 |
| Questions | `--questions` | 63 of 63 | 177 of 178 |
| Questions with 480 books in the log | `--questions --library` | 107 of 109 | |
| Questions about tags and their details | `--tag-questions` | 71 of 72 | 28 of 30 |

</details>

**What is weak**

- Long notes that drift. In 40 that nobody had looked at, 163 of 181 things were found and 31 were made up, and 11 of the notes were right in every detail.
- Names in small letters that are words as well ("hope won best speaker").
- Somebody who was not there now and then counts as seen: "Kwame is in Rotterdam until Thursday", a cat that nothing in the note gives away, or a singer called by their first name.
- Whoever a note only names. In notes by somebody else nearly everybody was found, but about half of the notes had one thing wrong: a character from a show or a game taken for somebody you know, a pet, or one person under two names. The question in the review of the day is there for that.
- A nickname that is not short for the name, or one the app has never heard of, is somebody new until you say who that is.
- A present for "her" or from "them" stays without a name.
- What a note says about a list it was put on earlier: "got the milk" ticks nothing off.
- Screenshots. On 40 made-up days that nobody had looked at, 20 of the 62 that belong to an entry got there by themselves and 18 after a question. Of the 27 that were put on an entry, 6 did not belong there. The rules cannot tell that "shes dead" is about the coffee machine at work. One with no text in it, like a picture somebody sent you, is only asked about when it was taken right before you wrote.

**Never tried for real**

- Claude. The part that talks to Anthropic follows their documentation and has only met a stand-in.
- A Google Timeline exported from a real phone, and calendars from iCloud or Outlook.
- The app, its widget and its notifications on a real phone. All of it was tried on an emulated one.
- The owner's calendar in the run each night. Their photos and screenshots are part of it since 2026-12-24, and that is too short to say how well it does.

**What to do next**, in this order

1. Set the key and run the sets above with Claude, `--who` first. A short note is about four small requests with 1,800 tokens in and 180 out, a long one about twelve with 5,300 and 900, and Claude's thinking comes on top. Notes are asked about with the effort set to `low` (in `anthropic.ts`), so compare that with `medium`. Where Claude does worse than the local model, look first whether a rule took away what it had right: the rules were made for the mistakes of a small model, and a stronger one may need fewer of them, and fewer steps.
2. Decide who reads what. Either Claude reads every note, or the local model reads each right away and Claude goes over the week, which is the owner's idea. The second needs a setting for a second model, a list of what it changed, and a way back. [PLAN.md](PLAN.md#9-models) says what is there for it already.
3. A week of real days with photos and the calendar connected. It is the last check of phase 2, and shows what the made-up notes do not.
4. What the owner asks for after that. The list of what is left out so far is in [PLAN.md](PLAN.md#12-deferred).

**What stays the way it is**

- This repository is public. Nothing from the owner's log belongs in it: no names, words or numbers, and not the same story in other words either. Make examples up from scratch.
- On the server, try things in the test account. The real log is in daily use, and `scripts/deploy.sh` backs it up before every update.
- The model never writes the text of an entry and never answers a question by itself.
- When in doubt, something is left out or asked about. A wrong name in "when did I last see Grandma?" is worse than a missing one.

## Credits

Which town you were in is worked out with places from [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). `scripts/big-cities.py` and `scripts/towns.py` say how the lists were made from them. Books and their covers come from [Open Library](https://openlibrary.org), shows from [TVmaze](https://www.tvmaze.com), and films are found through [Wikipedia](https://www.wikipedia.org) and [Wikidata](https://www.wikidata.org).
