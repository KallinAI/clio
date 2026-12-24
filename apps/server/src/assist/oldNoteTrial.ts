import type { ReadNote } from "@forget-me-not/schema";
import { isLong } from "./longNote.ts";
import { literally, norm, SMALL, words } from "./match.ts";
import type { LogNames } from "./oldNote.ts";

/**
 * Made-up parts of old notes, each with what is right to read out of it,
 * written down before a model saw them. Most of the notes were made up by a
 * small model that was asked for messy ones.
 */

export interface TrialOldNote {
  date: string;
  text: string;
  /**
   * What has to come out of it: "with Sam", "with Ben :call", "ate short rib :loved".
   * Someone is there in person unless it says otherwise, "*" is any reaction, and
   * no reaction means that none may be made up. With "?" in front it may be there.
   * Anything else that comes out is made up.
   */
  right: string[];
  /** How many entries it may be. One, unless it says otherwise. */
  entries: [least: number, most: number];
  /** What it has to be called after: beginnings of words, of which one has to be in a title of its entries, "run|mile". */
  titles?: string[];
  /** What only came up, and must be in none of its titles. */
  notTitles?: string[];
}

/** A small log, with two people called Sam. */
export const TRIAL_NAMES: LogNames = {
  people: [
    { name: "Grandma Jo", aliases: ["Grandma"] },
    { name: "Sam Okafor", aliases: [] },
    { name: "Sam Reyes", aliases: [] },
    { name: "Priya Nair", aliases: [] },
    { name: "Dana Whitfield", aliases: [] },
  ],
  places: [
    { name: "Joe's Diner", aliases: ["Joe's"] },
    { name: "Riverside Park", aliases: [] },
  ],
  tags: ["birthday", "trip"],
};

const old = (date: string, text: string, right: string[], entries: [number, number] = [1, 1]): TrialOldNote => ({ date, text, right, entries });

export const TRIAL_OLD_NOTES: TrialOldNote[] = [
  old("2024-10-03", "Dinner w/ Chloe & Ben. Ate at The Rusty Spoon. Fish & chips, tbh it was okay. More like meh.", ["with Chloe", "with Ben", "at The Rusty Spoon", "ate fish & chips :fine"]),
  old("2024-10-07", "Friday night at Bistro Lumiere. Just me and Sarah. Ordered the Coq au vin, very good. Needed the wine tho.", ["with Sarah", "at Bistro Lumiere", "ate coq au vin :liked/loved", "?drank wine :*"]),
  old("2024-10-11", 'Family gathering, Mom, Uncle David, and cousins. Tried that new place, "Spice Route." Curry was intense, loved it. Too loud for proper conversation though.', ["with Mom", "with Uncle David", "at Spice Route :*", "ate curry :loved"]),
  old("2024-10-18", "Just grabbed a quick bite at Joe's Diner. Late night. Bacon and eggs. Same as always. Reliable, I guess.", ["at Joe's Diner :*", "ate bacon and eggs :*"]),
  old("2024-10-22", 'Date with Liam. Fancy place, Le Fleur. Steak, perfect medium rare. He said the ambiance was like in "Midnight in Paris." Nice.', ["with Liam", "at Le Fleur :*", "ate steak :*", "?mentioned Midnight in Paris"]),
  old("2024-10-28", "Work dinner thing. Karen, Mike, and myself. Italian place downtown. Pasta was bland. Felt forced to eat it all. So dull.", ["with Karen", "with Mike", "ate pasta :disliked/fine"]),
  old("2024-11-01", 'Solo mission tonight. Found a tiny Thai place off 5th St. Pad Thai was amazing. Pure bliss. Felt like watching a perfect slice of "Spirited Away."', ["ate pad thai :loved", "?mentioned Spirited Away"]),
  old("2024-11-08", "Sarah and I revisited The Rusty Spoon. Same food, different mood? Chloe wasn't there. We just talked. Less about food, more about... stuff.", ["with Sarah", "at The Rusty Spoon", "?mentioned Chloe"]),
  old("2023-10-03", "Cousin Sarah came over today, nice catching up. Felt like ages since we all got together. Had to call Liam later too, quick chat.", ["with Sarah", "with Liam :call"], [1, 2]),
  old("2023-10-08", "Aunt Carol's birthday! Took us all to The Corner Bistro. So much noise, but good noise. Needed that family time.", ["with Aunt Carol", "at The Corner Bistro :*"]),
  old("2023-10-15", "Had a long call with Maya. She's so busy with work, bless her heart. Wish I could visit her more often, but schedules don't align.", ["with Maya :call"]),
  old("2023-10-22", "Visited Ben last weekend. He's finally reading that Murakami book I recommended. We went to see 'Dune' at the Rialto.", ["with Ben", "watched Dune :movie", "at Rialto", "?mentioned Murakami"], [1, 2]),
  old("2023-11-01", "Thinking about birthdays coming up for Chloe and Jess. Maybe organize a group thing next month. Need to check dates.", ["?mentioned Chloe", "?mentioned Jess"]),
  old("2023-11-09", "Quick call with Mom on Sunday. Everything seems fine, just the usual. She mentioned Mrs. Henderson's garden is amazing this year.", ["with Mom :call", "?mentioned Mrs. Henderson"]),
  old("2023-11-18", "Ran into Alex downtown. Small chat, nothing big, but nice seeing a familiar face. Plans to see that new 'Parasite' sequel next week if I can swing it.", ["with Alex", "?mentioned Parasite"]),
  old("2024-03-03", "ugh, Dune part two was…epic. Visually stunning, def a must-see. Still processing the sheer scale of it all.", ["watched Dune part two :movie *"]),
  old("2024-03-10", "Finished Where the Crawdads Sing. So much more than I expected. Felt heavy, really resonated with the quiet moments.", ["read Where the Crawdads Sing :book finished *"]),
  old("2024-03-18", "Saw The Lumineers last night. So much better live than on vinyl. Energy was insane. Needed that dose of raw music.", ["?listened The Lumineers :*", "?watched The Lumineers :*", "?mentioned The Lumineers"]),
  old("2024-04-15", "Dinner at The Blue Door. Decent, but the service was slow. Needed something more exciting, like maybe a good indie film instead.", ["at The Blue Door :*"]),
  old("2024-05-05", "Finally caught the new season of Succession. Roy is just... magnificent in his misery. Can't wait to see what drama next.", ["watched Succession :tv *", "?mentioned Roy"]),
  old("2024-10-12", "Jen & Mike at The Blue Plate, had pasta, good wine", ["with Jen", "with Mike", "at The Blue Plate", "ate pasta", "?drank wine :*"]),
  old("2024-10-18", 'Big night, us & Chris, tried that new place, "Ode to Joy," steak', ["with Chris", "at Ode to Joy", "ate steak"]),
  old("2024-10-21", 'Just coffee w/ Liam, discussed "Dune," very long', ["with Liam", "drank coffee", "?mentioned Dune"]),
  old("2024-10-25", "Dinner out, Anna & me, fancy place, risotto, felt dressy", ["with Anna", "ate risotto"]),
  old("2024-10-29", 'Quick takeout, just pizza tonight, ate while watching "Inception,"', ["ate pizza", "watched Inception :movie"], [1, 2]),
  old("2024-11-04", "Met David at Joe's Diner, late lunch, burger, discussed Gatsby", ["with David", "at Joe's Diner", "ate burger", "?mentioned Gatsby"]),
  old("2024-03-12", "Saw Sarah & Tom, good to see 'em", ["with Sarah", "with Tom"]),
  old("2024-04-10", "Visited Grandma, brought her lilies, she needs a nap", ["with Grandma Jo"]),
  old("2024-04-19", "Mark’s visit, brought that old copy of Moby Dick", ["with Mark", "?mentioned Moby Dick"]),
  old("2024-04-27", "Phone chat with Ben, work stress, kinda draining", ["with Ben :call"]),
  old("2024-03-22", "Concert at The Roxy, The Strokes, loud but fun", ["at The Roxy :*", "?listened The Strokes :*", "?watched The Strokes :*", "?mentioned The Strokes"]),
  old("2019-05-12", "dinner w/ Sam at Joe's, short rib was amazing.", ["with Sam", "at Joe's Diner", "ate short rib :loved"]),
  old("2019-05-15", "Thai food at Siam, Anya, pad see ew.", ["with Anya", "at Siam", "ate pad see ew", "?ate Thai food"]),
  old("2021-03-14", "Dinner @ The Rusty Ladle. Liam, Sarah, me.\nSteak for me, fish for Liam. Sarah had pasta.\nNeed to book somewhere fancier soon.", ["with Liam", "with Sarah", "at The Rusty Ladle", "ate steak", "?ate fish", "?ate pasta"]),
  old("2021-03-17", "Quick bite at Joe's Diner. Just Chloe and I.\nCoffee first, then burger. Kinda rushed.\nMovie night planned for Fri - saw Dune trailer again.", ["with Chloe", "at Joe's Diner", "drank coffee", "ate burger", "?mentioned Dune"]),
  old("2021-03-16", "Leo's bday! Made it happen, took him to Blockbuster (still there!).\nGifts were great. He loved the new Lego set.\nExhausted, but worth it.", ["with Leo", "at Blockbuster", "?mentioned Lego"]),
  old("2021-04-05", "Call with Jess. She's moving next month! Wish her luck.\nShould we plan a small farewell get-together? Maybe at Joe's Pizza?\nTo-do: research good gifts for her.", ["with Jess :call", "?mentioned Joe's Pizza"]),
  old("2021-03-14", "Dune (film) - wow. massive scope. sandworms are everything.\nMet Sarah for coffee at Blue Bottle. Discussed The Secret History. Needs a re-read, maybe.", ["watched Dune :movie *", "with Sarah", "at Blue Bottle", "drank coffee", "?mentioned The Secret History"], [2, 2]),
  old("2021-03-28", "Watched the pilot of Severance. Mind blown. creepy office vibes. Obsessed already.\nDinner at The Cheesecake Factory. Predictable, but reliable. 😂\nNeed to find a good sci-fi read to contrast the TV. Maybe something classic like Foundation.", ["watched Severance :tv *", "at The Cheesecake Factory :*", "?mentioned Foundation"], [2, 2]),
  old("2021-04-01", "Godzilla vs. Kong was... loud. Visually insane, I guess. More spectacle than substance.\nLiam recommended Parasite. Saw it last night. Brutal but brilliant. Talk for ages.\nQuick run to Whole Foods. Forgot milk again.", ["watched Godzilla vs. Kong :movie *", "watched Parasite :movie *", "?at Whole Foods", "?mentioned Liam"], [2, 3]),
  old("2023-10-05", "Le Jules Verne. Colette, Pierre. Croissants def! Steak frites. Good wine, surprisingly.", ["at Le Jules Verne", "with Colette", "with Pierre", "ate croissants :*", "ate steak frites", "?drank wine :*"]),
  old("2023-10-08", "Chez Janou. Marcus, Jess. Tapas all night. Grilled octopus was amazing. Laughter.", ["at Chez Janou", "with Marcus", "with Jess", "ate grilled octopus :loved", "?ate tapas"]),
  old("2023-10-09", "Café de Flore. Morning coffee/croissant only. Just me. People watching, Paris vibe.", ["at Café de Flore :*", "drank coffee", "ate croissant"]),
  old("2024-03-01", "Tivoli Gardens. Saw 'Amelie' (the movie, not the person lol) - kinda sweet, but predictable. With Elara.", ["at Tivoli Gardens", "watched Amelie :movie *", "with Elara"]),
  old("2024-03-07", "A small indie cinema. Saw 'Parasite' again. So brilliant, still gets me. Just me. Needs rewatch.", ["watched Parasite :movie *"]),
  old("2024-01-03", "Sarah & me. The Rusty Spoon. Mac & cheese. Good wine.", ["with Sarah", "at The Rusty Spoon", "ate mac & cheese", "?drank wine :*"]),
  old("2024-01-10", "Tom. Le Bernardin. Sea bass. $$$", ["with Tom", "at Le Bernardin", "ate sea bass"]),
  old("2024-02-14", "Friends? No, just Mark. Burger joint downtown. Fries were weird.", ["with Mark", "ate fries :*"]),
  old("2023-12-12", "saw The Holdovers. Loved it. Paul Giamatti is gold.\nfinished The Secret History. predictable ending tho.", ["watched The Holdovers :movie loved", "read The Secret History :book finished *", "?mentioned Paul Giamatti"], [2, 2]),
  old("2018-06", "Moved to Chicago. Stayed with Priya for two weeks until the apartment was ready.", ["with Priya Nair", "?at Chicago", "?mentioned Chicago"], [1, 2]),
  old("2017", "Quit smoking. Ran my first half marathon.", [], [1, 2]),
  old("2015-09", "Grandpa's funeral. Everyone came, even Uncle Rob from Denver.", ["with Uncle Rob", "?mentioned Grandpa", "?mentioned Denver"]),
  old("2019-12-31", "NYE at Dana's. Too much champagne. Sam Okafor did his magic tricks again.", ["with Dana Whitfield", "with Sam Okafor", "drank champagne"]),
  old("2024-10-03", "Dinner w/ Sarah & Mark. Tried The Gilded Spoon. Too formal for us, tbh. Had steak, it was good tho.", ["with Sarah", "with Mark", "at The Gilded Spoon :*", "ate steak :liked"]),
  old("2024-10-07", 'Movie night w/ Liam. Saw "Dune" again. Watched it at AMC. Ordered pizza, pepperoni only. basic.', ["with Liam", "watched Dune :movie", "at AMC", "ate pizza :*"], [1, 2]),
  old("2024-10-10", "Quick bite at Joe's Diner. Just coffee and a blueberry scone for breakfast. Felt productive.", ["at Joe's Diner", "drank coffee", "ate blueberry scone"]),
  old("2024-10-15", 'Had dinner with Chloe. Went to a place called "The Rusty Ladle." Ordered spaghetti, felt like a splurge.', ["with Chloe", "at The Rusty Ladle", "ate spaghetti"]),
  old("2024-10-21", "Errands then dinner at a place off the beaten path near Central Park. Just some tacos. Needed something light.", ["ate tacos", "?mentioned Central Park"]),
  old("2024-10-28", "Weekend w/ family. Big spread at home, Mom’s lasagna. Nothing fancier than that.", ["ate lasagna :*", "?with Mom", "?mentioned Mom"]),
  old("2024-11-02", 'Trying out that new spot, "Flora & Vine." Had some bruschetta, nice ambiance. Might be worth going back to.', ["at Flora & Vine :*", "ate bruschetta :*"]),
  old("2023-10-03", "Saw Liam and Sarah today. Felt good to just chill, no big plans.", ["with Liam", "with Sarah"]),
  old("2023-10-08", 'Birthday for Chloe. Went to "The Rusty Spoon," kinda loud but fun.', ["with Chloe", "at The Rusty Spoon :*"]),
  old("2023-10-15", "Called Aunt Carol. She's doing well, just busy with her garden.", ["with Aunt Carol :call"]),
  old("2023-10-20", "Mark's coming over next week. Excited for a proper catch-up.", ["?mentioned Mark"]),
  old("2023-10-27", "Quick visit from Ben. We rewatched The Grand Budapest Hotel. lol", ["with Ben", "watched The Grand Budapest Hotel :movie"]),
  old("2023-10-31", "Family dinner Sunday. Mom made that weird casserole again. Still love it tho.", ["with Mom", "ate casserole :loved/liked"]),
  old("2024-10-03", 'Just saw that new Christopher Nolan flick, "Interstellar 2". Mind blown. Visually insane, though felt a bit rushed at the end. Need to see it again.', ["watched Interstellar 2 :movie *", "?mentioned Christopher Nolan"]),
  old("2024-10-12", "Finished \"Dune\" book. Wow. Herbert's world-building is next level. Felt like I was in Arrakis. So much more depth than the movie, honestly.", ["read Dune :book finished *", "?mentioned Herbert", "?mentioned Arrakis"]),
  old("2024-10-18", "Went to see the Swift concert last night. Amazing energy. Taylor was flawless, best opening act I've seen in ages. Still buzzing.", ["?listened Swift :*", "?watched Swift :*", "?mentioned Taylor", "?mentioned Swift", "?listened Taylor Swift :*", "?watched Taylor Swift :*", "?mentioned Taylor Swift"]),
  old("2024-10-22", "Read some reviews for \"The Martian\" adaptation. Sounds good, but I'm worried it'll lack the grit of the book. Hope it captures Mark Watney's humor.", ["?mentioned The Martian", "?mentioned Mark Watney"]),
  old("2024-10-27", 'Tried "The Grand Budapest Hotel" again. Pure Wes Anderson perfection. That color palette tho... just chef\'s kiss.', ["watched The Grand Budapest Hotel :movie *", "?mentioned Wes Anderson"]),
  old("2024-11-01", 'Started "Succession" again. Still obsessed. The way they dissect family dynamics is masterful. Can\'t look away.', ["watched Succession :tv *"]),
  old("2024-11-05", 'Finally saw "Parasite." Gut punch. So clever, the social commentary is brutal. Need to rewatch to catch all the nuance.', ["watched Parasite :movie *"]),
  old("2024-11-13", 'Thinking about going to see "Blade Runner 2049" again. Always worth the double feature. Maybe grab coffee at The Daily Grind beforehand.', ["?mentioned Blade Runner 2049", "?mentioned The Daily Grind"]),
  old("2024-04-10", "Liam & Sarah, The Rusty Lad, fish & chips, okay", ["with Liam", "with Sarah", "at The Rusty Lad :*", "ate fish & chips :*"]),
  old("2024-04-11", "Just me, quick bite at Joe's Diner, burger, meh", ["at Joe's Diner :*", "ate burger :fine"]),
  old("2024-04-12", "Chloe, we went to 'Midnight Rendezvous', pasta, kinda pricey", ["with Chloe", "at Midnight Rendezvous :*", "ate pasta"]),
  old("2024-04-13", "Mum, dinner at home, roast chicken, tasted good", ["with Mum", "ate roast chicken :liked"]),
  old("2024-04-15", "Mike, 'The Globe', steak, good wine, long chat", ["with Mike", "at The Globe", "ate steak", "?drank wine :*"]),
  old("2024-04-17", "Liam again, fancy place, 'Le Fleur', seabass, fancy", ["with Liam", "at Le Fleur :*", "ate seabass"]),
  old("2024-04-19", "Sarah, trying that new place, 'Spice Route', curry, too spicy", ["with Sarah", "at Spice Route", "ate curry :*"]),
  old("2024-10-15", "Saw Sarah and Tom at The Rusty Mug", ["with Sarah", "with Tom", "at The Rusty Mug"]),
  old("2024-10-18", "Quick call with Aunt Carol, feeling blah", ["with Aunt Carol :call"]),
  old("2024-10-22", "Liam’s birthday dinner, went to Joe's Diner", ["with Liam", "at Joe's Diner"]),
  old("2024-11-01", "Visited Mia, she's reading 'Dune' again", ["with Mia", "?mentioned Dune"]),
  old("2024-11-05", "Call from Ben, about that new film", ["with Ben :call"]),
  old("2024-11-10", "Weekend catch-up with everyone, so loud", []),
  old("2024-11-17", "Uncle George's visit, brought brownies", ["with Uncle George", "?ate brownies"]),
  old("2024-11-25", "Dinner at The Corner Bistro, nice weather", ["at The Corner Bistro"]),
  old("2024-11-19", 'Finished "Project Hail Mary," loved the sci-fi stuff', ["read Project Hail Mary :book finished *"]),
  old("2024-12-05", "Concert at Bluebird, Leo's set was fire", ["at Bluebird", "?with Leo", "?mentioned Leo", "?listened Leo :*", "?watched Leo :*"]),
  old("2024-01-18", "Friday night at The Spotted Pig, decent burger", ["at The Spotted Pig", "ate burger :*"]),
  old("2019-05-08", "Steak at The Grill, Anya, ribeye w/ truffle fries.", ["with Anya", "at The Grill", "ate ribeye", "?ate steak", "?ate truffle fries"]),
  old("2019-05-11", "Late night pizza, Benny's, pepperoni, kinda greasy.", ["at Benny's", "ate pizza :*"]),
  old("2019-05-14", "Bistro downtown, Liam, salmon, good wine.", ["with Liam", "ate salmon", "?drank wine :*"]),
  old("2019-05-16", "Sushi night w/ Chloe, Umi, spicy tuna, amazing rolls.", ["with Chloe", "at Umi", "ate spicy tuna :*", "?ate sushi :*", "?ate rolls :*"]),
  old("2019-05-22", "Burgers w/ Ben, Shake Shack, classic cheeseburger.", ["with Ben", "at Shake Shack", "ate cheeseburger", "?ate burgers"]),
  old("2023-05-03", "Sarah's bday dinner @ The Rusty Anchor. Huge mess.", ["with Sarah", "at The Rusty Anchor"]),
  old("2023-05-10", "Call w/ Aunt Carol, she needs a new plumber ASAP.", ["with Aunt Carol :call"]),
  old("2023-05-18", "Ben's grad party - so loud. Saw Mark.", ["with Mark", "?with Ben", "?mentioned Ben"]),
  old("2023-06-12", "Grandma's house, baking disaster but fun.", ["with Grandma Jo", "?at Grandma's house"]),
  old("2019-05-24", "Book club met. Sarah read 'Circe'. Good vibes.", ["with Sarah", "?mentioned Circe"]),
  old("2019-06-07", "Dinner w/ Mia at Bluebird. Tried the truffle pasta. 🍝", ["with Mia", "at Bluebird", "ate truffle pasta"]),
  old("2021-03-14", "Dinner w/ Sarah & Ben.\nTried that new Thai place, 'Siam Spice'. Pretty good, Pad Thai was decent.\nHad to drive ages.", ["with Sarah", "with Ben", "at Siam Spice :*", "ate pad thai :*"]),
  old("2021-03-16", "Just me & Liam tonight.\nWent to The Rusty Mug. Super pub vibe.\nOrdered fish & chips. Bit greasy tbh.\nWatched 'Dune' after. Epic film.", ["with Liam", "at The Rusty Mug :*", "ate fish & chips :*", "watched Dune :movie *"], [1, 2]),
  old("2021-03-18", "Dinner w/ Chloe.\nFancy night at 'Le Fleur'.\nOrdered duck confit. Amazing. She loved it.\nFelt a bit rushed, though.", ["with Chloe", "at Le Fleur", "ate duck confit :loved"]),
  old("2021-03-20", "Quick bite with Maya.\nGrabbed something fast at 'Burger Barn'. Just a basic cheeseburger.\nSuper tired, didn't much talk.", ["with Maya", "at Burger Barn", "ate cheeseburger :*"]),
  old("2021-03-22", "Group dinner w/ Jess, Tom, & Mark.\nDecided on 'Taco Town'. Needed tacos.\nOrdered al pastor. Good company, loud place.\nNeed to try their veggie options next time.", ["with Jess", "with Tom", "with Mark", "at Taco Town :*", "ate al pastor", "?ate tacos"]),
  old("2021-03-28", "Dinner w/ Aunt Carol.\nWent to 'The Country Bistro'.\nSteak, medium rare. Good wine pairing.\nTalked about that new book, 'The Midnight Library'.", ["with Aunt Carol", "at The Country Bistro", "ate steak", "?drank wine :*", "?mentioned The Midnight Library"]),
  old("2021-03-14", "Sarah's bday tonight. Tried that new place, \"The Rusty Anchor.\" Not bad, tbh.\nCalled Ben after work. He's still struggling with the new gig.", ["with Sarah", "at The Rusty Anchor :*", "with Ben :call"], [2, 2]),
  old("2021-03-17", "Mom visited. Brought those lemon cookies again. So sweet.\nWatched the premiere of \"Dune\" again. Needed a palate cleanser after work.", ["with Mom", "watched Dune :movie", "?ate lemon cookies :*"], [1, 2]),
  old("2021-03-22", 'Chloe came over. We watched "When Harry Met Sally." So nostalgic.\nQuick phone chat with Mark. Catch up on the latest chaos.', ["with Chloe", "watched When Harry Met Sally :movie *", "with Mark :call"], [2, 2]),
  old("2021-03-28", "Big family dinner at Grandma's. Aunt Linda brought a mountain of potato salad. 😅\nNeed to call Jess next week, missed her call.", ["with Grandma Jo", "with Aunt Linda", "?ate potato salad", "?mentioned Jess"]),
  old("2021-04-02", "Weekend trip with Mike and Tom. Hit up that dive bar, \"O'Malley's.\" Good vibes.\nFinished reading the last chapter of \"The Secret History.\" Wow.", ["with Mike", "with Tom", "at O'Malley's :*", "read The Secret History :book finished *"], [2, 2]),
  old("2021-04-05", "Quick call from Dad. Asking about work stress again. Tell him I'm managing.\nDentist appointment tomorrow. Ugh.", ["with Dad :call"]),
  old("2021-03-14", "watched Dune on HBO. Mind blown. Visually insane.\nread first 3 chapters of Project Hail Mary. Love the voice.\nneed to check out that new indie show on Neon.", ["watched Dune :movie *", "read Project Hail Mary :book *"], [2, 2]),
  old("2021-03-17", "saw Taylor Swift concert. EPIC. Still buzzing.\ndinner at The Ivy. Decent, tbh.\nrewatched Arrival. Always good. Deep stuff.", ["at The Ivy :*", "watched Arrival :movie *", "?listened Taylor Swift :*", "?watched Taylor Swift :*", "?mentioned Taylor Swift"], [3, 3]),
  old("2021-03-22", "finished Where the Crawdads Sing. Emotional rollercoaster.\nsaw The Batman marathon. Slow, but got it.\ncall Maya about the book club next week.", ["read Where the Crawdads Sing :book finished *", "watched The Batman :movie *", "?mentioned Maya"], [2, 2]),
  old("2021-03-28", "Went to a small jazz club downtown. Killer saxophone player.\nstarted Ted Lasso again. Comfort food.\nThe Seven Husbands of Evelyn Hugo - good read, predictable ending.", ["watched Ted Lasso :tv *", "read The Seven Husbands of Evelyn Hugo :book *"], [3, 3]),
  old("2021-04-01", "Finally saw Spider-Man: Into the Spider-Verse. Best animation ever.\ncoffee at Blue Bottle. Needed the caffeine boost.\nthinking about rewatching Eternal Sunshine.", ["watched Spider-Man: Into the Spider-Verse :movie *", "at Blue Bottle", "drank coffee", "?mentioned Eternal Sunshine"], [2, 2]),
  old("2024-04-01", "Bistro du Monde. Steak frites w/ Sophie. Good wine, maybe too much.", ["at Bistro du Monde", "with Sophie", "ate steak frites", "?drank wine :*"]),
  old("2024-04-02", "Le Cinq. Lobster bisque, Julian too. Fancy. Felt pricey.", ["at Le Cinq :*", "with Julian", "ate lobster bisque"]),
  old("2024-04-05", "Chez Janou. Moussaka, Chloe. Very cozy, nice vibe.", ["at Chez Janou :*", "with Chloe", "ate moussaka"]),
  old("2024-04-07", "Le Jules Verne. Tiny bites, dramatic views. Sam & I. Worth the hype, tbh.", ["at Le Jules Verne :*", "with Sam"]),
  old("2023-06-01", "Mom’s place. Huge BBQ. Saw Aunt Carol, Uncle Mike. Good catch.", ["with Aunt Carol", "with Uncle Mike", "?with Mom", "?at Mom's place", "?ate BBQ"]),
  old("2023-06-03", "Diner. Met Jess for coffee. Talked ages about grad stuff.", ["with Jess", "drank coffee"]),
  old("2023-06-05", "Sarah's house. Birthday! Bought her that new novel by Elena Ferrante. So much catching up.", ["with Sarah", "?at Sarah's house", "?mentioned Elena Ferrante"]),
  old("2023-06-07", "Central Park. Quick walk. Called Liam while there. Wish he could be here.", ["at Central Park", "with Liam :call"], [1, 2]),
  old("2023-06-10", "The Rusty Mug. Went with the crew (Ben, Chloe). Watched Guardians of the Galaxy.", ["at The Rusty Mug", "with Ben", "with Chloe", "watched Guardians of the Galaxy :movie"], [1, 2]),
  old("2024-04-03", "Argyll Film Theatre. Watched 'Arrival'. Mind blown, seriously good sci-fi. Met Sarah at the lobby.", ["at Argyll Film Theatre", "watched Arrival :movie *", "with Sarah"], [1, 2]),
  old("2024-04-05", "Bookshop on Victoria St. Found a used copy of 'Dune'. Felt like a bargain. Grabbed coffee at BrewDog.", ["at BrewDog", "drank coffee", "?at Bookshop on Victoria St", "?mentioned Dune"], [1, 2]),
  old("2024-04-07", "Assembly Hall. Saw 'Hamilton' (tour). Energetic, but the choreography felt a bit repetitive. Chloe joined me.", ["at Assembly Hall", "watched Hamilton :*", "with Chloe"]),
  old("2024-04-10", "Film Festival screening. Watched 'Parasite' (again, haha). Perfect ending. Met Jamie afterward.", ["watched Parasite :movie *", "with Jamie"], [1, 2]),
  old("2024-01-18", "Sushi at Umi. Clara, Ben. Tuna roll was huge.", ["at Umi", "with Clara", "with Ben", "ate tuna roll :*", "?ate sushi"]),
  old("2024-01-29", "Thai place downtown. Sarah, me. Pad See Ew. So good.", ["with Sarah", "ate pad see ew :loved/liked"]),
  old("2024-02-03", "Fancy spot, 'The Gilded Spoon'. Just Jen. Steak. Expensive.", ["at The Gilded Spoon", "with Jen", "ate steak"]),
  old("2024-02-14", "Valentine's - Bistro Fleur. Mark & I. Lobster.", ["at Bistro Fleur", "with Mark", "ate lobster"]),
  old("2024-03-22", "Home cooking. Tried that new recipe from 'Good Eats' blog. Pasta.", ["ate pasta", "?mentioned Good Eats"]),
  old("2024-06-21", "Tried 'Spice Route' for curry. Amira, Riya. Very spicy!", ["at Spice Route", "with Amira", "with Riya", "ate curry :*"]),
  old("2023-03", "Aisha's B-day, took her out. Loved 'The Grand Cinema'.", ["with Aisha", "at The Grand Cinema :*"]),
  old("2023-05", "Huge reunion at the Miller place. Everyone there.", ["?at the Miller place"]),
  old("2023-06-03", "Ran into Dave at Whole Foods.", ["with Dave", "at Whole Foods"]),
  old("2023-08", "Friend trip! Visiting Jess & Sam.", ["with Jess", "with Sam"]),
  old("2023-11", "Christmas planning calls with the gang.", []),
  old("2023-12-01", "Quick call with Aunt Carol. She misses me.", ["with Aunt Carol :call"]),
  old("2023-10", "Met Liam at The Rusty Mug. kinda awkward.", ["with Liam", "at The Rusty Mug"]),
  old("2024-02-03", "finished 'Dune' book. needed the screen adaptation first.", ["read Dune :book finished"]),
  old("2024-06-10", "met Chloe. talked about obscure sci-fi.", ["with Chloe"]),
  old("2024-09-05", 'tried new place, "The Daily Grind". coffee was meh.', ["at The Daily Grind", "drank coffee :fine/disliked"]),
  old("2024-09", "Concert at Madison Square Garden. Florence + The Machine. powerful voice.", ["at Madison Square Garden", "?listened Florence + The Machine :*", "?watched Florence + The Machine :*", "?mentioned Florence + The Machine"]),
];

/** Kept apart: tried once, before anything is learned from them. */
export const UNSEEN_OLD_NOTES: TrialOldNote[] = [
  old("2019-05-12", "Thai place, Pad See Ew good.", ["ate Pad See Ew :liked"]),
  old("2019-05-14", "Call from Aunt Carol, complaining about the weather.", ["with Aunt Carol :call"]),
  old("2019-05-16", "Finished \"Where the Crawdads Sing.\" Bit sad.", ["read Where the Crawdads Sing :book finished *"]),
  old("2019-05-18", "Movie night, watched \"Knives Out.\" popcorn devoured.", ["watched Knives Out :movie *", "?ate popcorn :*"]),
  old("2019-05-21", "Lunch with Sarah, talked about travel plans.", ["with Sarah"]),
  old("2019-05-24", "Tried that new bakery, sourdough amazing.", ["ate sourdough :loved"]),
  old("2019-05-12", "Thai food at Siam, late.", ["at Siam", "?ate Thai food"]),
  old("2019-05-14", "Mum called, stressed about work.", ["with Mum :call"]),
  old("2019-05-16", "Game night w/ Chloe. Mario Kart chaos.", ["with Chloe", "played Mario Kart :game *"]),
  old("2019-05-18", "Watched Dune, intense.", ["watched Dune :movie *"]),
  old("2019-05-20", "Coffee at The Grind, ran into Liam.", ["at The Grind", "drank coffee", "with Liam"]),
  old("2019-05-22", "Grandma came over, made too much cake.", ["with Grandma Jo", "?ate cake :*"]),
  old("2019-05-12", "Burrito place. Kids melted.", ["?ate burrito"]),
  old("2019-05-14", "Leo's soccer practice. Muddy.", ["?with Leo"]),
  old("2019-05-16", "Nana's lasagna. Good nap.", ["ate lasagna", "?with Nana"]),
  old("2019-05-18", "Toy Story marathon. Loud.", ["watched Toy Story :movie *"]),
  old("2019-05-20", "Park. Chloe tripped.", ["with Chloe"]),
  old("2019-05-22", "Phone call from Aunt Carol. Talked about school.", ["with Aunt Carol :call"]),
  old("2019-05-12", "late shift. Thai place, Pad Kee Mao. Tired.", ["ate Pad Kee Mao"], [1, 2]),
  old("2019-05-15", "call from Aunt Carol re: garden. microwaved pizza, reruns of Friends.", ["with Aunt Carol :call", "ate pizza", "watched Friends :tv *"], [1, 3]),
  old("2019-05-18", "Maya over for drinks. watched Inception. messy kitchen.", ["with Maya", "watched Inception :movie *"], [1, 2]),
  old("2019-05-21", "grocery run. Cooked spaghetti, felt productive.", ["ate spaghetti"], [1, 2]),
  old("2019-05-24", "work grind. quick coffee run. listened to Taylor Swift on repeat.", ["drank coffee", "?listened Taylor Swift :*", "?mentioned Taylor Swift"], [1, 3]),
  old("2019-05-27", "Sarah dropped off lasagna. binged The Crown.", ["with Sarah", "watched The Crown :tv *", "?ate lasagna"], [1, 2]),
  old("2024-10-12", "Another Tuesday.  Mrs. Henderson dropped off Mrs. Gable's slightly wilted begonias again.  Lunch at The Daily Grind felt a bit rushed, just a plain salad and lukewarm coffee.", ["with Mrs. Henderson", "at The Daily Grind :*", "ate salad :*", "drank coffee :*"], [1, 2]),
  old("2024-10-15", "Saw Sarah down at the cinema on Friday for that new Hitchcock film, \"Vertigo.\" It was surprisingly good, even if I’m always slightly too old for those thrills. Dinner with Brenda tonight, hopefully something better than lukewarm pasta.", ["with Sarah", "watched Vertigo :movie *", "with Brenda"], [1, 2]),
  old("2024-10-20", "A long afternoon spent wrestling with the new Sudoku puzzle. David called, rambling on about his gardening disasters again. Mum insisted on making that heavy beef casserole tonight, the one with the tiny peas.", ["with David :call", "with Mum", "ate beef casserole :*", "?played Sudoku :*"], [1, 3]),
  old("2024-10-25", "Visited Aunt Carol this afternoon. She’s decided she must watch \"Pride and Prejudice\" again, said it’s timeless. We debated whether to try that new watercolour set she bought.", ["with Aunt Carol", "?mentioned Pride and Prejudice"]),
  old("2024-10-31", "Managed to sneak in an hour of reading tonight, finally got to the chapter in One Hundred Years of Solitude I’d been meaning to tackle. Just a quiet night, no big plans.", ["read One Hundred Years of Solitude :book *"]),
  old("2024-11-05", "Went to see that small jazz ensemble at The Blue Note on Thursday. Such lovely, melancholic music. Wish Eleanor could come, she always loved that kind of thing.", ["at The Blue Note :*", "?mentioned Eleanor"]),
  old("2024-10-12", "Ugh, another Tuesday. Managed to survive on leftover pizza and a packet of biscuits tonight. Liam was a mess after his shift again.", ["with Liam", "ate pizza", "?ate biscuits"], [1, 2]),
  old("2024-10-15", "The 'Pasta Palace' was surprisingly busy tonight. Sarah and Mike came along, surprisingly cheerful. Talked about nothing important for two hours.", ["at Pasta Palace :*", "with Sarah", "with Mike"]),
  old("2024-10-19", "Spent the entire evening watching 'Dune' again. It's just so much more epic on the big screen, even at home. Felt like I needed a serious brain reset after that.", ["watched Dune :movie *"]),
  old("2024-10-22", "A long call with Aunt Carol today, she wants to hear more about my 'creative endeavors.' Meanwhile, Ben is convinced we should start playing 'Mario Kart' more often.", ["with Aunt Carol :call", "?with Ben", "?mentioned Mario Kart"], [1, 2]),
  old("2024-10-26", "We actually managed to finish the first third of 'The Secret History.' It’s darker than I expected. Maybe a nice cup of tea and quiet this weekend.", ["read The Secret History :book *"]),
  old("2024-10-29", "Ran into Chloe downtown. She recommended 'Amelie' – I might actually watch it. Dinner was just takeaway again, classic flat life.", ["with Chloe", "?ate takeaway :*", "?mentioned Amelie"], [1, 2]),
  old("2024-10-12", "Chaos at the park today. Leo insisted on wearing his dinosaur pyjamas to lunch at 'The Jolly Spoon.' Sarah kept trying to sneak in a side of sweet potato fries, and I swear, little Timmy tried to trade his apple for a napkin.", ["with Leo", "with Sarah", "with Timmy", "at The Jolly Spoon", "?ate sweet potato fries", "?ate apple"], [1, 2]),
  old("2024-10-19", "Dinner at Mum and Dad’s tonight. Trying to get the kids to watch 'Toy Story 2' again; they're obsessed. The phone rang constantly – Aunt Carol asking when we’re visiting, probably just wants to see the new collection of CBeebies clips.", ["with Mum", "with Dad", "with Aunt Carol :call", "?watched Toy Story 2 :movie *"], [1, 2]),
  old("2024-10-25", "Another Saturday spent battling Legos on the floor. We tried to cook pasta from scratch, but ended up ordering pizza from Domino's because of a kitchen disaster involving juice and glitter. The new Harry Potter book is proving to be a battlefield between the two of them.", ["ate pizza", "?at Domino's", "?ate pasta", "?read Harry Potter :book *", "?played Legos :*"], [1, 3]),
  old("2024-11-01", "Went to the cinema this afternoon. 'Frozen' was... fine. A bit too much singing for my taste, but the kids were in heaven. Had a lovely chat with Mrs. Henderson from next door about her garden—she's always got the best advice on composting.", ["watched Frozen :movie fine", "with Mrs. Henderson"], [1, 2]),
  old("2024-11-08", "Quiet Sunday. Finally managed to finish that puzzle from 'Charming Town.' Just ate cereal in the living room while listening to some old Elton John on the radio. Need to schedule a playdate with Ben next week, hopefully before the cold really sets in.", ["ate cereal", "?listened Elton John :*", "?mentioned Elton John", "?played Charming Town :*"], [1, 3]),
  old("2024-11-15", "Big family gathering. Uncle George brought that awful cheese again, but the kids loved the 'The Gruffalo' puppet show I set up in the kitchen. It's exhausting, but I wouldn't trade it for anything.", ["with Uncle George", "?ate cheese :*", "?watched The Gruffalo :*"], [1, 2]),
  old("2024-10-24", "Another graveyard shift done. Managed to grab a decent coffee at Starbucks before heading home, felt like a small victory.", ["at Starbucks :*", "drank coffee :*"]),
  old("2024-10-27", "Dinner at The Italian Place with Sarah. We finally finished that season of 'Succession'. So much drama.", ["at The Italian Place", "with Sarah", "watched Succession :tv *"], [1, 2]),
  old("2024-11-03", "A quiet night in. Made chili and watched 'Knives Out'. Leo called, sounded tired, probably work stress again.", ["ate chili", "watched Knives Out :movie *", "with Leo :call"], [1, 3]),
  old("2024-11-08", "Visited Aunt Carol. She insisted on showing me all the new recipes from Martha Stewart. Smelled like cinnamon everywhere.", ["with Aunt Carol"]),
  old("2024-11-14", "Movie night with Mark. Saw 'Dune: Part Two'. Epic visuals, honestly. Felt like I was in a desert for two hours.", ["with Mark", "watched Dune: Part Two :movie *"]),
  old("2024-11-21", "Finally read the last chapter of 'Where the Crawdads Sing'. It was so beautifully written. Thinking of going to that local jazz club next Friday.", ["read Where the Crawdads Sing :book finished *"]),
  old("2024-03-01", "The Plough & Horses for lunch (lamb pie - divine!). Afternoon with Brenda, just catching up on life. Watched that new David Attenborough doc, brilliant.", ["at The Plough & Horses", "ate lamb pie :loved", "with Brenda", "?watched David Attenborough doc :*", "?watched David Attenborough :*"], [1, 3]),
  old("2024-03-03", "Home cooking tonight (she's making shepherd's pie). Quick call from Mum, slightly worried about the garden. Read the first fifty pages of 'Where the Crawdads Sing'.", ["ate shepherd's pie", "with Mum :call", "read Where the Crawdads Sing :book *"], [1, 3]),
  old("2024-03-05", "Afternoon at The Swan for pints. Met Sarah and Tom. Saw that awful new action movie everyone's raving about – yawn. We played Scrabble.", ["at The Swan", "with Sarah", "with Tom", "played Scrabble :game *", "?drank pints"], [1, 3]),
  old("2024-03-07", "Lunch at The Wild Thyme (soup today). Visited the local antique shop, found a chipped teacup. Evening: watched 'The Crown' episode again. Very proper.", ["at The Wild Thyme", "ate soup", "watched The Crown :tv *"], [1, 3]),
  old("2024-03-09", "Just a quiet Tuesday. Baked scones. Listened to some classical music (Vivaldi). Called Eleanor, she’s planning a weekend trip to Bath.", ["ate scones", "with Eleanor :call", "?listened Vivaldi :*", "?listened classical music :*"], [1, 3]),
  old("2023-03-01", "Home. Cereal & toast. Watched 'Dune' with Chloe. Mum called, sounded stressed again.", ["ate cereal", "with Chloe", "watched Dune :movie *", "with Mum :call", "?ate toast"], [1, 3]),
  old("2023-03-02", "Pizza Palace. Pepperoni feast. Saw Sarah and Liam downtown. Played Monopoly till 1 AM.", ["at Pizza Palace", "with Sarah", "with Liam", "played Monopoly :game *", "?ate pepperoni"], [1, 3]),
  old("2023-03-03", "Kitchen. Leftover pasta. Read 'The Secret History' again. Dave came over, we played FIFA for hours.", ["ate pasta", "read The Secret History :book *", "with Dave", "played FIFA :game *"], [1, 3]),
  old("2023-03-04", "The Daily Grind. Avocado toast for brunch. Met Ben near the park. List of shows to catch compiled.", ["at The Daily Grind", "ate avocado toast", "with Ben"], [1, 2]),
  old("2023-03-05", "Home. Chinese takeaway. Watched 'Ted Lasso'. Uncle George stopped by, brought donuts.", ["watched Ted Lasso :tv *", "with Uncle George", "?ate Chinese takeaway", "?ate donuts"], [1, 3]),
  old("2023-03-06", "Cinema. Saw 'Poor Things'. Dinner at 'The Ivy'. Ran into Jessica!", ["watched Poor Things :movie *", "at The Ivy", "with Jessica"], [1, 3]),
  old("2024-07-01", "Pizza Palace. Toodles and Finn watched 'Toy Story' in the car. Aunt Carol called.", ["at Pizza Palace", "with Toodles", "with Finn", "with Aunt Carol :call", "?watched Toy Story :movie *"], [1, 3]),
  old("2024-07-03", "Home. Pasta from scratch. Played 'Connect Four' with Leo. Dad watched 'The Bear' on Netflix.", ["ate pasta", "with Leo", "played Connect Four :game *", "?with Dad"], [1, 3]),
  old("2024-07-05", "The Corner Diner. Pancakes for breakfast. Met Sarah and Ben.", ["at The Corner Diner", "ate pancakes", "with Sarah", "with Ben"], [1, 2]),
  old("2024-07-07", "Home. Chicken stir-fry. Read 'The Wind in the Willows' to the kids. Quick call from Grandma.", ["ate chicken stir-fry", "read The Wind in the Willows :book *", "with Grandma Jo :call"], [1, 3]),
  old("2024-07-09", "Local Park. Picnic lunch. Saw a very loud pigeon. Played hide and seek.", ["?played hide and seek :*"], [1, 2]),
  old("2024-07-11", "Italian Place down the street. Lasagna. Watched a bit of 'The Great British Bake Off' while eating.", ["ate lasagna", "watched The Great British Bake Off :tv *"], [1, 2]),
  old("2023-10-01", "Diner (bleak coffee, eggs) - saw a pigeon fight on the corner - just me, the usual early morning quiet.", ["drank coffee :*", "ate eggs :*"], [1, 2]),
  old("2023-11-03", "Home (leftover pasta) - watched 'When Harry Met Sally' - Sarah called, rambling about her garden.", ["ate pasta", "watched When Harry Met Sally :movie *", "with Sarah :call"], [1, 3]),
  old("2023-12-01", "The Rusty Spoon (greasy burgers) - watched the snow fall from the window - Mom was there, complaining about the heating again.", ["at The Rusty Spoon", "ate burgers :*", "with Mom"], [1, 2]),
  old("2023-01-15", "Pizza Hut (frozen crust) - binged the first two seasons of 'Succession' - Mark stopped by, brought terrible wine.", ["at Pizza Hut", "watched Succession :tv *", "with Mark", "?ate frozen crust", "?ate pizza :*", "?drank wine :*"], [1, 3]),
  old("2023-02-28", "Local Park (sandwich from home) - saw a particularly grumpy squirrel - talked on the phone with Uncle Dave (still arguing about cricket).", ["ate sandwich", "with Uncle Dave :call"], [1, 3]),
];

interface Wanted {
  role: string;
  name: string;
  /** What has to be said along with it. A few to pick from are written "loved/liked". */
  details: string[];
  may: boolean;
}

const REACTIONS = ["loved", "liked", "fine", "disliked"];
const MEDIA = ["in_person", "call", "video", "message"];

function wantedIn(line: string): Wanted {
  const [what = "", details = ""] = line.replace(/^\?/, "").split(/ :/);
  const [role = "", ...name] = what.split(" ");
  return { role, name: name.join(" "), details: details.split(" ").filter(Boolean), may: line.startsWith("?") };
}

const isNamed = (name: string, wanted: string, role: string) => {
  const [its, theirs] = [words(name), words(wanted)];
  // "Popcorn with furikake" is popcorn and a "gas station burrito" is a burrito, but no person or place may have that much more to their name.
  const isDish = role === "ate" || role === "drank";
  const ends = isDish && theirs.length > 0 && (its.join(" ").startsWith(`${theirs.join(" ")} `) || its.join(" ").endsWith(` ${theirs.join(" ")}`));
  return norm(name) === norm(wanted) || ends || (theirs.length > 0 && theirs.every((word) => its.includes(word)) && its.length <= theirs.length + 1);
};

type Found = ReadNote["entries"][number]["links"][number];

/** What is wrong with the details of a link that is there. */
function detailsWrong({ role, detail, medium }: Found, { details }: Wanted): string | null {
  const told = details.find((one) => MEDIA.includes(one)) ?? "in_person";
  // "with Marta :?": the note leaves open how, so it may be anything but in person.
  if (role === "with" && details.includes("?")) return detail.medium === "in_person" ? "in_person, which nobody said" : null;
  if (role === "with") return detail.medium === told ? null : `${detail.medium ?? "not said"} instead of ${told}`;
  const reactions = details.find((one) => one === "*" || REACTIONS.includes(one.split("/")[0] ?? ""));
  const said = detail.reaction ?? "none";
  if (reactions !== "*" && !(reactions ?? "none").split("/").includes(said)) return `reaction ${said} instead of ${reactions ?? "none"}`;
  for (const one of details.filter((detailed) => detailed !== "*" && detailed !== reactions)) {
    if (one !== medium && one !== detail.progress) return `not ${one}`;
  }
  return null;
}

/**
 * What came out wrong: what was missed, what was made up, what was said wrong
 * about something, and what words got lost. Somebody a long note names without
 * a word about how you were with them is right as well, since the assistant
 * then asks you. `asked` says how many of those there were.
 */
export function wrongInOldNote({ entries }: Pick<ReadNote, "entries">, trial: TrialOldNote): { facts: number; right: number; asked: number; wrong: string[] } {
  const wanted = trial.right.map(wantedIn);
  const links = entries.flatMap((entry) => entry.links);
  const wrong: string[] = [];
  let [right, asked] = [0, 0];
  for (const one of wanted.filter(({ may }) => !may)) {
    const found = links.find(({ role, name }) => role === one.role && isNamed(name, one.name, role));
    const isAsked = found?.role === "with" && !found.detail.medium && isLong(trial.text);
    if (isAsked) asked++;
    const about = found && !isAsked && detailsWrong(found, one);
    if (!found) wrong.push(`missed: ${one.role} ${one.name}`);
    else if (about) wrong.push(`${one.role} ${one.name}: ${about}`);
    else right++;
  }
  // Whoever only comes up is another trial (namedTrial.ts).
  for (const { role, name } of links.filter((link) => link.role !== "mentioned")) {
    if (!wanted.some((one) => one.role === role && isNamed(name, one.name, role))) wrong.push(`made up: ${role} ${name}`);
  }
  const [least, most] = trial.entries;
  if (entries.length < least || entries.length > most) wrong.push(`${entries.length} entries`);
  const called = entries.map(({ title, body }) => (title ?? body ?? "").toLowerCase());
  const isIn = (title: string, wanted: string) => wanted.split("|").some((start) => new RegExp(`(?<![\\p{L}\\p{N}])${literally(start)}`, "u").test(title));
  const [main] = trial.titles ?? [];
  if (main && !called.some((title) => isIn(title, main))) wrong.push(`called ${called.map((title) => `"${title.slice(0, 60)}"`).join(" and ")}, not after ${main}`);
  const titles = entries.flatMap(({ title }) => (title ? [title.toLowerCase()] : []));
  for (const other of trial.notTitles ?? []) for (const title of titles.filter((one) => isIn(one, other))) wrong.push(`called "${title.slice(0, 60)}", after ${other}`);
  const kept = words(entries.flatMap((entry) => [entry.title ?? "", entry.body ?? "", ...entry.links.map((link) => link.name)]).join("\n"));
  const lost = words(trial.text).filter((word) => word.length > 3 && !SMALL.has(word) && word !== "went" && !kept.some((other) => other === word || other.slice(0, 3) === word.slice(0, 3)));
  if (lost.length > 0) wrong.push(`lost: ${lost.join(" ")}`);
  return { facts: wanted.filter(({ may }) => !may).length, right, asked, wrong };
}
