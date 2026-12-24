import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { birthdayIn, type BirthdaySaid, birthdaysSaid } from "../src/assist/birthdaysSaid.ts";
import type { KnownThing } from "../src/assist/match.ts";
import { givenOf } from "../src/assist/oldNote.ts";

/**
 * What notes say about birthdays, by rules alone. What is right for each of these made-up notes was written down
 * before there was a rule.
 */

const someone = (name: string, relationship: string | null = null, aliases: string[] = []): KnownThing => ({ id: name, kind: "person", name, aliases, placeId: null, hint: relationship, located: false, medium: null });
const PEOPLE = [
  someone("Mom"),
  someone("Dad"),
  someone("Grandma Jo", null, ["Grandma"]),
  someone("Grandpa"),
  someone("Aunt Carol"),
  someone("Dana Whitfield", "best friend"),
  someone("Lena Fischer", "wife"),
  someone("Nora Lind", "Sister"),
  someone("Ruth Lind", "Omar's sister"),
  someone("Theo", "son"),
  someone("Leo", "nephew"),
  someone("Omar Haddad"),
  someone("Priya Nair"),
  someone("Sam Okafor"),
  someone("Sam Reyes"),
  someone("Will Tan"),
  someone("Robert O'Brien", null, ["Rob"]),
  someone("Cat"),
];

/**
 * "Mom 03-14" is said outright, "Mom ?" is not, with the days that are offered behind it: "Dana Whitfield ?12-23".
 * "Sam 06-03" could be any Sam, "Dana Whitfield|Omar Haddad 05-04" one of these two, "Dana Whitfield|? 05-04" hers or that
 * of somebody without a name, and "+Tess 06-03" is not in the log.
 */
const oneOf = (candidates: KnownThing[]) => [...candidates.map(({ name }) => name), ...(candidates.length === 1 ? ["?"] : [])].join("|");
const inShort = ({ who, born, maybe }: BirthdaySaid) => `${who.type === "known" ? who.thing.name : who.type === "new" ? `+${who.name}` : (who.name ?? oneOf(who.candidates))} ${born ?? `?${maybe.join(",")}`}`;
/** Written on a Wednesday evening, unless it says otherwise. */
const EVENING = { day: "2026-12-23", late: false };
const read = (text: string, when = EVENING) => birthdaysSaid(text, when, PEOPLE).map(inShort);

type Said = [text: string, ...right: string[]];
const all = (notes: Said[], when = EVENING) => it.each(notes.map(([text, ...right]) => ({ text, right })))("$text", ({ text, right }) => expect(read(text, when)).toEqual(right));

describe("a birthday with its date", () => {
  all([
    ["Mom's birthday is March 14", "Mom 03-14"],
    ["Mom's birthday is on March 14th", "Mom 03-14"],
    ["Mom's birthday is March 14, 1950.", "Mom 1950-03-14"],
    ["moms birthday is march 14", "Mom 03-14"],
    ["mom's bday is 3/14", "Mom 03-14"],
    ["Mom’s b-day: 3/14/1950", "Mom 1950-03-14"],
    ["dana bday 3/14", "Dana Whitfield 03-14"],
    ["Dana's birthday is the 14th of March", "Dana Whitfield 03-14"],
    ["Dana's birthday is 14 March", "Dana Whitfield 03-14"],
    ["Dana's birthday: Mar 14", "Dana Whitfield 03-14"],
    ["Dana's birthday - March 14", "Dana Whitfield 03-14"],
    ["Dana's birthday (March 14) is a Sunday next year", "Dana Whitfield 03-14"],
    ["March 14 is Dana's birthday", "Dana Whitfield 03-14"],
    ["3/14 is dana's bday", "Dana Whitfield 03-14"],
    ["March 14: Dana's birthday", "Dana Whitfield 03-14"],
    ["On the 14th of March it's Dana's birthday", "Dana Whitfield 03-14"],
    ["Remember: Mar. 14 is Dana's birthday. Get her a book.", "Dana Whitfield 03-14"],
    ["Dana: birthday March 14", "Dana Whitfield 03-14"],
    ["bday dana 3/14", "Dana Whitfield 03-14"],
    ["bday carol 3/14", "Aunt Carol 03-14"],
    ["Birthday: Dana, March 14", "Dana Whitfield 03-14"],
    ["Dana's birthday is 14/3", "Dana Whitfield 03-14"],
    ["Dana's birthday is march fourteenth", "Dana Whitfield 03-14"],
    ["Dana's birthday is the twenty first of March", "Dana Whitfield 03-21"],
    ["so today I talked to mom and she said that dana's birthday is march 14th and that we should all get together and then I went to the store", "Dana Whitfield 03-14"],
    ["Dana said that Omar's birthday is May 4", "Omar Haddad 05-04"],
    ["My wife's birthday is coming up, February 11.", "Lena Fischer 02-11"],
    ["Put Dana's birthday in my calendar: March 14", "Dana Whitfield 03-14"],
    ["Aunt Carol's birthday is October 30", "Aunt Carol 10-30"],
    ["Will's birthday is July 8", "Will Tan 07-08"],
    ["Rob O'Brien's birthday is April 1, no joke", "Robert O'Brien 04-01"],
    ["Priya's birthday is on Halloween", "Priya Nair 10-31"],
    ["Nora's birthday is Christmas Day", "Nora Lind 12-25"],
    ["Need a present for Dana's birthday on March 14", "Dana Whitfield 03-14"],
    ["Sam Reyes's birthday is June 3", "Sam Reyes 06-03"],
    ["Omar has his birthday on May 4", "Omar Haddad 05-04"],
    ["Omar's birthday is on the 4th", "Omar Haddad 01-04"],
    ["Mom and Dad's anniversary is June 2, Mom's birthday is March 14", "Mom 03-14"],
    ["Dana's birthday is March 14 not 15", "Dana Whitfield 03-14"],
    // The year of the next one is no year of birth, and "37" is long ago.
    ["Mom's birthday is March 14, 2027, a Sunday", "Mom 03-14"],
    ["Grandpa's birthday is 6/2/37", "Grandpa 1937-06-02"],
  ]);
});

describe("several in one breath", () => {
  all([
    ["Dana's birthday is March 14 and Omar's is June 2", "Dana Whitfield 03-14", "Omar Haddad 06-02"],
    ["Mom's birthday is March 14, Dad's is June 2 and Leo's is July 5", "Mom 03-14", "Dad 06-02", "Leo 07-05"],
    ["Mom's birthday is March 14, dad's June 2, leo's July 5", "Mom 03-14", "Dad 06-02", "Leo 07-05"],
    ["Omar's birthday is May 4. Priya's is August 30.", "Omar Haddad 05-04", "Priya Nair 08-30"],
    ["Birthdays: Mom 3/14, Dad 6/2, Leo 7/5/2019", "Mom 03-14", "Dad 06-02", "Leo 2019-07-05"],
    ["Birthdays\nMom - March 14, 1950\nDad - June 2\nAunt Carol - Oct 30", "Mom 1950-03-14", "Dad 06-02", "Aunt Carol 10-30"],
    ["Theo and Leo's birthday is July 5", "Theo 07-05", "Leo 07-05"],
    ["Mom's birthday is March 14. Dana's birthday party is on Saturday.", "Mom 03-14", "Dana Whitfield ?12-26"],
    ["Theo turned 6 today, Leo turns 8 on Sunday", "Theo 2020-12-23", "Leo 2018-12-27"],
  ]);
});

describe("whose it is", () => {
  all([
    ["My sister's birthday is May 9", "Nora Lind 05-09"],
    ["My sister Nora's birthday is May 9", "Nora Lind 05-09"],
    ["My mother's birthday is March 14", "Mom 03-14"],
    ["Talked to Omar, his birthday is May 4", "Omar Haddad 05-04"],
    ["Omar told me his birthday is May 4", "Omar Haddad 05-04"],
    ["Had lunch with Priya. Her birthday is on the 30th of August.", "Priya Nair 08-30"],
    ["Omar came with Dana. His birthday is May 4.", "Dana Whitfield|Omar Haddad 05-04"],
    ["Sam's birthday is June 3", "Sam 06-03"],
    ["Pria's birthday is June 3", "Pria 06-03"],
    ["Tess's birthday is June 3", "+Tess 06-03"],
    ["tess's bday is june 3", "+Tess 06-03"],
    ["gwens bday is may 4, get the kayak voucher", "+Gwen 05-04"],
    ["james bday is may 4", "+James 05-04"],
    ["kids bday is may 4"],
    ["its bday season at work"],
    ["lunch w dana. his bday is may 4", "Dana Whitfield 05-04"],
    ["this bday was may 4"],
    ["My friend Tess's birthday is June 3", "+Tess 06-03"],
    ["Forgot to write down that Tess Miller's birthday is June 3", "+Tess Miller 06-03"],
    ["Bought a kite for Leo, whose birthday is on Friday", "Leo 12-25"],
    ["Saw Dana's new apartment. Her birthday is on Friday", "Dana Whitfield 12-25"],
    ["Met Dana's new boyfriend, she says her birthday is on Friday", "Dana Whitfield 12-25"],
    ["Lunch at Dana's, her birthday is on Friday", "Dana Whitfield 12-25"],
    ["Lunch with Dana and my sister, her birthday is May 9", "Dana Whitfield|Nora Lind 05-09"],
    ["Theo was ill all day. Omar called his birthday is on the 3rd", "Omar Haddad 01-03"],
    ["Pancakes with Theo and then Omar told me that his birthday is May 4", "Omar Haddad 05-04"],
    ["Lunch with Priya, she had a birthday a few days ago and nobody noticed", "Priya Nair ?"],
    ["Omar said he has a birthday on Friday", "Omar Haddad 12-25"],
    ["Called Carol. Her birthday is June 3.", "Aunt Carol 06-03"],
    ["Everyone came over, Dana too. Her birthday is June 3.", "Dana Whitfield 06-03"],
    ["Omar brought a girl from work. His birthday is June 3.", "Omar Haddad 06-03"],
    ["Dana brought a guy from work. Her birthday is June 3.", "Dana Whitfield 06-03"],
    ["Talked about Priya. Dad said her birthday is June 3.", "Priya Nair 06-03"],
    ["Dana and Priya came over. She turns 40 on Friday.", "Dana Whitfield|Priya Nair 1986-12-25"],
    // There is somebody else it may be, whom the note does not name.
    ["Lunch with Dana and her cousin, her birthday is on Friday", "Dana Whitfield|? 12-25"],
    ["Had Omar and a friend of his over. His birthday is May 4.", "Omar Haddad|? 05-04"],
    ["Dana and Tess came over. Her birthday is June 3.", "Dana Whitfield|? 06-03"],
    ["Dana came over with her cousin. She turns 40 on Friday.", "Dana Whitfield|? 1986-12-25"],
    // Of two people the last one is a guess, and then no age counts: it would put a wrong year on a page.
    ["Omar came over with Dana. Took them out for her birthday dinner", "Dana Whitfield ?12-23"],
    ["Omar came over with Dana. Took them out for her 40th birthday", "Dana Whitfield ?12-23"],
    ["Omar came over with Dana. She just turned 40."],
    ["Dana came over with her cousin. She just turned 40."],
    ["Dana came over with her cousin. Baked a cake for her birthday"],
    // Somebody else's, and nobody to look up.
    ["Finally met Dana's new boyfriend, his birthday is on Friday"],
    ["Met Dana's mom, her birthday is on Friday"],
    ["Dana's little sister came along. Her birthday is May 4."],
    ["Lunch with a woman whose birthday is on Christmas"],
    ["Lunch with the neighbor, her birthday is May 4"],
    ["The movie is about a boy named Leo whose birthday is on Christmas"],
    ["The movie is about a boy named Leo. His birthday is on Christmas."],
    ["Dana's mom's birthday is March 14"],
    ["danas moms bday was so long"],
    ["Omar said his mom's birthday is March 14"],
    ["My boss's birthday is March 14"],
    ["The dog's birthday is March 14"],
    ["The neighbor's birthday party kept us up until two"],
    ["America's birthday, fireworks at the lake"],
    // Your own.
    ["My birthday is March 14"],
    ["It's my birthday today"],
    ["Dana came to my birthday party"],
    ["Dana got me a teapot for my birthday"],
    ["Planning my birthday: Dana March 14 works, Omar can't"],
    ["My birthday: Dana March 14, Leo March 20"],
    ["Dana's birthday present for me was a teapot"],
    ["Got a birthday card from Dana"],
    ["Birthday dinner with Dana"],
    ["Happy birthday to me"],
    ["I turned 40 today"],
    ["I was born on March 14"],
  ]);
});

describe("today, and the days around it", () => {
  all([
    ["Today is Dana's birthday", "Dana Whitfield 12-23"],
    ["It's Dana's birthday", "Dana Whitfield 12-23"],
    ["It's Dana's birthday today, took her to Kasama", "Dana Whitfield 12-23"],
    ["Dana's birthday today. Cake at the office", "Dana Whitfield 12-23"],
    ["Dana's birthday is today!", "Dana Whitfield 12-23"],
    ["Today was Dana's birthday. We went to Kasama.", "Dana Whitfield 12-23"],
    ["It was Dana's birthday today", "Dana Whitfield 12-23"],
    ["today's dana's bday", "Dana Whitfield 12-23"],
    ["Happy birthday Dana!", "Dana Whitfield 12-23"],
    ["Happy birthday to Mom", "Mom 12-23"],
    ["Dana's birthday is tomorrow and I have nothing", "Dana Whitfield 12-24"],
    ["Tomorrow is Dana's birthday", "Dana Whitfield 12-24"],
    ["It's Dana's birthday tomorrow", "Dana Whitfield 12-24"],
    ["It was Dana's birthday yesterday and I forgot", "Dana Whitfield 12-22"],
    ["Forgot Dana's birthday yesterday", "Dana Whitfield 12-22"],
    ["It was Omar's birthday today at work, so there was cake", "Omar Haddad 12-23"],
    ["It was Leo's birthday today in Milwaukee", "Leo 12-23"],
    ["It was Dana's birthday on Saturday, we went to Kasama", "Dana Whitfield 12-19"],
    ["It was Dana's birthday last Saturday", "Dana Whitfield 12-19"],
    ["It was Dana's 40th on Friday", "Dana Whitfield 1986-12-18"],
    ["Nora's birthday is on Saturday and I still have no idea what to get her", "Nora Lind 12-26"],
    ["Sunday is Dana's birthday", "Dana Whitfield 12-27"],
    ["Dana's birthday was Saturday", "Dana Whitfield 12-19"],
    ["Last Saturday was Dana's birthday", "Dana Whitfield 12-19"],
    ["Dana's birthday is the day after tomorrow", "Dana Whitfield 12-25"],
    // Two days it may be.
    ["Dana's birthday is next Friday", "Dana Whitfield ?12-25,01-01"],
  ]);
});

describe("a day that is said by way of another", () => {
  all([
    ["Dana's birthday is a week from Saturday", "Dana Whitfield 01-02"],
    ["Dana's birthday is 2 weeks from tomorrow", "Dana Whitfield 01-07"],
    ["Dana's birthday is a week from now", "Dana Whitfield ?12-30"],
    ["Dana turns 40 a week from Friday", "Dana Whitfield 1987-01-01"],
    ["Mom's birthday is the day before Christmas", "Mom 12-24"],
    ["Mom's birthday is two days after Christmas", "Mom 12-27"],
    ["Mom's birthday is the day after Halloween, poor thing", "Mom 11-01"],
    ["Mom's birthday is the day before March 1", "Mom ?"],
    // Not everybody means the same day.
    ["Dana's birthday is Saturday after next", "Dana Whitfield ?01-02"],
    ["Dana's birthday is two weeks from today", "Dana Whitfield ?01-06"],
    ["Mom's birthday is a week before Christmas", "Mom ?12-18"],
    // It takes a calendar, or somebody else's birthday.
    ["Dana's birthday is the first Friday in May", "Dana Whitfield ?"],
    ["Dana's birthday is the last Friday in May", "Dana Whitfield ?"],
    ["Dana's birthday is the Monday after Easter", "Dana Whitfield ?"],
    ["Dana's birthday is Saturday in two weeks", "Dana Whitfield ?"],
    ["Mom's birthday is the day after mine", "Mom ?"],
    ["Mom's birthday is three days before mine", "Mom ?"],
    ["Mom's birthday is a week after Dad's", "Mom ?"],
    ["Dana's birthday is a month from today", "Dana Whitfield ?"],
    ["Dana's birthday is Friday the 13th", "Dana Whitfield ?"],
    // Those are said outright all the same.
    ["Dana's birthday is Saturday the 26th", "Dana Whitfield 12-26"],
    ["Dana's birthday is on Friday after work, not sure I can make it", "Dana Whitfield 12-25"],
    ["Dana's birthday is Saturday in case anyone asks", "Dana Whitfield 12-26"],
  ]);
});

describe("a day that is not quite said to be the one", () => {
  all([
    // The party, or so it seems.
    ["Dana's birthday is Saturday at Kasama", "Dana Whitfield ?12-26"],
    ["Dana's birthday is on Saturday at 7", "Dana Whitfield ?12-26"],
    ["Omar's birthday is Saturday in Milwaukee", "Omar Haddad ?12-26"],
    ["We have Dana's birthday on Saturday", "Dana Whitfield ?12-26"],
    ["Dana's birthday on Saturday, need a present", "Dana Whitfield ?12-26"],
    ["Dana's birthday on Saturday was so much fun", "Dana Whitfield ?12-19"],
    ["Forgot Dana's birthday on Saturday", "Dana Whitfield ?12-19"],
    ["It was Dana's birthday on Saturday at Kasama", "Dana Whitfield ?12-19"],
    ["Went to Dana's birthday party on Saturday", "Dana Whitfield ?12-19"],
    ["It was Dana's birthday party on Saturday", "Dana Whitfield ?12-19"],
    ["Had Dana's birthday dinner on Friday", "Dana Whitfield ?12-18"],
    ["Had to get a present for Dana's birthday on Saturday", "Dana Whitfield ?12-26"],
    ["Had to get a present for Dana's birthday party on Saturday", "Dana Whitfield ?12-26"],
    ["Went shopping for Dana's birthday party on Saturday", "Dana Whitfield ?12-26"],
    ["Booked a table for Dana's birthday dinner on Friday", "Dana Whitfield ?12-25"],
    ["Dana's birthday today at Kasama", "Dana Whitfield ?12-23"],
    ["Dana's birthday is tonight", "Dana Whitfield ?12-23"],
    ["Dana's birthday was today at the park", "Dana Whitfield ?12-23"],
    ["Bowling on Saturday, Dana's birthday", "Dana Whitfield ?12-26"],
    ["need a cake for bday dana 3/14", "Dana Whitfield ?03-14"],
    // Not that day, but near it.
    ["It's Dana's birthday eve", "Dana Whitfield ?"],
    ["It's Dana's birthday week", "Dana Whitfield ?"],
    ["It's Dana's birthday coming up", "Dana Whitfield ?"],
    ["Dana's birthday is Christmas week", "Dana Whitfield ?"],
    ["Dana's birthday is like May 4", "Dana Whitfield ?05-04"],
    ["Dana's birthday is around May 4", "Dana Whitfield ?05-04"],
    ["Happy birthday Dana, sorry I'm late", "Dana Whitfield ?"],
    ["Happy birthday to Dana tomorrow", "Dana Whitfield ?12-24"],
    // No date at all.
    ["Dana's birthday was 10/10", "Dana Whitfield ?12-23"],
    ["Dana's birthday is 10/10", "Dana Whitfield ?10-10"],
    ["Told the waiter it's Omar's birthday and got a free cake", "Omar Haddad ?12-23"],
    ["In the show it's Omar's birthday"],
    // While these are.
    ["Dana told me it's Omar's birthday today", "Omar Haddad 12-23"],
    ["Dana's birthday isn't until Friday", "Dana Whitfield 12-25"],
    ["Dana's birthday is not until May 4", "Dana Whitfield 05-04"],
    ["May 4, Dana's birthday", "Dana Whitfield 05-04"],
    ["Dana's birthday Saturday, December 26", "Dana Whitfield 12-26"],
    ["Dana's birthday was on 9/10", "Dana Whitfield 09-10"],
    ["Dana's birthday is on 10/10", "Dana Whitfield 10-10"],
  ]);
});

describe("how old somebody turns", () => {
  all([
    ["Dana turned 40 today", "Dana Whitfield 1986-12-23"],
    ["dana turns 40 today", "Dana Whitfield 1986-12-23"],
    ["Happy 40th birthday, Dana!", "Dana Whitfield 1986-12-23"],
    ["Dana's 40th birthday today", "Dana Whitfield 1986-12-23"],
    ["It's Dana's 40th!", "Dana Whitfield 1986-12-23"],
    ["Leo turned five today! He wanted a cake shaped like a digger.", "Leo 2021-12-23"],
    ["Leo is 5 today", "Leo 2021-12-23"],
    ["Grandma turned ninety-one today.", "Grandma Jo 1935-12-23"],
    ["Dana turned 40 yesterday", "Dana Whitfield 1986-12-22"],
    ["Today is Dana's birthday, she's 40", "Dana Whitfield 1986-12-23"],
    ["Mom turns 70 on March 14", "Mom 1957-03-14"],
    ["Grandma will be 90 on June 2", "Grandma Jo 1937-06-02"],
    ["Grandma's 90th is on June 2", "Grandma Jo 1937-06-02"],
    ["Dana's 40th birthday is March 14", "Dana Whitfield 1987-03-14"],
    ["Dana's 40th birthday was March 14", "Dana Whitfield 1986-03-14"],
    ["Dana's birthday is March 14, she'll be 40", "Dana Whitfield 1987-03-14"],
    ["Mom's first birthday without Dad is March 14", "Mom 03-14"],
    // Somebody new, to be asked about.
    ["Tess turns thirty on Friday", "+Tess 1996-12-25"],
    ["Tess turned 30 today, we had cake", "+Tess 1996-12-23"],
    ["Tess turned 30"],
    // Not the age of anybody.
    ["Leo turned five months today"],
    ["Leo is 5 months old today"],
    ["The oven turned 400 and the bread burned"],
    ["The house turned 100 this year"],
    ["Dana turned 2 pages at once and missed the twist"],
    ["Boston is 40 today"],
    ["Dana's mom turned 70 today"],
    // Tact.
    ["Grandpa would have turned 90 today"],
  ]);
});

describe("when somebody was born", () => {
  all([
    ["Dana was born on March 14, 1990", "Dana Whitfield 1990-03-14"],
    ["Dana was born March 14th 1990 in Omaha", "Dana Whitfield 1990-03-14"],
    ["Grandma was born on the 2nd of June, 1937, in a kitchen in Gary.", "Grandma Jo 1937-06-02"],
    ["Priya had her baby. Little Arun was born this morning at 4:12, 7 pounds 3", "+Arun 2026-12-23"],
    ["Omar's daughter Lila was born on March 14, 2025", "+Lila 2025-03-14"],
    ["Theo was born on April 25, 2019, and Leo on September 12, 2021.", "Theo 2019-04-25", "Leo 2021-09-12"],
    ["Leo was born on September 12, 2021 and Dana on May 4", "Leo 2021-09-12", "Dana Whitfield 05-04"],
    ["Grandma told me about her sister Edith, who was born on February 14, 1934", "+Edith 1934-02-14"],
    ["My friend Tess was born on March 14, 1990", "+Tess 1990-03-14"],
    ["Omar was born in Lisbon"],
    ["Priya's baby was born on March 14"],
    ["Einstein was born on March 14, 1879"],
    ["Watched a documentary about Prince. He was born June 7, 1958."],
  ]);
});

describe("a birthday without a day", () => {
  all([
    ["Dana's birthday dinner at Kasama", "Dana Whitfield ?12-23"],
    ["Went to Omar's birthday party", "Omar Haddad ?12-23"],
    ["Dana's birthday! We went bowling.", "Dana Whitfield ?12-23"],
    ["Celebrated Mom's birthday with lemon cake", "Mom ?12-23"],
    ["Got Dana a teapot for her birthday", "Dana Whitfield ?12-23"],
    ["Dana got Omar a teapot for his birthday", "Omar Haddad ?12-23"],
    ["Baked a cake for Priya's birthday", "Priya Nair ?12-23"],
    ["Drinks for Omar's 40th", "Omar Haddad ?1986-12-23"],
    ["Birthday drinks for Omar", "Omar Haddad ?12-23"],
    ["Called Grandpa for his birthday", "Grandpa ?12-23"],
    ["Called Mom to say happy birthday", "Mom ?12-23"],
    ["We had cake, it was Dana's birthday", "Dana Whitfield ?12-23"],
    ["Dana turned 40", "Dana Whitfield ?1986-12-23"],
    ["Dana's surprise party: she turned 40 and had no idea", "Dana Whitfield ?1986-12-23"],
    ["Dana turned 40 last week", "Dana Whitfield ?"],
    ["Dana is turning 40 in March", "Dana Whitfield ?"],
    ["Happy belated birthday Dana", "Dana Whitfield ?"],
    ["Dana's birthday is next week", "Dana Whitfield ?"],
    ["it's dana's birthday next week need to get her something", "Dana Whitfield ?"],
    ["Dana's birthday is coming up", "Dana Whitfield ?"],
    ["Dana's birthday is in March", "Dana Whitfield ?"],
    ["It's almost Dana's birthday", "Dana Whitfield ?"],
    ["Dana's birthday party is on Saturday", "Dana Whitfield ?12-26"],
    ["Dinner for Mom's birthday on Saturday", "Mom ?12-26"],
    ["Planning Dana's birthday party for March 14", "Dana Whitfield ?03-14"],
    ["Booked Kasama for Mom's birthday on March 14", "Mom ?03-14"],
    ["I think Mom's birthday is March 14", "Mom ?03-14"],
    ["Mom's birthday is March 14, I think", "Mom ?03-14"],
    ["Dana's birthday is March 14 or 15", "Dana Whitfield ?03-14"],
  ]);
});

describe("short, sloppy, or said out loud", () => {
  all([
    ["moms b'day is 3/14", "Mom 03-14"],
    ["dana's brithday is march 14", "Dana Whitfield 03-14"],
    ["Dana's DOB is 3/14/1986", "Dana Whitfield 1986-03-14"],
    ["Grandma's date of birth: June 2, 1937", "Grandma Jo 1937-06-02"],
    ["carols bday is oct 30", "Aunt Carol 10-30"],
    ["leo turned 5 n he loved the digger cake", "Leo ?2021-12-23"],
    ["theo turns 6 tommorow", "Theo 2020-12-24"],
    ["dana's bday is a sunday next year. march 14. booked the cabin", "Dana Whitfield 03-14"],
    ["Dana's birthday party. March 14.", "Dana Whitfield ?03-14"],
    ["Grandma's birthday is on Sunday, 91!", "Grandma Jo 1935-12-27"],
    ["Omar's birthday is on Saturday, 26 people are coming", "Omar Haddad 12-26"],
    ["It's Dana's birthday today, the big four oh, and she cried", "Dana Whitfield 1986-12-23"],
    ["Dana turned the big 4-0 today", "Dana Whitfield 1986-12-23"],
    ["Five years ago today Leo was born", "Leo 2021-12-23"],
    ["Leo was born five years ago today", "Leo 2021-12-23"],
    ["called Mom and got everybody's birthdays so Grandma is June 2nd Grandpa is February 4th and Aunt Carol is October 30th and her knee is better", "Grandma Jo 06-02", "Grandpa 02-04", "Aunt Carol 10-30"],
    ["Nora called about Leo's birthday it's on the 28th that's a Monday so they'll just have cake at home", "Leo 12-28"],
    ["Omar's birthday is on the third no wait the fourth of May", "Omar Haddad 05-04"],
    ["Dana's birthday is March 14, sorry, March 15", "Dana Whitfield 03-15"],
    ["Nora had the baby this morning at ten past four, it's a girl and they're calling her Ida", "+Ida 2026-12-23"],
    ["Priya and Omar had their baby yesterday. His name is Arun.", "+Arun 2026-12-22"],
    // Asked about.
    ["dana's bday tonight at the new place", "Dana Whitfield ?12-23"],
    ["dana's bday is the 14th?", "Dana Whitfield ?01-14"],
    ["Dana's birthday party on Saturday?", "Dana Whitfield ?12-26"],
    ["Bought three birthday cards, one for Mom and one for Omar", "Mom ?12-23", "Omar Haddad ?12-23"],
    ["Got birthday presents for Dana and Omar", "Dana Whitfield ?12-23", "Omar Haddad ?12-23"],
    ["Talked to my sister while I was cooking, she wants to go skating for her birthday", "Nora Lind ?12-23"],
    ["Grandpa showed Lena his old knives and then I asked him what he wants for his birthday", "Grandpa ?12-23"],
    // Nobody's.
    ["Leo told everyone it was his birthday today. It wasn't."],
    ["Mom & Dad's 40th. We got them a weekend at the lake."],
    ["Mom and Dad's 40th is on Saturday"],
    ["Is it Dana's birthday today?"],
    ["whens danas bday again"],
    ["whens danas bday again? she told me twice"],
    ["Priya had the baby this morning, everybody is fine"],
  ]);
});

describe("nothing to write down", () => {
  all([
    ["When is Dana's birthday?"],
    ["Is Dana's birthday March 14?"],
    ["Have to find out when Dana's birthday is"],
    ["Dana's birthday isn't March 14"],
    ["Thought it was Dana's birthday but no"],
    ["Priya and Omar's wedding anniversary is March 14"],
    ["Dana's flight is March 14"],
    ["Met Dana on March 14, 1990, or so she says"],
    ["Lunch with Dana, she turned up late"],
  ]);
});

describe("what is easily read wrong", () => {
  all([
    // When it is
    ["Last night was Dana's birthday", "Dana Whitfield ?12-22,12-23"],
    ["Dana's birthday is Wednesday", "Dana Whitfield ?12-23,12-30"],
    ["Dana turned 40 w/ cake and everything", "Dana Whitfield ?1986-12-23"],
    ["Dana's birthday, sat in the garden all evening", "Dana Whitfield ?12-23"],
    ["Dana's birthday dinner, 2nd this week", "Dana Whitfield ?"],
    ["Dana's birthday is in March 2 weeks after mine", "Dana Whitfield ?"],
    ["Dana's birthday is March 14, so dinner at Kasama. Dana's birthday is March 15.", "Dana Whitfield ?03-14,03-15"],
    // Whose it is
    ["boss's bday is 3/14"],
    ["The cat's birthday is March 14"],
    ["Cat's birthday is March 14", "Cat 03-14"],
    ["Called Dad and Nora, her birthday is May 4", "Nora Lind 05-04"],
    ["Called Mom and Omar, his birthday is May 4", "Omar Haddad 05-04"],
    // Somebody who is in no log is new to the world, or famous.
    ["Dana was born on March 14, 2056"],
    ["Prince was born on June 7, 1958"],
    ["Tess was born on March 14, 2025", "+Tess 2025-03-14"],
  ]);

  it("is a place that has a birthday", () => {
    const chicago: KnownThing = { ...someone("Chicago"), kind: "place" };
    expect(birthdaysSaid("Chicago's birthday is March 4", EVENING, [...PEOPLE, chicago])).toEqual([]);
    expect(read("Chicago's birthday is March 4")).toEqual(["+Chicago 03-04"]);
  });
});

describe("a typed answer", () => {
  it.each([
    ["March 14", "03-14"],
    ["march 14.", "03-14"],
    ["the 9th of December, 1986", "1986-12-09"],
    ["3/14/90", "1990-03-14"],
    ["On the fourteenth of March", "03-14"],
    ["yesterday", "12-22"],
    ["next Friday", null],
    ["March 14, 2056", null],
    ["March 14 or 15", null],
    ["March 14 or maybe in June", null],
    ["March 14, her mother's is in June", null],
    ["some time in spring", null],
    ["no idea", null],
  ])("%s", (typed, right) => expect(birthdayIn(typed, EVENING.day)).toBe(right));
});

describe("a note from after midnight", () => {
  const late = { day: "2026-12-24", late: true };
  all(
    [
      ["Today was Dana's birthday", "Dana Whitfield ?12-23,12-24"],
      ["Happy birthday Dana", "Dana Whitfield ?12-23,12-24"],
      ["Dana's birthday is tomorrow", "Dana Whitfield ?12-24,12-25"],
      ["Dana turned 40 today", "Dana Whitfield ?1986-12-23,1986-12-24"],
      ["Mom's birthday is March 14", "Mom 03-14"],
    ],
    late,
  );
});

/** Nobody was there because of their birthday, and it is no party. So a model never gets to see what only says when one is. */
describe("what is left of a note to read", () => {
  /** What happened. The tags go by the same words, unless there are others. */
  type Left = [text: string, told: string, about?: string];
  const left = (notes: Left[]) =>
    it.each(notes.map(([text, told, about = told]) => ({ text, told, about })))("$text", ({ text, told, about }) => expect(givenOf(text, EVENING.day, PEOPLE)).toEqual({ told, about }));
  const as = (text: string): Left => [text, text];

  describe("nothing, when that is all it says", () => {
    left([
      ["Mom's birthday is March 14", ""],
      ["Mom's birthday is March 14, 1955. Dad's is June 2.", ""],
      ["Mom's birthday is March 14 and Dad's is June 2", ""],
      ["Remember Dana's birthday is on May 4", ""],
      ["Remember: Dana's birthday is May 4, she'll be 40!", ""],
      ["Note to self: Omar's bday is 6/2", ""],
      ["Don't forget, March 14 is Mom's birthday!!", ""],
      ["Just found out that Priya's birthday is on Halloween", ""],
      ["Tess's birthday is June 3", ""],
      ["My sister's birthday is June 3", ""],
      ["My boss's birthday is March 3", ""],
      ["My sister Nora's birthday is May 9", ""],
      ["My friend Tess's birthday is June 3", ""],
      ["Mom's friend Tess's birthday is June 3", ""],
      ["Dana's son Max has his birthday on May 3", ""],
      ["Dana's little brother Max turns 5 on Friday", ""],
      ["Dana's dog's birthday is May 3", ""],
      ["The office dog's birthday is on Friday", ""],
      ["My cute old neighbor's birthday is March 3", ""],
      ["A guy at work has his birthday on Christmas", ""],
      ["Dana's birthday is a week from Saturday", ""],
      ["Mom's birthday is the day after mine", ""],
      ["The neighbor's birthday is March 3", ""],
      ["My birthday is June 3", ""],
      ["March 14 is my own birthday", ""],
      ["My 40th birthday is on Friday", ""],
      ["Dana's dog's 3rd birthday is May 3", ""],
      ["Sam's birthday is June 3", ""],
      ["Birthdays: Mom 3/14, Dad 6/2, Leo 7/5", ""],
      ["Birthdays\nMom 3/14\nDad 6/2", ""],
      ["Dana's birthday is coming up soon", ""],
      ["Dana's birthday is a Sunday next year. March 14.", ""],
      ["Dana's birthday party is on Saturday", ""],
      ["Dana turns 40 on May 4", ""],
      ["Grandpa was born on March 14, 1938", ""],
      ["Priya's birthday is next week, need a present", "", "need a present"],
      ["Priya's birthday next week, have to find a present", "", "have to find a present"],
      ["Mom's birthday this weekend, need to bake a cake", "", "need to bake a cake"],
      ["Mom's birthday is March 14. Write it down!", ""],
    ]);
  });

  describe("nothing, when it is that very day", () => {
    left([
      ["It's Mom's birthday today", ""],
      ["Today is Mom's birthday!", ""],
      ["Dana turned 40 today!", ""],
      ["Mom's birthday was yesterday", ""],
      ["Dana's birthday is today, need to call her!", "", "need to call her!"],
      ["It was Dana's birthday yesterday", ""],
      ["It was Dana's birthday on Saturday", ""],
      ["It was Dana's birthday on Saturday, have to call her", "", "have to call her"],
    ]);
  });

  describe("everything else", () => {
    left([
      ["Lunch with Sam. His birthday is on Saturday, he wants to go bowling.", "Lunch with Sam. he wants to go bowling."],
      ["Lunch with Dana, her birthday is May 4", "Lunch with Dana"],
      ["Lunch with Dana (her birthday is May 4) at Kasama", "Lunch with Dana at Kasama"],
      ["Called Mom, she's making the lemon cake for Omar's birthday on the 4th of January", "Called Mom, she's making the lemon cake"],
      ["Called Mom and she said Omar's birthday is on the 4th of January", "Called Mom and she said"],
      ["Sam told me his birthday is June 3", "Sam told me"],
      ["Add a cookbook to my gift ideas for Dana's birthday on May 4", "Add a cookbook to my gift ideas"],
      ["Picked up the cake for Mom's birthday tomorrow", "Picked up the cake"],
      ["Leo turns 5 next week, got him a kite", "got him a kite"],
      ["Lunch with Dana at Kasama\nMom's birthday is March 14\nGym", "Lunch with Dana at Kasama\nGym"],
      ["Mom's birthday is March 14\nLunch with Dana", "Lunch with Dana"],
      ["gwens bday next friday. bought a kayak voucher", "bought a kayak voucher"],
      ["Gym. Theo's birthday is June 9! Then pancakes with Nora.", "Gym. Then pancakes with Nora."],
      ["Priya's dad turns eighty on Sunday, so she is flying home", "she is flying home"],
      ["Picked up the earrings because it's Lena's birthday the day after tomorrow and now I need to hide them", "Picked up the earrings and now I need to hide them"],
      ["Have to think of something for Dad, his birthday is the 27th or the 28th of July. Pizza with Leo.", "Pizza with Leo.", "Have to think of something for Dad. Pizza with Leo."],
      ["Pizza with Leo and oh Sam's birthday drinks are on Saturday at Kasama so I need a babysitter", "Pizza with Leo and oh so I need a babysitter"],
      ["Dana's birthday is on Saturday at Kasama, bought a kite", "bought a kite"],
      ["Bought a kite for Leo, whose birthday is on Friday", "Bought a kite for Leo"],
      ["Tomorrow is my birthday. Went for a run.", "Went for a run."],
      ["slept at dana's my birthday is on friday", "slept at dana's"],
      ["Lunch with a woman whose birthday is on Christmas", "Lunch with a woman"],
      ["Lunch at Joe's, and my sister Nora's birthday is on Friday", "Lunch at Joe's"],
      ["Had lunch with the neighbor. The neighbor told me Dana's birthday is on Friday", "Had lunch with the neighbor. The neighbor told me"],
      ["Mom gave me the list. Birthdays: Mom 3/14, Dad 6/2\n\nPizza with Leo", "Mom gave me the list.\nPizza with Leo"],
    ]);
  });

  describe("in the very words it was written in", () => {
    left([
      ["Watched Seven Samurai with Omar, his bday is 2/9", "Watched Seven Samurai with Omar"],
      ["omars bday is the ninth of feb n we watched Twelve Angry Men", "we watched Twelve Angry Men"],
      ["Watched Twelve Angry Men. Ninth of February is Omar's birthday", "Watched Twelve Angry Men."],
      ["Dana's 40th is on May 4. Ran 10k, took fifty five minutes", "Ran 10k, took fifty five minutes"],
    ]);
  });

  describe("with a name for whoever is spoken of next, when they met or talked", () => {
    left([
      ["Dana's birthday is May 4. She came over and we had soup.", "Dana came over and we had soup."],
      ["Mom's birthday is March 14, she told me on the phone", "Mom told me on the phone"],
      ["Dana's birthday is May 4, had lunch with her", "had lunch with Dana"],
      ["My sister's birthday is June 3 and she just called", "My sister just called"],
      ["Lunch at Kasama. Leo turns five on Saturday and wants a kite.", "Lunch at Kasama. Leo wants a kite."],
      ["Leo turns five on Saturday and he wants a kite", "he wants a kite"],
      ["Leo turns five on Saturday and we got him a kite", "we got him a kite"],
      ["Dana's birthday is May 4, she hates surprises", "she hates surprises"],
      ["Mom's birthday is March 14 and Dana's is May 4. She came over.", "She came over."],
      ["Put in the birthdays so that's Mom on March 22nd Omar on August 8th and Dana on May 4th and all the holidays too", "Put in the birthdays and all the holidays too"],
      ["Uncle George's birthday is on New Year's Eve, and as a boy he believed that the fireworks were for him.", "as a boy he believed that the fireworks were for him."],
    ]);
  });

  describe("all of it, when the birthday may be what happened", () => {
    left(
      [
        "Today is Mom's birthday. Called her this morning.",
        "It's Dana's birthday, we all went bowling",
        "It was Dana's birthday on Saturday, we went to Kasama",
        "Dana turned 40 today! We had cake at the office.",
        "Dana's birthday dinner at Kasama, we had the tasting menu",
        "Mom's birthday was on Saturday, we took her to Kasama",
        "Mom's birthday was March 14 and we all drove up",
        "Dana's birthday last week was so much fun",
        "Dana's birthday the other day was so much fun",
        "Dana's birthday a few weeks ago was so much fun",
        "Mom's birthday week starts with pancakes",
        "Dana's birthday, December 20: cake and too much wine",
        "Nina's birthday. Tapas place downtown, too loud.",
        "Dinner for Mom's birthday on Saturday",
        "Got Dana a teapot for her birthday",
        "Mom's birthday",
        "Lunch with Dana, she turned up late",
        "Forty laps, then lunch with Dana",
      ].map(as),
    );
  });

  it("is everything next to photos, where a birthday is what is in them", () => {
    expect(givenOf("Mom's birthday is March 14", "2016-03-14", PEOPLE, true)).toEqual({ told: "Mom's birthday is March 14", about: "Mom's birthday is March 14" });
  });

  it("goes by any day in the year when an old note has no more than that", () => {
    expect(givenOf("Mom's birthday is March 14", "2019", PEOPLE).told).toBe("");
    expect(givenOf("Mom's birthday today, we had cake", "2019-05", PEOPLE).told).toBe("Mom's birthday today, we had cake");
    expect(givenOf("Mom's birthday is March 14", "05-12", PEOPLE).told).toBe("");
  });
});

/**
 * Notes by two others who did not know the rules, sixty each. `right` is what they wrote and stays that way, `now` is
 * where the rules say something else on purpose, and `met` is who is in the log because of that very note. The first
 * time, 41 and 42 of them were read right.
 */
const BY_OTHERS = JSON.parse(readFileSync(new URL("./birthdays-by-others.json", import.meta.url), "utf8")) as { written: string; text: string; right: string[]; now?: string[]; met?: string[] }[];
const THEIR_PEOPLE = [
  ...["Mom", "Dad", "Grandma", "Grandpa", "Aunt Carol", "Uncle George", "Omar Haddad", "Priya Nair", "Sam Okafor", "Sam Reyes"].map((name) => someone(name)),
  someone("Dana Whitfield", "best friend"),
  someone("Lena Fischer", "wife"),
  someone("Theo", "son"),
  someone("Mia", "daughter"),
  someone("Nora Lind", "sister"),
  someone("Leo", "nephew"),
];
describe("notes by others", () => {
  for (const { written, text, right, now, met = [] } of BY_OTHERS) {
    it(text.slice(0, 60), () => {
      const [day = "", time = ""] = written.split(" ");
      const said = birthdaysSaid(text, { day, late: time < "04:00" }, [...THEIR_PEOPLE, ...met.map((name) => someone(name))])
        // Without a day there is nothing to ask about somebody new.
        .filter(({ who, born }) => who.type !== "new" || born !== null)
        // They did not have to say which days to offer, nor who is new.
        .map((one) => inShort(one).replace(/^\+/, "").replace(/\?.*/, "?"));
      expect(said.sort()).toEqual([...(now ?? right)].sort());
    });
  }
});
