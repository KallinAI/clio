// A stand-in for a model service with an OpenAI-style API, for trying the assisted
// session without a key or a graphics card.
//   node fake-model.mjs <port>
// It does not understand anything. It looks for a few words in the narration and
// answers with fixed entries, so a check can count on what comes back:
//
//   "Joe's"            Dinner at Joe's with Grandma, short rib (and with Priya, if she is named)
//   "called Sam"       a call with Sam
//   "Alex"             coffee with Alex (how they met is left unsaid, so the app asks)
//   "Arrival"          watched the film Arrival, finished
//   "lunch"            asks "Who was the lunch with?"; once answered, proposes the lunch with that person
//   "walk"             a walk, with nobody and nowhere
//   "concert"          a concert, with nobody and nowhere (the stand-in calendar knows where)
//
// The dinner gets the first photos taken after 5 pm, the walk the first ones before that.
//
//   "MODEL DOWN"       answers 500
//   "MODEL GARBAGE"    answers with text that is not the shape asked for
//   "MODEL SLOW"       takes eight seconds
//
// GET /__status/401 has it turn everything down with that number from then on, as a service does whose key is
// wrong, 402 as one that wants to be paid, and /__status/200 has it answer again.
//
// Asked what goes on a list, it knows the titles in `titles` and the plain words in `plain` below, and that
// "Sam says" is a suggestion of Sam's. Asked about a new list, it takes what comes after "list of" or "list for"
// as its name, and what comes after a colon as what goes on it.
//
// Given a part of an old note, it finds whoever is named after "with" or "called", Joe's with the
// short rib, and a film after "watched". Anything else becomes an entry with nobody in it.
//
// Asked for everybody a note names, it also knows Mirela, whoever they may be, and Octavia Butler, who is
// famous. Everybody else is somebody the writer knows.
//
// Of a longer note it is asked for everything named in it, and says the same names. The main things of such a
// note are what its first sentence tells, and every other sentence that begins with "Then". You were together with
// everybody in it, unless they are named next to "tickets" or "years ago", and it never says how you liked something.
//
// Asked what a note says for the details of its tag, it knows presents: "Gave Dana a teapot for her birthday",
// "Dana gave me a scarf". Of other tags it says nothing. Asked whether tags of somebody's own fit, it looks for their
// names in the note. Asked what a note is about, it looks for the longer words of what a tag is for too.
//
// Asked which notes of a day are about the same thing, it takes "dinner", "Joe's" and "short rib" for one dinner.
//
// Asked a question about the log, it knows a few by heart (see `questions` below). For one about
// lists it finds the names it knows. Any other question gets a reading that looks for its words.
// Asked what a question about a tag is after, it knows presents ("What did I give Dana?", "Who gave me the
// scarf?"), and of other tags what comes after "the", and that "how much" is after the cost and "sit" after the seats.
// "MODEL DOWN" and the others work there too.
//
// An entry whose title is in a line under <already_saved> or <turned_down> is left out, so
// "Call with Sam" is not proposed again once "Phone call with Sam" is saved.
// GET /__seen gives back the requests so far, to check what the server sent.
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 8795);
const seen = [];
let status = 200;

const blank = { kind: null, workMedium: null, medium: null, reaction: null, progress: null, season: null, episodes: null };
const link = (role, name, extra = {}) => ({ role, name, ...blank, ...extra });
const entry = (title, links, extra = {}) => ({ title, body: null, tags: [], notes: [], photos: [], links, ...extra });

function section(text, tag, end = tag) {
  return new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${end}>`).exec(text)?.[1] ?? "";
}

/** The number of the first group of photos that starts between two hours of the day. */
function photosBetween(photos, from, to) {
  const found = [...photos.matchAll(/^(\d+)\. \[(\d\d):/gm)].find(([, , hour]) => Number(hour) >= from && Number(hour) < to);
  return found ? [Number(found[1])] : [];
}

function read(day) {
  const told = section(day, "narration");
  const notes = section(day, "quick_notes");
  const photos = section(day, "photos");
  const settled = `${section(day, "already_saved")}\n${section(day, "turned_down")}`.toLowerCase();
  const asked = section(day, "already_asked");
  const all = `${told}\n${notes}`;
  const entries = [];
  const questions = [];

  if (/Joe's/i.test(all)) {
    const fromNote = /^(\d+)\. .*Joe's/im.exec(notes);
    entries.push(
      entry(
        "Dinner at Joe's with Grandma",
        [
          link("at", "Joe's"),
          link("with", "Grandma", { medium: "in_person" }),
          link("ate", "short rib"),
          ...(/Priya/.test(all) ? [link("with", "Priya", { medium: "in_person" })] : []),
        ],
        { body: /Priya/.test(all) ? "Grandma brought her friend Priya." : null, notes: fromNote ? [Number(fromNote[1])] : [], photos: photosBetween(photos, 17, 24) },
      ),
    );
  }
  if (/called Sam/i.test(all)) entries.push(entry("Call with Sam", [link("with", "Sam", { medium: "call" })]));
  if (/\bAlex\b/.test(all)) entries.push(entry("Coffee with Alex", [link("with", "Alex")]));
  if (/Arrival/.test(all)) {
    entries.push(entry("Watched Arrival", [link("watched", "Arrival", { workMedium: "movie", progress: "finished" })]));
  }
  if (/\bwalk\b/i.test(all)) entries.push(entry("A walk", [], { body: "Went for a walk.", photos: photosBetween(photos, 0, 17) }));
  if (/\bconcert\b/i.test(all)) entries.push(entry("Concert", []));
  if (/\blunch\b/i.test(all)) {
    const answer = /Who was the lunch with\?\n\s+Answer: (.+)/.exec(asked)?.[1]?.trim();
    if (answer) entries.push(entry(`Lunch with ${answer}`, [link("with", answer, { medium: "in_person" })]));
    else if (!/Who was the lunch with\?/.test(asked)) questions.push({ text: "Who was the lunch with?", entry: null, choices: [] });
  }

  const isSettled = (title) => settled.split("\n").some((line) => line.startsWith("- ") && line.includes(title.toLowerCase()));
  const left = entries.filter((item) => !isSettled(item.title));
  return { outline: left.map((item) => item.title), entries: left, questions };
}

/** What it takes for something to put on a list when it is named: what it is, and which sort of work. */
const titles = [["Dune", "work", "movie"], ["Babel", "work", "book"], ["Medium Raw", "work", "book"], ["Catan", "work", "game"], ["Kasama", "place", null]];

/** Nothing for the log: things to buy or to pack. */
const plain = ["milk", "eggs", "coffee", "passport", "charger", "socks"].map((name) => [name, "other", null]);

function wanted(text) {
  const items = section(text, "lines").split("\n").flatMap((said, index) =>
    [...titles.filter(([name]) => said.includes(name)), ...plain.filter(([name]) => said.toLowerCase().split(/\W+/).includes(name))]
      .map(([name, kind, workMedium]) => ({ line: index + 1, name, list: null, kind, workMedium, suggestedBy: /(\p{Lu}\p{Ll}+) (says|recommended)/u.exec(said)?.[1] ?? null })),
  );
  return { items };
}

/** A new list: "a list of ramen places to try: Kasama, Wasabi", "a packing list for Austin: passport and charger". */
function newList(said) {
  const [, sort, about = "", its = ""] = /\blist\b/i.test(said) ? (/(?:\ba (?:new )?(?:(\w+) )?)?\blist (?:of|for|called) ([^:.\n]+)(?::\s*([^.\n]+))?/i.exec(said) ?? []) : [];
  const holds = [[/ramen|restaurants?|tacos?/i, "restaurants"], [/books?|reads?/i, "books"], [/films?|movies?/i, "films_and_shows"]].find(([word]) => word.test(about))?.[1] ?? "something_else";
  return { name: sort ? `${sort} for ${about.trim()}` : about.trim(), items: its.split(/,\s*(?:and\s+)?|\s+and\s+/).map((item) => item.trim()).filter(Boolean), holds };
}

/** A part of an old note, filled into the form the server asks for. */
function readNote(text) {
  const told = section(text, "note");
  const form = (title, some = {}) => ({ title, people: [], how: null, place: null, ate: [], drank: [], works: [], ...some });
  const [, who] = /\bwith (\p{Lu}\p{Ll}+)/u.exec(told) ?? [];
  const [, called] = /\bcalled (\p{Lu}\p{Ll}+)/iu.exec(told) ?? [];
  const [, film] = /\bwatched (\p{Lu}[\p{L}]+)/iu.exec(told) ?? [];
  const isAtJoes = /Joe's/.test(told);
  const out = isAtJoes || who ? [form(`${isAtJoes ? "Dinner at Joe's" : "Time"}${who ? ` with ${who}` : ""}`, { people: who ? [who] : [], how: who ? "in_person" : null, place: isAtJoes ? { name: "Joe's", reaction: null } : null, ate: /short rib/.test(told) ? [{ name: "Short rib", reaction: null }] : [] })] : [];
  if (out.length === 0 && /short rib/.test(told)) out.push(form("Short rib", { ate: [{ name: "Short rib", reaction: null }] }));
  if (called) out.push(form(`Call with ${called}`, { people: [called], how: "call" }));
  if (film) out.push(form(`Watched ${film}`, { works: [{ name: film, what: "movie", progress: null, reaction: null }] }));
  return { entries: out.length > 0 ? out : [form(told.split(/\s+/).slice(0, 4).join(" "))] };
}

/** People that only come up in a note. */
const comeUp = ["Octavia Butler", "Mirela"];

/** Who or where a note names, going by what it is asked for, as far as this knows any names. */
function namesIn(text, asked) {
  const { entries } = readNote(text);
  if (/every place/.test(asked)) return { names: entries.flatMap(({ place }) => (place ? [place.name] : [])) };
  const people = entries.flatMap(({ people }) => people);
  const isEverybody = /everyone famous/.test(asked);
  return { names: [...new Set([...people, ...(isEverybody ? comeUp.filter((name) => isIn(section(text, "note"), name)) : [])])] };
}

/** Who somebody in a note is. */
const whoTheyAre = (text) => ({ people: section(text, "names").split("\n").filter(Boolean).map((line, at) => ({ number: at + 1, words: line, is: /Octavia Butler/.test(line) ? "famous" : "someone they know" })) });

/** Everything else that it names. */
function namedIn(text) {
  const { entries } = readNote(text);
  const works = (what) => entries.flatMap(({ works }) => works.filter((work) => work.what === what).map(({ name }) => name));
  return { food: entries.flatMap(({ ate }) => ate.map(({ name }) => name)), drinks: [], films: works("movie"), books: [], music: [], games: [] };
}

/** How you were with everybody it names. */
function company(text) {
  const names = section(text, "people").split("\n").filter(Boolean);
  const { statements } = whenWas(`<note>\n${section(text, "note")}\n</note>\n<statements>\n${names.join("\n")}\n</statements>`);
  return { people: statements.map(({ number, words, when }) => ({ number, words, did: words, how: when === "today" ? "together" : "another day" })) };
}

/** How you liked each thing: it does not say. */
const found = (text) => ({ things: section(text, "things").split("\n").filter(Boolean).map((_, at) => ({ number: at + 1, words: "", how: "not said" })) });

/** The main things in a longer note, called by the first words that tell of them. */
function mainThings(text) {
  const [first = "", ...rest] = section(text, "note").split(/(?<=[.!?])\s+/);
  const wordsOf = (sentence) => sentence.replace(/[.!?]+$/, "").split(/\s+/);
  return { things: [first, ...rest.filter((sentence) => /^Then\b/.test(sentence))].slice(0, 4).map((sentence) => ({ words: wordsOf(sentence).slice(0, 6).join(" "), title: wordsOf(sentence.replace(/^Then /, "")).slice(0, 5).join(" ") })) };
}

/** When each thing found in a note was: whoever is named next to "tickets" or "years ago" was not there that day. */
function whenWas(text) {
  const sentences = section(text, "note").split(/(?<=[.!?])\s+/);
  const lines = section(text, "statements").split("\n").filter(Boolean);
  return {
    statements: lines.map((line, at) => {
      const words = sentences.find((sentence) => (line.match(/\p{Lu}\p{L}+/gu) ?? []).some((name) => name !== "The" && sentence.includes(name))) ?? "";
      return { number: at + 1, words, when: /\btickets?\b|\bnext (?:week|month|year)\b/i.test(words) ? "later" : /\byears ago\b|\bold (?:photo|picture)\b/i.test(words) ? "before" : "today" };
    }),
  };
}

/** Whatever sounds like the one dinner of the day goes with the first note that does. */
function together(text) {
  const told = section(text, "notes").split("\n").filter(Boolean);
  const isDinner = told.map((line) => /\bdinner\b|\bJoe's\b|\bshort rib\b/i.test(line));
  const first = isDinner.indexOf(true);
  return { notes: told.map((_, at) => ({ number: at + 1, about: isDinner[at] ? "dinner" : "something else", same: isDinner[at] && at > first ? first + 1 : null })) };
}

/** A tag by the word that gives it away. */
const TAGS = [["gift", /\b[Gg](?:ave|ot) \p{Lu}\p{Ll}+ an? /u], ["health", /\bdentist\b/i], ["work", /\bmeetings?\b/i], ["home", /\bradiator\b/i]];

function tagged(text) {
  const sentences = section(text, "note").split(/(?<=[.!?])\s+/);
  return { tags: TAGS.flatMap(([tag, word]) => sentences.filter((sentence) => word.test(sentence)).slice(0, 1).map((words) => ({ words, tag }))) };
}

/** Each present a note tells of: what it is, from whom and to whom. "Gave Mom a scarf, Sam gave me a mug" tells of two. */
const presentsIn = (told) => [...told.matchAll(/(?:(\p{Lu}\p{Ll}+) )?\b(?:[Gg]ave|[Gg]ot|[Bb]ought) (me|\p{Lu}\p{Ll}+) (?:an? |the )?([\p{L} ]+?)(?= for |[.,!]|$)/gu)].map(([words, from, to, what]) => ({ words, from: from ?? "me", to, what }));
const occasionIn = (told) => /\bfor (?:his |her |their )?(birthday|Christmas|anniversary)/.exec(told)?.[1];
const say = (detail, ...said) => ({ detail, said: [...new Set(said.filter(Boolean))] });

/** What a note says for the details of a gift. */
function detailed(text) {
  const told = section(text, 'note tag="gift"', "note");
  const presents = presentsIn(told);
  if (presents.length > 0) return { details: [say("What it is", ...presents.map(({ what }) => what)), say("From", ...presents.map(({ from }) => from)), say("To", ...presents.map(({ to }) => to)), say("Occasion", occasionIn(told))] };
  // "A blanket for Mom", the way it is said to go on a list of gifts.
  const [, its, whom] = /^(?:an? |the )?([\p{L} ]+?) for (\p{Lu}\p{Ll}+)/iu.exec(told) ?? [];
  return { details: its ? [say("What it is", its), say("To", whom)] : [] };
}

/** And who gave what to whom, for each present in the list it is given. */
function ofEach(text) {
  const told = section(text, 'note tag="gift"', "note");
  const presents = presentsIn(told);
  const each = section(text, "things").split("\n").flatMap((line) => {
    const [, number, what] = /^(\d+)\. (.*)$/.exec(line) ?? [];
    const its = presents.find((one) => one.what === what);
    return its ? [{ number: Number(number), words: its.words, details: [say("From", its.from), say("To", its.to), say("Occasion", occasionIn(told))] }] : [];
  });
  return { each };
}

const isIn = (note, word) => note.toLowerCase().includes(word.toLowerCase());

/** A tag of one's own belongs on a note that has the word. */
const fitting = (text) => {
  const note = section(text, "note");
  return { tags: section(text, "tags").split("\n").filter(Boolean).map((line, at) => ({ number: at + 1, for: line, tells: note, fits: isIn(note, /^\d+\. ([^,]+)/.exec(line)?.[1] ?? line) })) };
};

/** A note is about a tag when it has the word, or a longer word of what the tag is for. Otherwise it is about something else. */
const aboutWhat = (text) => {
  const note = section(text, "note");
  const things = section(text, "things").split("\n").filter(Boolean);
  const its = things.flatMap((line, at) => {
    const [, name, about] = /^\d+\. ([^,]+), for (.*)/.exec(line) ?? [];
    return name && (isIn(note, name) || about.split(/[^\p{L}]+/u).some((word) => word.length > 5 && isIn(note, word))) ? [at + 1] : [];
  });
  return { happened: note, about: its.length > 0 ? its : [things.length] };
};

const reading = (extra) => ({ want: "list", show: "entries", did: "anything", names: [], workMedium: null, reaction: null, progress: null, from: null, to: null, words: [], ...extra });
const named = (kind, name) => ({ kind, name });

/** What to look for, by a few words in the question. The dates come from the list that is sent along. */
const questions = [
  [/see grandma/i, () => ({ want: "last", did: "saw", names: [named("person", "Grandma")] })],
  [/see uncle bob/i, () => ({ want: "last", did: "saw", names: [named("person", "Uncle Bob")] })],
  [/how many times .* joe's/i, () => ({ want: "count", did: "went", names: [named("place", "Joe's")] })],
  [/eat at joe's/i, () => ({ show: "dishes", did: "ate", names: [named("place", "Joe's")] })],
  [/like the short rib/i, () => ({ want: "last", did: "ate", names: [named("dish", "short rib")] })],
  [/movies/i, () => ({ show: "works", did: "watched", workMedium: "movie" })],
  [/how many books/i, () => ({ want: "count", show: "works", did: "read", workMedium: "book" })],
  [/read frankenstein/i, () => ({ want: "last", did: "read", names: [named("work", "Frankenstein")] })],
  [/last week/i, (dates) => ({ show: "people", did: "saw", from: dates[0], to: dates[1] })],
];

/** The names a question about lists has in it. Which list it is about is for the server to work out. */
const namesOnLists = [...titles.map(([name, kind]) => named(kind, name)), ...["Sam", "Dana", "Priya"].map((name) => named("person", name)), ...["Chicago", "Austin", "Paris"].map((name) => named("place", name))];

function readQuestion(text) {
  const question = section(text, "question");
  const dates = /^last week: (\S+) to (\S+)$/m.exec(section(text, "dates"))?.slice(1) ?? [];
  if (/\blists?\b|recommend|want to|favorite/i.test(question)) return reading({ names: namesOnLists.filter(({ name }) => question.includes(name)), words: ["list"] });
  const known = questions.find(([words]) => words.test(question));
  const [, year] = /\bin (20\d\d)\b/.exec(question) ?? [];
  const [, toWhom] = /\b[Gg](?:ive|ave) (\p{Lu}\p{Ll}+)/u.exec(question) ?? [];
  return reading(known ? known[1](dates) : { names: toWhom ? [named("person", toWhom)] : [], words: question.split(/\W+/).filter((word) => word && word !== toWhom), ...(year ? { from: `${year}-01-01`, to: `${year}-12-31` } : {}) });
}

/** Which tag a question is about, what it says for its details, and which of them is the answer. */
function askedOfTag(text) {
  const question = section(text, "question");
  const things = [...section(text, "things").matchAll(/^(\d+)\. ([^:\n]+).*((?:\n +- .*)*)/gm)].map(([, number, name, details]) => ({ number: Number(number), name, details: [...details.matchAll(/- ([^:]+):/g)].map(([, detail]) => detail) }));
  const about = things.find(({ name, details }) => details.length > 0 && (name === "gift" ? /\b(?:gave|give|presents?|gifts?)\b/i.test(question) : true));
  if (!about) return { asks: question, about: things.at(-1).number, known: [], wanted: null };
  const [first] = about.details;
  const say = (detail, said) => (detail && said ? [{ detail, said }] : []);
  const [, what] = /\b(?:the|an?) (?:last )?([\p{Ll} ]+?)(?= for |\?|$)/u.exec(question) ?? [];
  const [, occasion] = /\bfor (?:his |her |their |my )?(birthday|Christmas)/.exec(question) ?? [];
  const wanted = /^who\b/i.test(question) ? "From" : /^how much\b/i.test(question) ? "Cost" : /\bsit\b/i.test(question) ? "Seats" : /^what\b/i.test(question) ? first : null;
  return { asks: question, about: about.number, known: [...say(wanted === first ? null : first, what), ...say(about.details.includes("Occasion") ? "Occasion" : null, occasion)], wanted };
}

createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (req.method === "GET" && req.url === "/__seen") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(seen));
      return;
    }
    if (req.method === "GET" && req.url.startsWith("/__status/")) {
      status = Number(req.url.slice("/__status/".length));
      res.writeHead(204).end();
      return;
    }
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const system = body.messages?.find((message) => message.role === "system")?.content ?? "";
    const day = body.messages?.find((message) => message.role === "user")?.content ?? "";
    seen.push({ system, day, format: body.response_format?.type ?? null });
    const shape = body.response_format?.json_schema?.name;
    // What is said about a new list is sent just as it is.
    const told = shape === "newList" ? day : section(day, { question: "question", tagQuestion: "question", lists: "lines", note: "note", names: "note", who: "note", named: "note", company: "note", found: "note", things: "note", when: "note", tags: "note", fits: "note", about: "note" }[shape] ?? "narration");
    if (status !== 200) {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: "the stand-in model does not want to" }));
      return;
    }
    if (/MODEL DOWN/.test(told)) {
      res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: "stand-in model is down" }));
      return;
    }
    const content = /MODEL GARBAGE/.test(told) ? "Here is what I think happened." : JSON.stringify(shape === "question" ? readQuestion(day) : shape === "tagQuestion" ? askedOfTag(day) : shape === "lists" ? wanted(day) : shape === "newList" ? newList(day) : shape === "note" ? readNote(day) : shape === "names" ? namesIn(day, system) : shape === "who" ? whoTheyAre(day) : shape === "named" ? namedIn(day) : shape === "company" ? company(day) : shape === "found" ? found(day) : shape === "things" ? mainThings(day) : shape === "when" ? whenWas(day) : shape === "together" ? together(day) : shape === "tags" ? tagged(day) : shape === "fits" ? fitting(day) : shape === "about" ? aboutWhat(day) : shape === "details" ? detailed(day) : shape === "each" ? ofEach(day) : read(day));
    const answer = () =>
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ model: "stand-in", usage: { prompt_tokens: 0, completion_tokens: 0 }, choices: [{ finish_reason: "stop", message: { role: "assistant", content } }] }));
    // A note has many parts, and a real model takes about a second for each.
    setTimeout(answer, /MODEL SLOW/.test(told) ? 8000 : shape === "note" ? 400 : ["names", "who", "named", "company", "found", "things", "when", "together", "tags", "fits", "about", "details", "each", "tagQuestion"].includes(shape) ? 100 : 1200);
  });
}).listen(port, "127.0.0.1", () => console.log(`fake model service on http://127.0.0.1:${port}`));
