import { describe, expect, it } from "vitest";
import { type Shot, type Told, whichShots } from "../src/assist/screenshots.ts";

/** Which screenshots of a day belong to which entry. Made-up days, each with what is right written down first. */

const hourOf = (at: string) => Number(at.slice(0, 2)) + Number(at.slice(3)) / 60;
interface On extends Pick<Partial<Told>, "its" | "notIts"> {
  who?: string[];
  place?: string;
  town?: string;
  dish?: string;
  work?: string;
}
/** What was told, at a time of that day or on another one, with who and what is on the entry. */
const told = (at: string | null, words: string, { who = [], its, notIts, ...what }: On = {}): Told => ({
  notes: [{ words, hour: at === null ? null : hourOf(at) }],
  people: who.map((name) => [name]),
  things: (["place", "town", "dish", "work"] as const).flatMap((sort) => (what[sort] ? [{ names: [what[sort]], sort }] : [])),
  its,
  notIts,
});
const shot = (at: string, ...lines: string[]): Shot => ({ hour: hourOf(at), lines });
/** One of an app that the name of the file gives away. */
const of = (app: string, at: string, ...lines: string[]): Shot => ({ ...shot(at, ...lines), app });
const NOTHING = { its: [], ask: [] };
const goesOn = (...its: number[]) => ({ its, ask: [] });
const isAsked = (...ask: number[]) => ({ its: [], ask });

describe("a screenshot goes on an entry", () => {
  it("when it is a chat with somebody in it, about what it tells", () => {
    const tent = told("17:45", "Omar is lending us his tent for the lake, the big orange one.", { who: ["Omar Haddad"] });
    expect(whichShots([tent], [shot("17:10", "5:10", "Omar", "Hey do you guys still need a tent", "Yes!! The orange one?", "It's yours, come by whenever")])).toEqual([goesOn(0)]);
    // What everybody does on any day is enough next to a name, and it need not be right before.
    const lunch = told("21:30", "Lunch with Theo. He is moving to Denver in March!", { who: ["Theo"] });
    expect(whichShots([lunch], [shot("10:40", "Theo", "Lunch today?", "12:30, the usual?", "Delivered")])).toEqual([goesOn(0)]);
    // Taken after it was written.
    expect(whichShots([tent], [shot("20:05", "Omar Haddad", "Left the tent on the porch for you")])).toEqual([goesOn(0)]);
  });

  it("when both say the same, whoever is in it", () => {
    const soup = told("20:15", "Made the lemon orzo soup I found, needs more dill next time.");
    expect(whichShots([soup], [shot("12:15", "Lemon Orzo Soup", "Prep 10 min · Cook 25 min", "2 carrots, diced", "1 cup orzo", "Fresh dill, to serve")])).toEqual([goesOn(0)]);
    const heater = told("15:00", "Got a quote from the plumber, 640 for the water heater. Ouch.");
    expect(whichShots([heater], [shot("16:20", "Inbox", "Water heater replacement", "Estimate total $640.00")])).toEqual([goesOn(0)]);
  });

  it("when it is about the very place or title", () => {
    const duck = told("22:10", "Dinner at Blue Door Kitchen with Priya, the duck was perfect", { who: ["Priya"], place: "Blue Door Kitchen" });
    expect(whichShots([duck], [shot("11:02", "Blue Door", "Kitchen", "Your table is booked", "Party of 2 · 7:30 PM")])).toEqual([goesOn(0)]);
    // A name of one word says less, and enough with something else, or shortly before.
    expect(whichShots([told("10:20", "Bistrova is worth the line", { place: "Bistrova" })], [shot("09:40", "Bistrova", "Directions")])).toEqual([goesOn(0)]);
    const bakery = told("10:20", "Bistrova for breakfast, the croissant was unreal", { place: "Bistrova" });
    expect(whichShots([bakery], [shot("08:50", "Bistrova", "Open · Closes 3 PM", "Almond croissant $5")])).toEqual([goesOn(0)]);
  });

  it("when you agreed on something with somebody, and then told of them", () => {
    const puzzle = told("22:40", "Noor came over and we finished the puzzle at last.", { who: ["Noor Aziz"] });
    expect(whichShots([puzzle], [shot("15:10", "3:10", "Noor", "still ok for 7?", "yes, bring snacks", "Message")])).toEqual([goesOn(0)]);
    expect(whichShots([puzzle], [shot("09:30", "Noor", "u free tonight?", "yep")])).toEqual([goesOn(0)]);
    // For another day, for later than it was told, or before: that is something else.
    expect(whichShots([puzzle], [shot("15:10", "Noor", "Can you do Sunday at 7?")])).toEqual([NOTHING]);
    expect(whichShots([told("17:00", "Noor came over.", { who: ["Noor"] })], [shot("11:10", "Noor", "dinner is at 19:30", "ok")])).toEqual([NOTHING]);
    // However it is written.
    for (const line of ["730?", "at 730 then", "7.30 at yours", "omw!!", "almost there, 5 min"]) expect(whichShots([puzzle], [shot("18:50", "Noor", line)]), line).toEqual([goesOn(0)]);
    // When a message was sent is no time they agreed on.
    expect(whichShots([puzzle], [shot("12:05", "Noor", "Did you see my scarf", "Today 9:41 PM", "no?? 21:42 //")])).toEqual([NOTHING]);
  });

  it("when both tell it in the same words", () => {
    const keys = told("12:20", "Locked myself out twice before noon. A record.");
    expect(whichShots([keys], [shot("11:50", "Reza", "you what", "locked myself out", "TWICE")])).toEqual([goesOn(0)]);
  });

  it("when it cost the same", () => {
    const tires = told("16:45", "New tyres. $612, ouch.");
    expect(whichShots([tires], [shot("16:05", "Harbor Bank", "Card ending 3391", "Purchase of $612.40")])).toEqual([goesOn(0)]);
    expect(whichShots([tires], [shot("16:05", "Harbor Bank", "Card ending 3391", "Purchase of $61.20")])).toEqual([NOTHING]);
  });

  it("however badly it was read", () => {
    const olmo = told("21:30", "Casa Olmo was packed", { place: "Casa Olmo" });
    for (const line of ["Casa 0lmo", "CasaOlmo", "CASA OLMO - Main St"]) expect(whichShots([olmo], [shot("18:00", line, "Table for you")]), line).toEqual([goesOn(0)]);
    const gnocchi = told("20:30", "Brown butter gnocchi for two", { dish: "brown butter gnocchi" });
    expect(whichShots([gnocchi], [shot("17:00", "Potato gnocchi in brown butter", "Serves 2")])).toEqual([goesOn(0)]);
  });

  it("when it is the run, the ride or the match it tells of", () => {
    const run = told("10:15", "10k along the canal, the last hill nearly killed me");
    const watch = ["Morning Run", "10.02 km", "Pace 5:41 /km", "Elev Gain 88 m"];
    expect(whichShots([run], [shot("10:02", ...watch)])).toEqual([goesOn(0)]);
    // Something else that day is not what it is of.
    expect(whichShots([told("10:15", "Swam forty lengths, the last ten nearly killed me")], [shot("08:02", ...watch)])).toEqual([NOTHING]);
    const match = told("18:30", "We won 4-2 and the whole street was singing.");
    expect(whichShots([match], [shot("17:02", "5:02", "FT", "Rovers", "4", "Athletic", "2", "Line-ups")])).toEqual([goesOn(0)]);
    expect(whichShots([match], [shot("17:02", "5:02", "FT", "Rovers", "3", "Athletic", "1", "Line-ups")])).toEqual([NOTHING]);
  });

  it("when it is the recipe of what was made", () => {
    const recipe = shot("17:05", "Peanut noodles", "Serves 2", "2 tbsp peanut butter", "1 lime");
    expect(whichShots([told("20:30", "Made noodles, far too spicy, ate them anyway", { dish: "noodles" })], [recipe])).toEqual([goesOn(0)]);
    // They went out for them.
    expect(whichShots([told("22:30", "Noodles at the place with the red stools", { dish: "noodles" })], [recipe])[0]?.its).toEqual([]);
  });

  it("when the name of the file says that it is a chat", () => {
    // Nothing on it says so: the box to write in is behind the keyboard.
    const paint = told("20:00", "Reza brought the paint and we did the whole hall.", { who: ["Reza Karimi"] });
    const lines = ["Flat 3", "Ola", "who has the ladder", "Reza", "me. and the paint, I'll be there at 6"];
    expect(whichShots([paint], [of("Messages", "09:00", ...lines)])).toEqual([goesOn(0)]);
    expect(whichShots([paint], [of("Chrome", "09:00", ...lines)])).toEqual([isAsked(0)]);
  });

  it("with the others of the same chat", () => {
    const move = told("21:00", "Theo found an apartment, two rooms and a balcony, he moves on the first.", { who: ["Theo"] });
    const chat = [shot("20:01", "Theo", "I got the apartment!!!", "With the balcony?"), shot("20:01", "Theo", "haha yes"), shot("20:03", "Theo", "ok talk later")];
    expect(whichShots([move], [...chat, shot("09:00", "Theo", "ok")])).toEqual([goesOn(0, 1, 2)]);
  });

  it("that it has most in common with, of several on a day", () => {
    const day = [
      told("13:00", "Coffee with Dana at the corner place.", { who: ["Dana"] }),
      told("19:30", "Dana wants to sell her kayak, she is asking 300 for it. Tempting!", { who: ["Dana"] }),
    ];
    expect(whichShots(day, [shot("12:20", "Dana", "Pics of the kayak", "Asking 350 but for you less")])).toEqual([NOTHING, goesOn(0)]);
    expect(whichShots(day, [shot("12:20", "Dana", "Coffee at 12:45?")])).toEqual([goesOn(0), NOTHING]);
    // Both alike: the one that was written closer to it.
    const twice = [told("09:00", "Omar called about the tent", { who: ["Omar"] }), told("18:00", "Omar brought the tent over", { who: ["Omar"] })];
    expect(whichShots(twice, [shot("17:30", "Omar", "Tent is in the car")])).toEqual([NOTHING, goesOn(0)]);
  });

  it("when you said so, and never when you said it is not", () => {
    const quiet = told("21:00", "Quiet evening.", { its: [0] });
    expect(whichShots([quiet], [shot("08:00", "Something else")])).toEqual([goesOn(0)]);
    const tent = told("17:45", "Omar is lending us his tent", { who: ["Omar"], notIts: [0] });
    const chat = shot("17:10", "Omar", "The tent is yours");
    expect(whichShots([tent], [chat])).toEqual([NOTHING]);
    // Of another entry it may still be.
    expect(whichShots([tent, told("18:30", "Tent is from Omar, orange", { who: ["Omar"] })], [chat])).toEqual([NOTHING, goesOn(0)]);
  });
});

describe("a screenshot is asked about", () => {
  it("when it has only somebody's name in common, or little else, and was taken around then", () => {
    const kit = told("17:45", "Kit is such a good friend.", { who: ["Kit"] });
    expect(whichShots([kit], [shot("17:20", "Kit", "haha", "lol ok")])).toEqual([isAsked(0)]);
    const drive = told("18:30", "The expressway was a mess, two hours home.");
    expect(whichShots([drive], [shot("18:10", "Traffic alert", "Expressway closed at Main")])).toEqual([isAsked(0)]);
    const bakery = told("20:20", "Bistrova is worth the line", { place: "Bistrova" });
    expect(whichShots([bakery], [shot("09:40", "Bistrova", "Directions")])).toEqual([isAsked(0)]);
  });

  it("when it is a ticket or a table for a time that day, before you wrote", () => {
    const evening = told("23:30", "The second half dragged, but the songs were great.");
    const ticket = shot("17:05", "Corner Stage", "Admit two", "Tonight 8:00 PM", "Row F");
    expect(whichShots([evening], [ticket])).toEqual([isAsked(0)]);
    expect(whichShots([told("18:30", "Quiet afternoon.")], [ticket])).toEqual([NOTHING]);
  });

  it("when you told of somebody twice that day, and it could be either", () => {
    const day = [told("13:00", "Brunch with Ines.", { who: ["Ines"] }), told("19:00", "Ines and I painted the shed.", { who: ["Ines"] })];
    expect(whichShots(day, [shot("09:10", "Ines", "Still on for later?", "yes!")])).toEqual([isAsked(0), NOTHING]);
  });

  it("when somebody else put it up for everyone, even about the very same thing", () => {
    const pears = told("20:10", "My pickled pears are going on the menu!", { dish: "pickled pears" });
    expect(whichShots([pears], [shot("09:20", "ferment.friends", "Pickled pears, 3 ways", "8,114 likes")])).toEqual([isAsked(0)]);
  });

  it("when only words say so, and not many", () => {
    const parcel = told("14:30", "Mum's parcel is here! Three weeks in customs.");
    expect(whichShots([parcel], [shot("11:00", "Where is my parcel?", "Hamburg", "Tuesday", "Out of customs")])).toEqual([isAsked(0)]);
    // The more there are, the surer it is.
    expect(whichShots([parcel], [shot("14:10", "Your parcel is here", "Three weeks", "Out of customs")])).toEqual([goesOn(0)]);
  });

  it("when it was looked up after it was written", () => {
    const ribs = told("22:40", "Short ribs at the Copper Spoon, first night out since August", { place: "The Copper Spoon", dish: "short ribs" });
    expect(whichShots([ribs], [shot("23:42", "Red Wine Braised Short Ribs", "Serves 4", "3 lb bone-in short ribs")])).toEqual([isAsked(0)]);
  });

  it("when it is nearly that dish", () => {
    const soup = told("19:20", "Lentil soup, and everybody ate it.", { dish: "lentil soup" });
    expect(whichShots([soup], [shot("18:05", "Cozy Red Lentil Stew", "35 min")])).toEqual([isAsked(0)]);
  });

  it("when nothing can be read in it, and it was taken right before", () => {
    const funny = told("14:10", "This made me laugh so hard");
    expect(whichShots([funny], [shot("14:06"), shot("11:00")])).toEqual([isAsked(0)]);
  });

  it("when the note speaks of one, and with little more it is that one", () => {
    const saved = told("16:00", "Screenshotted the directions so I don't lose them.");
    expect(whichShots([saved], [shot("15:52", "Exit 14B", "Turn left on Willow Rd"), shot("10:00", "Score 21-14")])).toEqual([isAsked(0)]);
    const willow = told("16:00", "Took a screenshot of how to get to Willow Rd.");
    expect(whichShots([willow], [shot("15:52", "Exit 14B", "Turn left on Willow Rd")])).toEqual([goesOn(0)]);
  });

  it("together with the ones right around it, and only for one entry", () => {
    const kit = told("17:45", "Kit is such a good friend.", { who: ["Kit"] });
    const chat = [shot("17:20", "Kit", "haha"), shot("17:22", "Kit", "lol ok"), shot("16:10", "Kit", "?")];
    expect(whichShots([kit, told("19:40", "Kit left early", { who: ["Kit"] })], chat)).toEqual([isAsked(0, 1), NOTHING]);
  });
});

describe("a screenshot is left alone", () => {
  const kit = told("21:00", "Kit is such a good friend.", { who: ["Kit"] });

  it("when it has nothing to do with it", () => {
    const run = told("08:10", "Ran five miles along the river, legs are toast.");
    expect(whichShots([run], [shot("08:02", "BREAKING", "Senate votes on budget bill"), shot("12:00", "Your package was delivered", "Front porch")])).toEqual([NOTHING]);
  });

  it("when a name is all there is, hours away from it", () => {
    expect(whichShots([kit], [shot("11:00", "Kit", "lol ok")])).toEqual([NOTHING]);
    // And on a day that was written about later nobody can say.
    expect(whichShots([told(null, "Kit is such a good friend.", { who: ["Kit"] })], [shot("20:50", "Kit", "lol ok")])).toEqual([NOTHING]);
  });

  it("when what they have in common is in every chat and on every page", () => {
    const long = told("22:00", "Work was fine today. I made dinner and we watched a movie, then I called home. Really good day, I think I needed it.");
    const page = shot("21:50", "Home", "Search", "Good evening", "Watch now", "New movie of the day", "Work out at home", "Dinner ideas for today", "Call", "You need this", "Share");
    expect(whichShots([long], [page])).toEqual([NOTHING]);
    expect(whichShots([told("17:00", "Rain all day.")], [shot("16:55", "72°", "Rain at 5 PM", "Today")])).toEqual([NOTHING]);
  });

  it("when a name in it is only a word", () => {
    const will = told("12:30", "Will is back from Lisbon", { who: ["Will"] });
    expect(whichShots([will], [shot("12:10", "Will you be home by six", "I will")])).toEqual([NOTHING]);
    expect(whichShots([will], [shot("12:10", "Will", "Lisbon was so good")])).toEqual([goesOn(0)]);
    const her = told("23:00", "Watched Her again, still great", { work: "Her" });
    expect(whichShots([her], [shot("22:30", "tell her I said hi")])).toEqual([NOTHING]);
    const film = told("23:00", "Watched Home Alone, as every year", { work: "Home Alone" });
    expect(whichShots([film], [shot("22:30", "are you home alone?")])).toEqual([NOTHING]);
    expect(whichShots([film], [shot("20:30", "Home Alone", "1 h 43 min")])).toEqual([goesOn(0)]);
  });

  it("when it is from somebody you told of, about something else", () => {
    const day = told("21:10", "Chef likes my plum cake, it goes on the menu. Then football, we lost.", { who: ["Marisa Ortega"], dish: "plum cake" });
    expect(whichShots([day], [shot("16:00", "Chef Marisa", "Can you do Sunday 10 til 6", "yes chef", "Thank you")])).toEqual([NOTHING]);
  });

  it("when it is the chat everybody of that evening is in, about something else", () => {
    const dinner = told("22:10", "Big dinner in the flat, Ravi cooked and Lena and Tove did the dishes.", { who: ["Ravi", "Lena", "Tove"] });
    expect(whichShots([dinner], [shot("12:33", "Flat 3", "Ravi, Lena, Tove, You", "Lena", "the bill is 214 and due next week", "Tove", "WHAT")])).toEqual([NOTHING]);
    // The same people, and now it is about that evening.
    expect(whichShots([dinner], [shot("12:33", "Flat 3", "Ravi, Lena, Tove, You", "Ravi", "who eats with us tonight?", "Lena", "me")])).toEqual([goesOn(0)]);
  });

  it("when it says that it is about another day", () => {
    const film = told("23:05", "The Glass Harbor at the Lantern with Wen. Cried at the end.", { who: ["Wen Tsai"], place: "Lantern Cinema" });
    const page = (when: string) => [shot("20:03", "Lantern Cinema", "Moth Season", when, "Book now")];
    expect(whichShots([film], page("Saturday 9 January 21:15"), "2026-12-21")).toEqual([NOTHING]);
    // That very day, and tonight.
    for (const when of ["Mon 21 Dec, 21:15", "December 21st", "Tonight 21:15"]) expect(whichShots([film], page(when), "2026-12-21"), when).toEqual([goesOn(0)]);
    // Messages from years ago, with a friend you met that evening. Here only you can say.
    const dinner = told("22:48", "Thiago is in town for one night. Dinner, and he pretended to know the wine.", { who: ["Thiago"] });
    expect(whichShots([dinner], [shot("23:41", "Thiago", "visto por último hoje às 23:20", "14 DE SET. DE 2019", "que frio", "Mensagem")], "2026-12-21")[0]?.its).toEqual([]);
    // When an article was printed says nothing about what it is about.
    const judge = told("17:10", "Cleared the loft with Kevin Addlestrop's old school reports.", { who: ["Kevin Addlestrop"] });
    expect(whichShots([judge], [shot("17:20", "Coast News", "3 March 2025", "Kevin Addlestrop is to be a judge", "Read more")], "2026-12-21")).toEqual([isAsked(0)]);
  });

  it("when the name of the place is part of another one", () => {
    const dance = told("23:40", "Danced at the Old Dairy until my shoes gave up", { place: "The Old Dairy" });
    expect(whichShots([dance], [shot("12:26", "Old Dairy Natural Yogurt", "4 x 125 g", "Add to basket")])).toEqual([NOTHING]);
    expect(whichShots([dance], [shot("12:26", "The Old Dairy", "Doors 8 PM")])).toEqual([goesOn(0)]);
  });

  it("when a time is all they have in common", () => {
    const early = told("22:40", "Both kids asleep by 830, which is witchcraft.");
    expect(whichShots([early], [shot("09:30", "HANLEY'S HARDWARE", "Autumn savings", "Open until 8:30")])).toEqual([NOTHING]);
  });

  it("when it is all chats at once, or a code to log in", () => {
    const party = told("23:50", "Ravi's party, Lena sang.", { who: ["Ravi", "Lena"] });
    expect(whichShots([party], [shot("18:55", "Chats", "Search", "Ravi", "see you at 9", "Lena", "Photo", "Mum", "ok")])).toEqual([NOTHING]);
    expect(whichShots([told("22:00", "Slept until noon.")], [shot("08:05", "Your code is 448210", "It expires in 10 minutes")])).toEqual([NOTHING]);
  });

  it("when an article has words of the note in it by accident", () => {
    const exam = told("13:05", "Geology exam DONE. Stress, folds, and one fault I made up. My pencil snapped.");
    const column = shot("11:35", "The Sunday Column", "Whose fault is it?", "By Odile Marchand", "6 min read", "Under stress one of them folds.", "One man snapped his pencil.");
    expect(whichShots([exam], [column])[0]?.its).toEqual([]);
    expect(whichShots([told("21:00", "Geology exam DONE. Stress, folds, and one fault I made up. My pencil snapped.")], [column])).toEqual([NOTHING]);
  });

  it("when a long page happens to share a few words with a long note", () => {
    const note = told("21:00", "Took the train to the museum with the kids, the dinosaur hall was packed. We had pretzels on the steps, then the little one fell asleep on my shoulder on the way back.");
    const filler = Array.from({ length: 60 }, (_, at) => `Paragraph ${at} of a story about shipping prices`);
    expect(whichShots([note], [shot("08:30", "Port strike enters third week", ...filler, "A museum of trade opened", "Workers slept in the hall", "Vendors sold pretzels")])).toEqual([NOTHING]);
  });
});
