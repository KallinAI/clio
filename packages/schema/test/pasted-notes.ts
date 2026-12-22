import type { PastedItem, PastedUse } from "../src/index.ts";

/**
 * Made-up notes in the ways people keep them, each with what is right to read
 * out of it, written down before the rules were. The second half is what a
 * small model came up with when it was asked for messy ones.
 */

/** What is on a list, in a word: "book", "restaurant ramen", "dish", or null when the note does not say. */
export interface RightList {
  name: string;
  sort: string | null;
  use: PastedUse;
  when?: string;
  items: [name: string, about?: Partial<Pick<PastedItem, "by" | "year" | "where" | "birthday" | "from" | "reaction" | "done" | "on" | "tags">> & { note?: string }][];
  /** Lines that are not something on the list. */
  out?: string[];
}
export interface PastedNote {
  about: string;
  text: string;
  right: RightList[];
}

export const NOTES: PastedNote[] = [
  {
    about: "short lines under a title, without bullets",
    text: `Favorite restaurants
Kasama
Lula Cafe - brunch
Pequod's (deep dish)
Avec, West Loop
Girl & the Goat – get the goat empanadas`,
    right: [
      {
        name: "Favorite restaurants",
        sort: "restaurant",
        use: "best",
        items: [
          ["Kasama"],
          ["Lula Cafe", { note: "brunch" }],
          ["Pequod's", { note: "deep dish" }],
          ["Avec", { where: "West Loop" }],
          ["Girl & the Goat", { note: "get the goat empanadas" }],
        ],
      },
    ],
  },
  {
    about: "titles with numbers, commas and brackets of their own",
    text: `Top 10 movies
1. The Godfather
2. In the Mood for Love (2000)
3. Heat
4. Spirited Away - Miyazaki
5. 12 Angry Men
6. 2001: A Space Odyssey
7. (500) Days of Summer
8. M*A*S*H
9. The Good, the Bad and the Ugly
10. Good Night, and Good Luck`,
    right: [
      {
        name: "Top 10 movies",
        sort: "movie",
        use: "best",
        items: [
          ["The Godfather"],
          ["In the Mood for Love", { year: 2000 }],
          ["Heat"],
          ["Spirited Away", { note: "Miyazaki" }],
          ["12 Angry Men"],
          ["2001: A Space Odyssey"],
          ["(500) Days of Summer"],
          ["M*A*S*H"],
          ["The Good, the Bad and the Ugly"],
          ["Good Night, and Good Luck"],
        ],
      },
    ],
  },
  {
    about: "books with their authors, written in every way there is",
    text: `Books to read:
- The Overstory by Richard Powers
- Piranesi – Susanna Clarke
- [x] Circe (Madeline Miller)
- ~~Normal People~~
- Tomorrow, and Tomorrow, and Tomorrow (Gabrielle Zevin, 2022)
- The Dispossessed, Ursula K. Le Guin (recommended by Sam)
- Call Me by Your Name
- Stand by Me
- Eat, Pray, Love
- Pachinko, rec by Priya
- Good Omens by Neil Gaiman & Terry Pratchett
- "The Road" - bleak but everyone loves it
- 1984 (Orwell)`,
    right: [
      {
        name: "Books to read",
        sort: "book",
        use: "todo",
        items: [
          ["The Overstory", { by: ["Richard Powers"] }],
          ["Piranesi", { by: ["Susanna Clarke"] }],
          ["Circe", { by: ["Madeline Miller"], done: true }],
          ["Normal People", { done: true }],
          ["Tomorrow, and Tomorrow, and Tomorrow", { by: ["Gabrielle Zevin"], year: 2022 }],
          ["The Dispossessed", { by: ["Ursula K. Le Guin"], from: "Sam" }],
          ["Call Me by Your Name"],
          ["Stand by Me"],
          ["Eat, Pray, Love"],
          ["Pachinko", { from: "Priya" }],
          ["Good Omens", { by: ["Neil Gaiman", "Terry Pratchett"] }],
          ["The Road", { note: "bleak but everyone loves it" }],
          ["1984", { by: ["Orwell"] }],
        ],
      },
    ],
  },
  {
    about: "what was read, by year",
    text: `Books 2023
Demon Copperhead 5/5
Trust - Hernan Diaz - 4/5
Yellowface (audiobook)

Books 2022
Sea of Tranquility
The Candy House, meh`,
    right: [
      {
        name: "Books 2023",
        sort: "book",
        use: "did",
        when: "2023",
        items: [
          ["Demon Copperhead", { reaction: "loved", note: "5/5" }],
          ["Trust", { by: ["Hernan Diaz"], reaction: "liked", note: "4/5" }],
          ["Yellowface", { note: "audiobook" }],
        ],
      },
      { name: "Books 2022", sort: "book", use: "did", when: "2022", items: [["Sea of Tranquility"], ["The Candy House", { reaction: "fine", note: "meh" }]] },
    ],
  },
  {
    about: "one list with a heading for each city",
    text: `Restaurants to try
Chicago:
- Kasama (get the longanisa)
- Obelix
NYC:
- Via Carota
- Semma, rec from Dana`,
    right: [
      {
        name: "Restaurants to try",
        sort: "restaurant",
        use: "todo",
        items: [
          ["Kasama", { where: "Chicago", note: "get the longanisa" }],
          ["Obelix", { where: "Chicago" }],
          ["Via Carota", { where: "NYC" }],
          ["Semma", { where: "NYC", from: "Dana" }],
        ],
      },
    ],
  },
  {
    about: "birthdays",
    text: `Birthdays
Mom - March 3
Dad: 11/22/1958
Grandma Jo – 14 March
Sam 5/2
Priya (July 9, 1991)`,
    right: [
      {
        name: "Birthdays",
        sort: "person",
        use: "log",
        items: [
          ["Mom", { birthday: "03-03" }],
          ["Dad", { birthday: "1958-11-22" }],
          ["Grandma Jo", { birthday: "03-14" }],
          ["Sam", { birthday: "05-02" }],
          ["Priya", { birthday: "1991-07-09" }],
        ],
      },
    ],
  },
  {
    about: "titles and nothing else",
    text: `Past Lives
Anatomy of a Fall
The Zone of Interest`,
    right: [{ name: "", sort: null, use: "list", items: [["Past Lives"], ["Anatomy of a Fall"], ["The Zone of Interest"]] }],
  },
  {
    about: "a checklist, some of it with the day it was done",
    text: `Movies to watch
☑ Past Lives - watched 12/2/2023
☐ Perfect Days
☑ Poor Things
☐ Aftersun (2022)
☐ Heat ✅`,
    right: [
      {
        name: "Movies to watch",
        sort: "movie",
        use: "todo",
        items: [["Past Lives", { done: true, on: "2023-12-02" }], ["Perfect Days"], ["Poor Things", { done: true }], ["Aftersun", { year: 2022 }], ["Heat", { done: true }]],
      },
    ],
  },
  {
    about: "a checklist that says when and how it was, in words",
    text: `Books to read
- [x] Circe - Madeline Miller, May 2023, loved it
- [x] Piranesi (Susanna Clarke) - finished 1/3/21, so good
- [x] The Road, meh
- [x] Normal People - Sally Rooney, 2018
- [x] Klara and the Sun - not as good as the others
- [ ] Babel - heard it's amazing
- [ ] Trust`,
    right: [
      {
        name: "Books to read",
        sort: "book",
        use: "todo",
        items: [
          ["Circe", { by: ["Madeline Miller"], on: "2023-05", reaction: "loved", note: "loved it" }],
          ["Piranesi", { by: ["Susanna Clarke"], on: "2021-01-03", reaction: "loved", note: "so good" }],
          ["The Road", { done: true, reaction: "fine", note: "meh" }],
          ["Normal People", { by: ["Sally Rooney"], done: true, year: 2018 }],
          ["Klara and the Sun", { done: true, note: "not as good as the others" }],
          ["Babel", { note: "heard it's amazing" }],
          ["Trust"],
        ],
      },
    ],
  },
  {
    about: "dishes and where they are from",
    text: `Best dishes
- Short rib at Joe's Diner
- Khao soi @ Ghin Khao
- Grandma's apple pie
- Cacio e pepe (Monteverde)`,
    right: [
      {
        name: "Best dishes",
        sort: "dish",
        use: "best",
        items: [["Short rib", { where: "Joe's Diner" }], ["Khao soi", { where: "Ghin Khao" }], ["Grandma's apple pie"], ["Cacio e pepe", { where: "Monteverde" }]],
      },
    ],
  },
  {
    about: "albums, with whoever made them first",
    text: `albums to check out
Big Thief - Dragon New Warm Mountain I Believe in You
Alvvays – Blue Rev
"Javelin" by Sufjan Stevens`,
    right: [
      {
        name: "albums to check out",
        sort: "album",
        use: "todo",
        items: [["Dragon New Warm Mountain I Believe in You", { by: ["Big Thief"] }], ["Blue Rev", { by: ["Alvvays"] }], ["Javelin", { by: ["Sufjan Stevens"] }]],
      },
    ],
  },
  {
    about: "everything in small letters",
    text: `to watch
severance season 2
the curse (rec by dana)
perfect days
slow horses`,
    right: [{ name: "to watch", sort: "movie", use: "todo", items: [["severance", { note: "season 2" }], ["the curse", { from: "dana" }], ["perfect days"], ["slow horses"]] }],
  },
  {
    about: "copied out of a spreadsheet",
    text: `Title\tAuthor\tYear\tRating\tDate read\tNotes
Dune\tFrank Herbert\t1965\t5\t3/2/2021\tfinally
Circe\tMadeline Miller\t2018\t4\t2022\t
The Road\tCormac McCarthy\t\t3\t\t`,
    right: [
      {
        name: "",
        sort: "book",
        use: "did",
        items: [
          ["Dune", { by: ["Frank Herbert"], year: 1965, reaction: "loved", on: "2021-03-02" }],
          ["Circe", { by: ["Madeline Miller"], year: 2018, reaction: "liked", on: "2022" }],
          ["The Road", { by: ["Cormac McCarthy"], reaction: "liked" }],
        ],
      },
    ],
  },
  {
    about: "lists that are not for the log among some that are",
    text: `Groceries
- milk
- eggs

Gift ideas
- Mom: wool blanket
- Sam: knife

Podcasts
- Heavyweight
- 99% Invisible`,
    right: [
      { name: "Groceries", sort: null, use: "list", items: [["milk"], ["eggs"]] },
      { name: "Gift ideas", sort: null, use: "todo", items: [["Mom: wool blanket"], ["Sam: knife"]] },
      { name: "Podcasts", sort: "podcast", use: "list", items: [["Heavyweight"], ["99% Invisible"]] },
    ],
  },
  {
    about: "authors before their books",
    text: `Want to read
Toni Morrison - Beloved
James Baldwin - Giovanni's Room
Zadie Smith - White Teeth
Percival Everett - James`,
    right: [
      {
        name: "Want to read",
        sort: "book",
        use: "todo",
        items: [["Beloved", { by: ["Toni Morrison"] }], ["Giovanni's Room", { by: ["James Baldwin"] }], ["White Teeth", { by: ["Zadie Smith"] }], ["James", { by: ["Percival Everett"] }]],
      },
    ],
  },
  {
    about: "remarks further in, and kinds of books as headings",
    text: `# Reading list
## Fiction
- Trust
  - Hernan Diaz, won the Pulitzer
- James
## Non-fiction
- Say Nothing
  about the Troubles`,
    right: [
      {
        name: "Reading list",
        sort: "book",
        use: "todo",
        items: [["Trust", { tags: ["fiction"], note: "Hernan Diaz, won the Pulitzer" }], ["James", { tags: ["fiction"] }], ["Say Nothing", { tags: ["non-fiction"], note: "about the Troubles" }]],
      },
    ],
  },
  {
    about: "one list of films seen, with the year above each part of it",
    text: `Movies watched

2023
- Past Lives
- Heat w/ Sam

2022
- Aftersun, loved it`,
    right: [
      {
        name: "Movies watched",
        sort: "movie",
        use: "did",
        items: [["Past Lives", { on: "2023" }], ["Heat", { on: "2023", note: "w/ Sam" }], ["Aftersun", { on: "2022", reaction: "loved", note: "loved it" }]],
      },
    ],
  },
  {
    about: "films seen by year, with the day in front and no bullets",
    text: `Movies watched

2023
1/5 - Past Lives
1/9 - Heat

2022
12/30 - Aftersun`,
    right: [
      {
        name: "Movies watched",
        sort: "movie",
        use: "did",
        items: [["Past Lives", { on: "2023-01-05" }], ["Heat", { on: "2023-01-09" }], ["Aftersun", { on: "2022-12-30" }]],
      },
    ],
  },
];

/** Asked of a small model: notes "messy in the way real notes are". Only what can be told from the text is right here. */
export const MESSY: PastedNote[] = [
  {
    about: "a checklist with neighborhoods and asides",
    text: `🍕 Pizza Crawl List

[x] Roberta's (Bushwick) -  must try the sourdough crust. -  (J said it was amazing, but maybe too rustic?)
[ ] Joe's Pizza (Lotto) -  Classic NYC slice.  Need to compare with 001.
[x] Grimaldi's (DUMBO) - Line is killer, but worth it? - (A suggested it, maybe go off-peak?)
[ ] Secret Spot (Unknown) -  Where was that place in Brooklyn? Need to track down.
[x] Federal Donuts -  Don't forget the specialty donuts after pizza. - (Best pairing, btw)
[x] Ichiran (Midtown) - The basic tonkotsu is a safe bet.
[ ] Ramen spot near Union Sq. - Heard good things, need to check Google Maps.
[x] Los Tacos (Fiesta) -  Al Pastor is the standard. - (Quick bite needed after dinner)
[ ] Birria spot in East Village -  (Sara mentioned a new place, what was it?)
[x] Revisit Roberta's next month.`,
    right: [
      {
        name: "Pizza Crawl List",
        sort: "restaurant pizza",
        use: "todo",
        items: [
          ["Roberta's", { where: "Bushwick", done: true }],
          ["Joe's Pizza", { where: "Lotto" }],
          ["Grimaldi's", { where: "DUMBO", done: true }],
          ["Secret Spot"],
          ["Federal Donuts", { done: true }],
          ["Ichiran", { where: "Midtown", done: true }],
          ["Ramen spot near Union Sq."],
          ["Los Tacos", { where: "Fiesta", done: true }],
          ["Birria spot in East Village"],
        ],
        out: ["Revisit Roberta's next month."],
      },
    ],
  },
  {
    about: "three lists with check marks, and a sigh at the end",
    text: `🎬 Watch List:
[x] Dune (Part 1) - need to start this.
[ ] Oppenheimer - C said it's insane.
[x] Parasite - watched last yr, still a masterpiece.
[ ] Everything Everywhere All At Once - low key obsessed.

📺 Shows to Catch:
[x] Succession - finished S4.
[ ] Ted Lasso - gotta binge it this wknd.
[ ] The Bear - friend mentioned the new season is 🔥.

⭐ All Time Favorites (The Holy Trinity):
[x] Pulp Fiction - timeless.
[x] 2001: A Space Odyssey - profound, slow burn.
[ ] Spirited Away - maybe add this to the list.

Need to check streaming services for all these. 😩`,
    right: [
      {
        name: "Watch List",
        sort: "movie",
        use: "todo",
        items: [["Dune (Part 1)", { done: true }], ["Oppenheimer"], ["Parasite", { done: true }], ["Everything Everywhere All At Once"]],
      },
      { name: "Shows to Catch", sort: "tv", use: "todo", items: [["Succession", { done: true }], ["Ted Lasso"], ["The Bear"]] },
      {
        name: "All Time Favorites (The Holy Trinity)",
        sort: "tv",
        use: "best",
        items: [["Pulp Fiction", { done: true }], ["2001: A Space Odyssey", { done: true }], ["Spirited Away"]],
        out: ["Need to check streaming services for all these. 😩"],
      },
    ],
  },
  {
    about: "remarks on a line of their own",
    text: `Reading List
Need to get to this stack
Dune
recommendation from Sarah - 1st read?
Circe
finally, gotta read that
Project Hail Mary - Ryland
so good!!

Finished 2023:
Where the Crawdads Sing
huge emotional rollercoaster
The Midnight Library - Matt Haig
easy read, perfect for slow days

To tackle next:
The Secret History
Atomic Habits
small wins, discipline stuff.`,
    right: [
      {
        name: "Reading List",
        sort: "book",
        use: "todo",
        items: [["Dune", { from: "Sarah" }], ["Circe", { note: "finally, gotta read that" }], ["Project Hail Mary", { note: "Ryland\nso good!!" }]],
        out: ["Need to get to this stack"],
      },
      { name: "Finished 2023", sort: "book", use: "did", when: "2023", items: [["Where the Crawdads Sing"], ["The Midnight Library", { by: ["Matt Haig"] }]] },
      { name: "To tackle next", sort: "book", use: "todo", items: [["The Secret History"], ["Atomic Habits", { note: "small wins, discipline stuff." }]] },
    ],
  },
  {
    about: "food by what it is, in markdown",
    text: `# Food Intel 🍜🍕🌮

**Top Tier Tacos:**

*   Tacos el Rey (Eastside location) - carne asada is 🔥. Must get the al pastor though.
*   Tacos Don Juan (LA) - small place, but the fish tacos? insane. (Sarah said so, 2023)
*   *Note to self: try the carnitas at the truck near Santa Monica.*

**Pizza Pilgrimage:**

*   Joe's Pizza (NYC) - classic NY slice, thin crust king. (Grandma recommended, maybe biased)
*   Dough Stuff (Palo Alto) - wood-fired, artisanal. Worth the drive if visiting Silicon Valley.
*   *Next goal: find the best Detroit style. Maybe Chicago Deep Dish is just for tourists?*`,
    right: [
      {
        name: "Top Tier Tacos",
        sort: "restaurant tacos",
        use: "best",
        items: [["Tacos el Rey"], ["Tacos Don Juan", { where: "LA" }]],
        out: ["Note to self: try the carnitas at the truck near Santa Monica."],
      },
      {
        name: "Pizza Pilgrimage",
        sort: "restaurant pizza",
        use: "list",
        items: [["Joe's Pizza", { where: "NYC", from: "Grandma" }], ["Dough Stuff", { where: "Palo Alto" }]],
        out: ["Next goal: find the best Detroit style. Maybe Chicago Deep Dish is just for tourists?"],
      },
    ],
  },
  {
    about: "remarks in brackets that are no names",
    text: `# 🎞️ Watchlist & Faves

## 🍿 Movies to See (Urgent)
* Dune: Part Two (Must see IMAX, Jonathon asked)
* Past Lives (Slightly sad, but good for reflection)

## ✨ Shows to Binge
* Succession (Season 4 review pending... 😬)
* Severance (Netflix, really good concept)

## 🏆 All-Time Faves (The Core)
* The Godfather (The GOAT, Scorsese)
* 2001: A Space Odyssey (Kubrick - philosophical mess)
* Spirited Away (Miyazaki, pure magic)`,
    right: [
      { name: "Movies to See (Urgent)", sort: "movie", use: "todo", items: [["Dune: Part Two"], ["Past Lives"]] },
      { name: "Shows to Binge", sort: "tv", use: "todo", items: [["Succession"], ["Severance"]] },
      { name: "All-Time Faves (The Core)", sort: "movie", use: "best", items: [["The Godfather"], ["2001: A Space Odyssey"], ["Spirited Away"]] },
    ],
  },
  {
    about: "titles in italics, numbers on everything",
    text: `*Books to Read (Must do ASAP)*
1. *Dune* - Frank Herbert. (Classic sci-fi, gotta get through it.)
2. *Circe* - Madeline Miller. (Hella good prose. Friend Sarah said so.)
3. *The Secret History* - Donna Tartt. (Slow burn, but worth the hype. T. - recommended it.)

*Favorites (The Gold)*
1. *One Hundred Years of Solitude* - Gabriel García Márquez. (Still my #1, the magic is unmatched.)
2. *Rebecca* - Daphne du Maurier. (Gothic perfection. Obsessed with the mood.)

*Read This Year (WIP)*
1. *Where the Crawdads Sing* - Delia Owens. (Finished it last month. Pretty solid, though maybe a bit predictable? 🤷‍♀️)
2. *Klara and the Sun* - Kazuo Ishiguro. (Reading now. Slow, thoughtful... like Ishiguro.)`,
    right: [
      {
        name: "Books to Read (Must do ASAP)",
        sort: "book",
        use: "todo",
        items: [["Dune", { by: ["Frank Herbert"] }], ["Circe", { by: ["Madeline Miller"] }], ["The Secret History", { by: ["Donna Tartt"] }]],
      },
      {
        name: "Favorites (The Gold)",
        sort: "book",
        use: "best",
        items: [["One Hundred Years of Solitude", { by: ["Gabriel García Márquez"] }], ["Rebecca", { by: ["Daphne du Maurier"] }]],
      },
      {
        name: "Read This Year (WIP)",
        sort: "book",
        use: "did",
        items: [["Where the Crawdads Sing", { by: ["Delia Owens"] }], ["Klara and the Sun", { by: ["Kazuo Ishiguro"] }]],
      },
    ],
  },
  {
    about: "numbered lists of all sorts",
    text: `Board Games:
1. Pandemic (friend recommended) - essential co-op.
2. Wings (wife's favorite) - complex but beautiful.
3. Codenames (quick fun) - good for parties.

Albums:
1. Radiohead - *OK Computer* (classic, mandatory listen)
2. Kendrick Lamar - *To Pimp a Butterfly* (heavy, profound)
3. Fleetwood Mac - *Rumours* (easy vibe, always good)

Coffee Shops:
1. Blue Bottle (downtown location) - good wifi, overpriced.
2. Stumptown (roastery) - atmosphere, good for reading.

Travel:
1. Tokyo (friend said amazing food) - gotta go ASAP.
2. Iceland (winter trip idea) - Northern Lights chk.`,
    right: [
      { name: "Board Games", sort: "game", use: "best", items: [["Pandemic"], ["Wings"], ["Codenames"]] },
      {
        name: "Albums",
        sort: "album",
        use: "best",
        items: [["OK Computer", { by: ["Radiohead"] }], ["To Pimp a Butterfly", { by: ["Kendrick Lamar"] }], ["Rumours", { by: ["Fleetwood Mac"] }]],
      },
      { name: "Coffee Shops", sort: "cafe", use: "best", items: [["Blue Bottle"], ["Stumptown"]] },
      { name: "Travel", sort: "place", use: "best", items: [["Tokyo"], ["Iceland"]] },
    ],
  },
  {
    about: "dishes in one list, places in the next",
    text: `Tacos:
- Al Pastor at Taquería Los Reyes (always gets too crowded, gotta go early) - *Sarah said they have the best pineapple salsa.*
- Carnitas at Leo's - *Seriously addictive, though the line is insane. Try the side of fresh lime.*
- Trying a new spot downtown next month... heard 'El Fuego' is good but not sure about the hype.
- Best in the city, probably.

Pizza:
- Roberta's (wood fired, crispy crust) - *The Margherita is perfect.*
- Brick Oven Pizza (for groups, massive slices) - *Good cheap eats.*`,
    right: [
      {
        name: "Tacos",
        sort: "dish tacos",
        use: "list",
        items: [["Al Pastor", { where: "Taquería Los Reyes" }], ["Carnitas", { where: "Leo's" }]],
        out: ["Trying a new spot downtown next month... heard 'El Fuego' is good but not sure about the hype.", "Best in the city, probably."],
      },
      { name: "Pizza", sort: "restaurant pizza", use: "list", items: [["Roberta's"], ["Brick Oven Pizza"]] },
    ],
  },
  {
    about: "remarks in brackets after every film",
    text: `Must watch list:
Blade Runner (Vangelis score is insane)
Arrival (Denis Villeneuve - emotional impact is huge)
Parasite (Bong Joon-ho - needed to see it on big screen)

Series ideas:
Stranger Things (if I need something nostalgic lol)
The Bear (so intense, need to watch it all in one go)

To watch next:
Dune (need to see the visuals)
Mad Max (action, just pure adrenaline)
...and maybe that documentary about deep sea life? (friend mentioned it, vague)`,
    right: [
      { name: "Must watch list", sort: "movie", use: "todo", items: [["Blade Runner"], ["Arrival"], ["Parasite"]] },
      { name: "Series ideas", sort: "tv", use: "todo", items: [["Stranger Things"], ["The Bear"]] },
      {
        name: "To watch next",
        sort: "movie",
        use: "todo",
        items: [["Dune"], ["Mad Max"]],
        out: ["...and maybe that documentary about deep sea life? (friend mentioned it, vague)"],
      },
    ],
  },
  {
    about: "ratings, and days without their year",
    text: `To Read:
- Dune (Frank Herbert) - MUST read. Heard it's dense but worth it. (Told me by Sarah)
- Project Hail Mary (Andy Weir) - Easy read for vacation? 🤔 9/10 potential.

Fav Reads (All Time):
1. Pride & Prejudice (Austen) - 5 stars. Classic for a reason.
2. Circe (Madeline Miller) - 8.5/10. Gorgeous prose.
3. 1984 (Orwell) - Essential. Still makes me feel paranoid.

Read This Year (2024 so far):
- Where the Crawdads Sing (Delia Owens) - 7/10. Pretty good, but slow start. (Finished 04/15)
- Dark Future (Rick Remender) - 4.5/5 stars. Sci-fi hit!
- Less, More (Author TBD) - 3/10. Not my vibe. 😴 (Done 03/01)`,
    right: [
      { name: "To Read", sort: "book", use: "todo", items: [["Dune", { by: ["Frank Herbert"], from: "Sarah" }], ["Project Hail Mary", { by: ["Andy Weir"] }]] },
      {
        name: "Fav Reads (All Time)",
        sort: "book",
        use: "best",
        items: [
          ["Pride & Prejudice", { by: ["Austen"], reaction: "loved" }],
          ["Circe", { by: ["Madeline Miller"], reaction: "liked" }],
          ["1984", { by: ["Orwell"] }],
        ],
      },
      {
        name: "Read This Year (2024 so far)",
        sort: "book",
        use: "did",
        when: "2024",
        items: [
          ["Where the Crawdads Sing", { by: ["Delia Owens"], reaction: "liked", on: "2024-04-15" }],
          ["Dark Future", { by: ["Rick Remender"], reaction: "loved" }],
          ["Less, More", { reaction: "disliked", on: "2024-03-01" }],
        ],
      },
    ],
  },
  {
    about: "scores, and headings in italics",
    text: `*Board Games:*
Catan (w/ expansion) - 9/10 (Friend J said it was good, maybe too long?)
Wingspan - 8.5/10 (Love the bird art. Need to play more.)
Pandemic - 7/10 (Classic, but feels a bit stale now.)

*Coffee Shops:*
Blue Bottle (SF location) - 4.5/5 stars (Line was insane at 9am, but latte was perfect.)
The Daily Grind (Local) - 3/5 (Too loud for reading tbh. WiFi drops often.)

*Travel Ideas:*
Japan (Autumn) - $$$ (Big bucket list item. Must go.)
Iceland - 8/10 (Northern lights season?)

*Bars:*
Speakeasy (Downtown) - 9/10 (Hidden gem, cocktails are insane. @Alex recommended.)`,
    right: [
      { name: "Board Games", sort: "game", use: "list", items: [["Catan", { reaction: "loved" }], ["Wingspan", { reaction: "liked" }], ["Pandemic", { reaction: "liked" }]] },
      { name: "Coffee Shops", sort: "cafe", use: "list", items: [["Blue Bottle", { reaction: "loved" }], ["The Daily Grind", { where: "Local", reaction: "liked" }]] },
      { name: "Travel Ideas", sort: "place", use: "todo", items: [["Japan"], ["Iceland"]] },
      { name: "Bars", sort: "bar", use: "list", items: [["Speakeasy", { where: "Downtown", reaction: "loved", from: "Alex" }]] },
    ],
  },
  {
    about: "whole lists on one line",
    text: `Board Games: Catan (classic), Ticket to Ride (easy entry), Terraforming Mars (big commitment!), need to find a good worker placement one. Sarah said Pandemic is intense.
Albums: Fleetwood Mac - Rumour (essential!), Pink Floyd - Dark Side of the Moon (always good)
Coffee Shops: Blue Bottle (downtown), % Arabica (the one near the park, good window seat)
Travel: Japan (must see Kyoto in spring), Iceland (Northern Lights, obviously)`,
    right: [
      {
        name: "Board Games",
        sort: "game",
        use: "list",
        items: [["Catan", { note: "classic" }], ["Ticket to Ride", { note: "easy entry" }], ["Terraforming Mars", { note: "big commitment!" }]],
        out: ["need to find a good worker placement one. Sarah said Pandemic is intense."],
      },
      { name: "Albums", sort: "album", use: "list", items: [["Rumour", { by: ["Fleetwood Mac"], note: "essential!" }], ["Dark Side of the Moon", { by: ["Pink Floyd"], note: "always good" }]] },
      { name: "Coffee Shops", sort: "cafe", use: "list", items: [["Blue Bottle", { note: "downtown" }], ["% Arabica", { note: "the one near the park, good window seat" }]] },
      { name: "Travel", sort: "place", use: "list", items: [["Japan", { note: "must see Kyoto in spring" }], ["Iceland", { note: "Northern Lights, obviously" }]] },
    ],
  },
  {
    about: "an author and a remark in one pair of brackets",
    text: `To Read Next:
Dune (need to start ASAP)
Project Hail Mary (Andy Weir - said it’s fun, must read)
*Remember to finish the historical fiction pile first.*

Favorites (The Core 5):
1. Pride and Prejudice (Jane Austen - classic for a reason)
2. One Hundred Years of Solitude (Magic realness)

Read This Year:
Finished:
- Educated (Tara Westover - wow, what a journey)
- The Vanishing Half (Brit Bennett - so much about family dynamics, highly recommended by Sarah)`,
    right: [
      {
        name: "To Read Next",
        sort: "book",
        use: "todo",
        items: [["Dune", { note: "need to start ASAP" }], ["Project Hail Mary", { by: ["Andy Weir"], note: "said it’s fun, must read" }]],
        out: ["Remember to finish the historical fiction pile first."],
      },
      {
        name: "Favorites (The Core 5)",
        sort: "book",
        use: "best",
        items: [["Pride and Prejudice", { by: ["Jane Austen"], note: "classic for a reason" }], ["One Hundred Years of Solitude", { note: "Magic realness" }]],
      },
      {
        name: "Finished",
        sort: "book",
        use: "did",
        items: [["Educated", { by: ["Tara Westover"] }], ["The Vanishing Half", { by: ["Brit Bennett"], from: "Sarah" }]],
      },
    ],
  },
  {
    about: "lines that say what they are themselves, and wishes in words",
    text: `Hangouts
*   Coffee: Blue Bottle (Mission, CA) - always busy but great pour-over.
*   Bar: The Green Lady (Local pub near work, good pint).

Movie list

Need to see Oppenheimer
The Matrix (classic)
- Need to check out 'Arrival' - heard it's intense.`,
    right: [
      { name: "Hangouts", sort: null, use: "list", items: [["Blue Bottle", { where: "Mission, CA" }], ["The Green Lady"]] },
      { name: "Movie list", sort: "movie", use: "list", items: [["Oppenheimer"], ["The Matrix", { note: "classic" }], ["Arrival"]] },
    ],
  },
];
