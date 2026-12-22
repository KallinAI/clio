/**
 * Made-up notes that say when things happened, in the ways people keep them,
 * each with the pieces it falls into, written down before the rules were.
 */

export interface DatedText {
  about: string;
  text: string;
  /** Each piece: its date, "?" behind it when its year was worked out, and what it says. */
  right: [date: string, text: string][];
  /** What is left for the lists: their names, and what is on them. */
  lists?: Record<string, string[]>;
}

export const DATED: DatedText[] = [
  {
    about: "a running log with a line for each time",
    text: `5/12/19 - dinner w/ Sam at Joe's, short rib was amazing
5/20/19 - saw Endgame
6/1 - Grandma's birthday, whole family there
12.28.19: new year's trip to Austin
1/3 back home, called Priya`,
    right: [
      ["2019-05-12", "dinner w/ Sam at Joe's, short rib was amazing"],
      ["2019-05-20", "saw Endgame"],
      ["2019-06-01?", "Grandma's birthday, whole family there"],
      ["2019-12-28", "new year's trip to Austin"],
      ["2020-01-03?", "back home, called Priya"],
    ],
  },
  {
    about: "the newest on top",
    text: `1/3/20 ramen with Priya
12/28 flew home from Austin
12/20/19 last day at the old job`,
    right: [
      ["2020-01-03", "ramen with Priya"],
      ["2019-12-28?", "flew home from Austin"],
      ["2019-12-20", "last day at the old job"],
    ],
  },
  {
    about: "a diary with the date above each day",
    text: `May 12, 2019
Long day. Took Grandma Jo to lunch at Joe's Diner, she had the pot roast.

Watched Arrival in the evening.

Sunday, May 19
Brunch with Priya at Lula Cafe.`,
    right: [
      ["2019-05-12", "Long day. Took Grandma Jo to lunch at Joe's Diner, she had the pot roast.\n\nWatched Arrival in the evening."],
      ["2019-05-19?", "Brunch with Priya at Lula Cafe."],
    ],
  },
  {
    about: "the date behind what happened",
    text: `Dinner at Kasama with Priya (3/14/2022)
Saw Hamilton w/ Dana, Oct 2019
Moved to Chicago, 2016
Grandma's 80th birthday - June 2, 2018`,
    right: [
      ["2022-03-14", "Dinner at Kasama with Priya"],
      ["2019-10", "Saw Hamilton w/ Dana"],
      ["2016", "Moved to Chicago"],
      ["2018-06-02", "Grandma's 80th birthday"],
    ],
  },
  {
    about: "a heading for each year, some of it with the day",
    text: `2019
- Jan: started at the new job
- May 12 dinner with Sam at Joe's
- Went to Japan with Dana

2020
- March - everything closed
- 8/3 hike with Priya`,
    right: [
      ["2019-01", "started at the new job"],
      ["2019-05-12", "dinner with Sam at Joe's"],
      ["2019", "Went to Japan with Dana"],
      ["2020-03", "everything closed"],
      ["2020-08-03", "hike with Priya"],
    ],
  },
  {
    about: "markdown with a heading for each day",
    text: `# Log

## 2021-03-14
- pie day, made key lime pie with Priya
- called Mom

## 2021-03-20
- hike at Starved Rock w/ Sam and Dana`,
    right: [
      ["2021-03-14", "pie day, made key lime pie with Priya\ncalled Mom"],
      ["2021-03-20", "hike at Starved Rock w/ Sam and Dana"],
    ],
  },
  {
    about: "a trip, with its year in the title",
    text: `Japan trip 2018
4/2 - landed in Tokyo, ramen at Ichiran
4/3 - teamLab with Dana
4/5-4/7 Kyoto, stayed at a ryokan`,
    right: [
      ["2018-04-02", "landed in Tokyo, ramen at Ichiran"],
      ["2018-04-03", "teamLab with Dana"],
      ["2018-04-05", "4/5-4/7 Kyoto, stayed at a ryokan"],
    ],
  },
  {
    about: "lists with some days between them",
    text: `Books to read
- Dune
- Emma

5/12/19 dinner at Joe's with Sam

Movies 2023
1/5 - Past Lives
1/9 - Heat

May 3 2022: lunch with Grandma`,
    right: [
      ["2019-05-12", "dinner at Joe's with Sam"],
      ["2022-05-03", "lunch with Grandma"],
    ],
    lists: { "Books to read": ["Dune", "Emma"], "Movies 2023": ["Past Lives", "Heat"] },
  },
  {
    about: "no year anywhere",
    text: `5/12 lunch with Sam
5/14 - called Grandma`,
    right: [
      ["05-12", "lunch with Sam"],
      ["05-14", "called Grandma"],
    ],
  },
  {
    about: "the day of the week, the time, and lines that go on",
    text: `Sat 5/11/19 7pm: dinner at Avec w/ Dana
  she had the dates, I had the pork
Sunday May 12th 2019
brunch at Lula, then the park with Sam
- saw a heron`,
    right: [
      ["2019-05-11", "7pm: dinner at Avec w/ Dana\nshe had the dates, I had the pork"],
      ["2019-05-12", "brunch at Lula, then the park with Sam\nsaw a heron"],
    ],
  },
  {
    about: "seasons, holidays and a few days in one",
    text: `Summer 2017 - road trip with Dana out west
Christmas 2018: whole family at Grandma's
May 12-15, 2019: Austin with Priya and Sam
Nov 2019 - started seeing Alex`,
    right: [
      ["2017", "Summer 2017 - road trip with Dana out west"],
      ["2018-12", "Christmas 2018: whole family at Grandma's"],
      ["2019-05-12", "May 12-15, 2019: Austin with Priya and Sam"],
      ["2019-11", "started seeing Alex"],
    ],
  },
  {
    about: "years that are titles",
    text: `Top movies
1. 1917
2. 2001: A Space Odyssey
3. 12 Angry Men`,
    right: [],
    lists: { "Top movies": ["1917", "2001: A Space Odyssey", "12 Angry Men"] },
  },
  {
    about: "books without a heading, one of them a year",
    text: `1984 - George Orwell
Dune - Frank Herbert
Catch-22`,
    right: [],
    lists: { "": ["1984", "Dune", "Catch-22"] },
  },
  {
    about: "birthdays with the day in front",
    text: `Birthdays
March 14 - Grandma Jo
5/2 Sam`,
    right: [],
    lists: { Birthdays: ["Grandma Jo", "Sam"] },
  },
  {
    about: "one thing for each day, in brackets and with stops for slashes",
    text: `[5.1.19] lunch at Bluebird w/ Chloe
[5.3.19] finished Dune, loved it`,
    right: [
      ["2019-05-01", "lunch at Bluebird w/ Chloe"],
      ["2019-05-03", "finished Dune, loved it"],
    ],
  },
  {
    about: "months without a year, and the days by their number",
    text: `**JAN**
- 3rd: Sam & me at Avec
- 10th - dinner with Priya

**FEB**
- 14th: Valentine's at Kasama w/ Alex
- started a pottery class`,
    right: [
      ["01-03", "Sam & me at Avec"],
      ["01-10", "dinner with Priya"],
      ["02-14", "Valentine's at Kasama w/ Alex"],
      ["02", "started a pottery class"],
    ],
  },
  {
    about: "a month with its year, and the ones after it without",
    text: `Nov '23
- 21st: birthday dinner w/ Chloe
Dec
- family at the lake
- mid-December: caught up with Liam`,
    right: [
      ["2023-11-21", "birthday dinner w/ Chloe"],
      ["2023-12", "family at the lake"],
      ["2023-12", "mid-December: caught up with Liam"],
    ],
  },
  {
    about: "the day behind what happened, without a year",
    text: `Lunch with Sam at Joe's, so good, 10/12
Called Grandma, she is fine, 10/14
Mia came over, 11/1`,
    right: [
      ["10-12", "Lunch with Sam at Joe's, so good"],
      ["10-14", "Called Grandma, she is fine"],
      ["11-01", "Mia came over"],
    ],
  },
  {
    about: "scores that look like days",
    text: `Saw Barbie, 8/10
Watched Heat again, 10/10
Went to Kasama with Priya, 9/10`,
    right: [],
    lists: { "": ["Saw Barbie", "Watched Heat again", "Went to Kasama with Priya"] },
  },
  {
    about: "a title with its year in two digits",
    text: `Summer Getaway '23

6/1 - Chez Antoine with Sarah

6/3 - Grandma's place, pancakes again`,
    right: [
      ["2023-06-01", "Chez Antoine with Sarah"],
      ["2023-06-03", "Grandma's place, pancakes again"],
    ],
  },
  {
    about: "the day before the month, as elsewhere in the world",
    text: `Lunch at home with Liam, 10/04
Walk with Sarah, 12/04
Dinner with Mike at the Globe, 15/04`,
    right: [
      ["04-10", "Lunch at home with Liam"],
      ["04-12", "Walk with Sarah"],
      ["04-15", "Dinner with Mike at the Globe"],
    ],
  },
  {
    about: "a trip with an empty line between its days, and hardly a verb",
    text: `The Edinburgh Trip - 2024

4/1 - The Royal Mile. Street mime, kinda pretentious. The World's End, Liam was there.

4/3 - Arthur's Seat. Wind!`,
    right: [
      ["2024-04-01", "The Royal Mile. Street mime, kinda pretentious. The World's End, Liam was there."],
      ["2024-04-03", "Arthur's Seat. Wind!"],
    ],
  },
  {
    about: "months above days that are only names",
    text: `**Jan '24**
* Jan 5: Pizza at Sal's. Me + Leo.

**Feb '24**
* Feb 3: Italian place. Tom, me. Lasagna.`,
    right: [
      ["2024-01-05", "Pizza at Sal's. Me + Leo."],
      ["2024-02-03", "Italian place. Tom, me. Lasagna."],
    ],
  },
  {
    about: "a birthday among other days",
    text: `Saw Sarah & Tom, 3/12

Liam's bday, pizza at Tony's, 3/25

Called Ben, 4/27`,
    right: [
      ["03-12", "Saw Sarah & Tom"],
      ["03-25", "Liam's bday, pizza at Tony's"],
      ["04-27", "Called Ben"],
    ],
  },
  {
    about: "films by year with the day they were seen, after an empty line",
    text: `Movies watched

2023
1/5 - Past Lives
1/9 - Heat`,
    right: [],
    lists: { "Movies watched": ["Past Lives", "Heat"] },
  },
  {
    about: "a trip that goes on after New Year",
    text: `Winter in Lisbon, 2023

12/28 - landed late, soup at the hotel
12/31 - fireworks by the river with Dana
1/2 - Time Out Market, ate everything
1/4 - flew home`,
    right: [
      ["2023-12-28", "landed late, soup at the hotel"],
      ["2023-12-31", "fireworks by the river with Dana"],
      ["2024-01-02?", "Time Out Market, ate everything"],
      ["2024-01-04?", "flew home"],
    ],
  },
  {
    about: "a year with the newest on top",
    text: `Concerts 2023

12/14 - The National with Ben
3/2 - saw Big Thief at the Fillmore
1/20 - jazz night w/ Dana`,
    right: [
      ["2023-12-14", "The National with Ben"],
      ["2023-03-02", "saw Big Thief at the Fillmore"],
      ["2023-01-20", "jazz night w/ Dana"],
    ],
  },
];
