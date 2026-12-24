import { norm } from "./match.ts";
import { TRIAL_LONG_NOTES, TRIAL_OTHER_DAYS, UNSEEN_LONG_NOTES, UNSEEN_OTHER_DAYS } from "./noteTrial.ts";

/**
 * Made-up notes and the tags each should get, written down before a model saw
 * them. Half of them should get none: a dinner with friends says all there is
 * to say by itself, and a tag on everything is a tag on nothing.
 *
 * A tag with "?" in front may be there or not. Any other is one too many.
 * `own` is what somebody tags with already.
 */
export interface TrialTags {
  text: string;
  right: string[];
  own?: Record<string, string>;
  /** What some of their tags are for, in their own words. One of these need not have been used before. */
  about?: Record<string, string>;
}

/** What somebody tagged that way before. */
const OWN = {
  garden: "The tomatoes are finally in the ground",
  trip: "Two nights in Milwaukee with Dana",
  dnd: "Session twelve, we found the dragon and ran",
  "book club": "Book club at Priya's, nobody had finished it",
  dream: "I had to take an exam and had no shoes on",
  running: "Slow 5k in the rain",
  birthday: "Dinner at Joe's with Grandma",
  "date night": "Dinner at Luna Rossa with Dana, two hours over one dessert",
  "work trip": "Two nights in Denver with the team",
  kids: "Took Leo and Mia to the zoo, the otters won",
  neighbors: "Lou borrowed the ladder again",
  "best of the year": "Finished Babel. I want to start over right away.",
  coffee: "The Ethiopian beans from Metric, best cup in weeks",
  choir: "Rehearsal ran long, we still can't do the second verse",
  thanks: "Dana drove me to the airport at five in the morning",
  camping: "The tent leaked and we slept in the car",
  chess: "Lost to Omar in nineteen moves",
};
const own = (...names: (keyof typeof OWN)[]) => Object.fromEntries(names.map((name) => [name, OWN[name]]));

const note = (text: string, right: string[] = [], own?: Record<string, string>): TrialTags => ({ text, right, ...(own ? { own } : {}) });

export const TRIAL_TAGS: TrialTags[] = [
  note("Gave Mom the wool blanket for Christmas, she put it on right away.", ["gift", "?holiday"]),
  note("Got Dana a teapot for her birthday", ["gift", "?party"]),
  note("Dana got me the new Ottolenghi book! Totally unexpected.", ["gift"]),
  note("Dinner at Joe's with Priya, short rib was great"),
  note("Oil change, $60. They say the brakes are next.", ["car", "?money"]),
  note("Dentist at 9, no cavities", ["health"]),
  note("Stuck in traffic on the way to work for an hour, some truck had lost its load of watermelons", ["?car"]),
  note("Ran 10k along the lake in 54 minutes, new best", ["exercise"]),
  note("Finished Dune. Slow start, great end."),
  note("The release finally went out, after three weeks of fixing things. Karen bought everyone donuts.", ["work"]),
  note("Radiator in the bedroom is leaking again. Put a pot under it and called the super.", ["home"]),
  note("Booked flights to Lisbon for April, $640 each", ["travel", "?money"]),
  note("Nora is engaged!! He asked her at the top of the Ferris wheel.", ["news"]),
  note("Paid the estimated taxes. Ouch.", ["money"]),
  note("Mochi threw up on the rug twice, took her to the vet. She ate a hair tie.", ["pet", "?health", "?home"]),
  note("Baked sourdough, second try. Flat as a pancake but it tastes right.", ["cooking"]),
  note("Big Thief at the Riviera with Marcus. They played Masterpiece!", ["concert"]),
  note("Housewarming at Omar and Leah's, stayed way too long", ["party"]),
  note("Coffee with Omar, he's thinking about moving back to Boston", ["?news"]),
  note("Watched the Bears lose to the Packers at Dana's", ["sports"]),
  note("Migraine all day. Lay in the dark with a podcast.", ["health"]),
  note("Thanksgiving at Grandma's, eleven people and one bathroom", ["holiday", "?party"]),
  note("Went home early and did nothing at all. It was wonderful."),
  note("New tires for the winter, finally", ["car"]),
  note("Called Grandpa, he told me about the winter of 1962 again"),
  note("Assembled the bookshelf. Only two screws left over, which is a record.", ["home"]),
  note("Got the raise!", ["work", "?money", "?news"]),
  note("Kayaked on the river with Eric, my arms are useless now", ["exercise"]),
  note("Checked in at the cabin. No signal, a wood stove, and about a thousand stars.", ["travel"]),
  note("Lunch with Hannah, she brought me a jar of her plum jam", ["gift"]),
  note("Uncle Rob died this morning. Mom called at six.", ["news"]),
  note("Made Grandma's chicken soup because everybody is sniffling", ["cooking", "?health"]),
  note("The new neighbors have a drum set.", ["?home"]),
  note("Lost my wallet on the train and a stranger brought it to the front desk. I could have hugged him."),
  note("Interview went fine, I think. They asked why I'd leave after only two years.", ["work"]),
  note("Found a twenty in my winter coat", ["?money"]),
  note("Put up the tree and the lights. The star is crooked and it stays that way.", ["holiday", "?home"]),
  note("Twelve hours in the emergency room with Dad. It's only his gallbladder, they are keeping him overnight.", ["health", "?news"]),
  note("Long walk by the river, thought about nothing in particular", ["?exercise"]),
  note("Taught Leo how to ride a bike. He fell four times and wanted to go again every time.", ["?exercise"]),
  note("Two people quit this week and I've got both of their projects now. My manager says it's only until February, which is what she said about the last one. I stayed until eight and ate crackers for dinner. I need to start saying no.", ["work"]),
  note("We finally finished season three of The Bear. I know everybody hates it but the restaurant parts are still the best thing on TV. Fell asleep before the credits, woke up with the remote stuck to my face."),
  note("Christmas shopping downtown with Nora. I've got something for everybody now except Dad, who says he wants nothing and means it. Found a brass compass for Eric and a puzzle for the kids. The line at the register went all the way to the escalator.", ["gift", "?holiday"]),
  note("Power was out from three to seven. We ate the ice cream before it could melt, for the good of the household.", ["?home"]),
  note("Voted! In and out in ten minutes."),
  note("Tried the new ramen place on Clark with Theo, forty minutes in line"),
  note("My first day at the new job. Everybody is very nice and I remember nobody's name.", ["work", "?news"]),
  note("Planted the garlic before the ground freezes", ["garden", "?home"], own("garden", "trip")),
  note("Drove up to Door County with Dana for the weekend", ["trip"], own("trip")),
  note("Our party nearly died in the swamp, Marcus rolled a one three times in a row", ["dnd"], own("dnd")),
  note("Hannah hosted tonight, we talked about the book for ten minutes and about her ex for two hours", ["book club"], own("book club", "trip")),
  note("I was back at school and the hallways were full of water", ["dream"], own("dream", "garden")),
  note("Five miles before breakfast, it was still dark", ["running"], own("running")),
  note("Lunch with Sam, he's reading Ulysses", [], own("book club", "trip", "garden")),

  // Presents, and what only sounds like one.
  note("Finally found something for Dad: a headlamp. He'll wear it indoors.", ["gift"]),
  note("Eric got me socks with tiny avocados on them", ["gift"]),
  note("Ordered the necklace for our anniversary, it better be here by Friday", ["gift"]),
  note("Bought paint for the bathroom, a green called Dill", ["home"]),
  note("Gave Dana a ride to the airport, 5am", ["?travel", "?car"]),
  note("Bought myself a winter coat, way too expensive and I regret nothing", ["?money"]),
  note("The gift shop at the museum had the best thing, a stapler shaped like a whale. I didn't buy it."),
  note("Marcus gave me his cold", ["health"]),
  note("Secret Santa at the office. I got a cactus from whoever drew my name.", ["gift", "?work", "?holiday", "?party"]),
  note("Mailed the package to Tessa with the baby blanket I knitted", ["gift"]),
  note("Chipped in for Karen's goodbye present, everybody gave ten bucks", ["gift", "?work"]),
  note("Everybody was present at the meeting for once", ["work"]),
  note("Dropped off a lasagna at Hannah's, she's had a rough month", ["?gift", "?cooking"]),
  note("Nora's birthday is on Saturday and I still have no idea what to get her", ["?gift", "?party"]),
  note("Grandma slipped me a twenty when nobody was looking, like I'm nine", ["gift", "?money"]),
  note("Got a gift card for the bookstore from work, spent it in ten minutes", ["gift", "?work"]),
  note("Returned the sweater Aunt Carol gave me. I feel bad about it and also forty dollars richer.", ["?gift", "?money"]),
  note("Picked out flowers for Mom on the way over", ["gift"]),
  note("Leo made me a drawing of a shark in a suit, it's on the fridge now", ["gift"]),
  note("Gave the old couch away, two guys with a van took it within the hour", ["?home", "?gift"]),

  // Words that point the wrong way.
  note("Worked on the puzzle all evening, the sky is done"),
  note("The car alarm across the street went off all night", ["?home"]),
  note("Party of six in front of us took the last table"),
  note("Broke my phone, the screen looks like a spiderweb. $200 to fix it.", ["?money"]),
  note("Home-cooked meal at Omar's, finally somebody who can season things", ["?cooking"]),
  note("My back is killing me after carrying all those boxes", ["health", "?home"]),
  note("The cat from downstairs sat in our window for an hour", ["?pet"]),
  note("Dad's surgery is over and everything went fine", ["health", "?news"]),
  note("Watched a documentary on the 1986 Mets with Theo", ["?sports"]),
  note("Karaoke until two. I sang Bon Jovi and I'm not sorry.", ["?party"]),
  note("The boss of the last level took me thirty tries"),
  note("Read in the bank lobby while Dana sorted out her card", ["?money"]),
  note("Went over the budget with Dana, we're fine until the roof goes", ["money", "?home"]),
  note("Flat tire on the bike, walked it home in the rain", ["?exercise"]),
  note("Yoga with Leah, I fell over in tree pose", ["exercise"]),
  note("Signed up for the half marathon in May, what was I thinking", ["exercise"]),
  note("Raked leaves until the bags ran out", ["home"]),
  note("Our flight got cancelled, so we're at the airport hotel eating vending machine pretzels", ["travel"]),
  note("Grandpa's funeral. Everyone wore something yellow because he hated black.", ["news"]),
  note("The jazz trio at the wine bar was louder than the wine was good", ["concert"]),

  // Tags of one's own. What was tagged before says what a tag is for, and the same place or person alone is no reason for it.
  note("Short rib at Joe's with Priya, as good as ever", [], own("birthday")),
  note("Theo turned forty and we sang very badly", ["birthday", "?party"], own("birthday", "garden")),
  note("Lunch at Luna Rossa with my parents, Dad sent the fish back", [], own("date night", "birthday")),
  note("Just the two of us tonight, candles and everything. Dana made her risotto.", ["date night"], own("date night", "birthday")),
  note("Dana is back from Denver with a cold", ["?health"], own("work trip", "date night")),
  note("Flew to Austin with Karen for the client meeting, back tomorrow night", ["work trip", "?trip", "?work", "?travel"], own("work trip", "trip")),
  note("Leo lost his first tooth, in an apple", ["?kids", "?health", "?news"], own("kids", "neighbors")),
  note("Fixed the ladder, one of the steps was loose", ["?home"], own("neighbors", "garden")),
  note("Lou's band rehearsed until eleven again, I know every song by now", ["neighbors"], own("neighbors", "kids")),
  note("Started Babel again, still on chapter one", [], own("best of the year", "book club")),
  note("Pulled weeds for two hours and found the trowel I lost in June", ["garden", "?home"], own("garden", "dream", "kids")),
  note("Dinner with Grandma, she had the soup and half of my fries", [], own("birthday", "kids", "garden")),

  // The building somebody lives in, and others.
  note("The laundry room flooded again and there's a sign that says SORRY in three languages", ["home"]),
  note("The smoke detector started chirping at four in the morning, and of course it's the one over the stairs", ["home"]),
  note("Waited for Dana in the lobby of her office for half an hour, their fish are huge"),

  // Presents that nobody calls one, and what is told in the same words and is none.
  note("The neighbor left us a basket of tomatoes on the porch", ["gift", "?home"]),
  note("White elephant at Tessa's. Went in with a candle, came out with a waffle iron.", ["gift", "?party", "?holiday"]),
  note("Thank-you notes all morning: Grandma for the quilt, Eric for the headphones", ["gift"]),
  note("Christmas shopping is done!\nMom - slippers\nDad - a birdhouse\nNora - a fondue pot", ["gift", "?holiday"]),
  note("Dana built me a bookshelf for the hallway and carried it up three flights", ["gift", "?home"]),
  note("Mrs. Kowalski sent us home with half a pie", ["gift"]),
  note("Leo turned six today. Haul: a scooter (Grandma), a chemistry set (Eric), forty dollars (Aunt Carol)", ["gift", "?party", "?money"]),
  note("We all went in on a hammock for Karen's last day", ["gift", "?work"]),
  note("Hannah slipped me an envelope on the way out. Two tickets for the ballet in March.", ["gift", "?concert"]),
  note("Secret Santa. Somebody who knows me well got me a label maker", ["gift", "?work", "?holiday", "?party"]),
  note("Nora wants me to have her grandmother's ring, so now I'm wearing it", ["gift", "?news"]),
  note("nana slipped me $40 at the door like she always does", ["gift", "?money"]),
  note("Eric got us a night at the hotel with the pool for xmas", ["gift", "?travel", "?holiday"]),
  // On a day for presents, with and without any.
  note("Christmas dinner at Mom's, ate too much, fell asleep during the movie", ["holiday", "?party"]),
  note("Christmas Eve service with Dana, candles and everything", ["holiday"]),
  note("Everybody's home for Christmas, six people and one bathroom", ["holiday", "?home"]),
  note("Boxing Day walk on the frozen lake, nobody else out there", ["?holiday", "?exercise"]),
  note("Xmas market with Omar. Mulled wine, froze our toes off", ["holiday"]),
  note("Mother's Day brunch was a zoo, we waited an hour for eggs", ["?holiday"]),
  note("Our anniversary. Same booth, same waiter, same pie.", ["?party", "?holiday"]),
  note("Called Grandpa for his birthday, he talked about the harbor again", ["?party"]),
  note("Dana's birthday dinner at the noodle place, she blew the candles out twice", ["party"]),
  note("The wedding was at four and I danced until my feet gave out", ["party"]),
  note("Three days to Christmas and the tree is still on the balcony", ["holiday", "?home"]),
  note("Worked a double on Christmas, time and a half at least", ["work", "?holiday", "?money"]),
  note("Christmas morning: Leo screamed when he saw the bike", ["gift", "holiday"]),
  note("Omar's bday. We got him a record player and he cried a little", ["gift", "?party"]),
  note("Mom opened the scarf first and put it on right away. Merry Christmas!", ["gift", "?holiday"]),
  note("Boxing Day, already wearing the socks from Grandma", ["gift", "?holiday"]),
  note("Valentine's Day. Tulips and a card on the counter when I got up", ["gift", "?holiday"]),
  note("Our anniversary: he'd had the old photo of us framed", ["gift", "?party", "?holiday"]),
  note("Dad's birthday, the cordless drill was a hit", ["gift", "?party"]),
  note("Opened Aunt Carol's package early. A fruitcake, and under it a really nice pen", ["gift", "?holiday"]),
  note("Graduation day for Tessa. We handed over the watch after dinner", ["gift", "?party", "?news"]),
  note("Birthday loot: hiking poles, a cookbook, two bottles of hot sauce", ["gift", "?party"]),
  note("The doctor gave me a list of stretches for my shoulder", ["health", "?exercise"]),
  note("There was a jar of plum jam on the step with a note from the Kowalskis", ["gift", "?home"]),
  note("The waiter brought us the wrong plates twice"),
  note("Eric gave me his cold, thanks a lot", ["?health"]),
  note("Mom sent me home early, she said I looked tired", ["?health"]),
  note("Got the car back. They had given us a loaner for two days.", ["car"]),
  note("Dana made me a sandwich and we finished the puzzle"),
  note("The super left us a note about the water", ["?home"]),
  note("Christmas dinner is sorted: Mom - ham, Eric - salad, me - pies", ["holiday", "?cooking"]),
  note("My boss gave me the whole Baxter account", ["work"]),
  note("Tessa gave me a haircut in the kitchen and it's not even bad"),
  note("I left her a voicemail, she left me one back, we'll be at this for days"),
  note("The doctor gave me two more weeks of antibiotics", ["health"]),
  note("Hannah brought her dog and he ate my glove", ["?pet"]),
];

/** Kept apart until the rules were done. */
export const UNSEEN_TAGS: TrialTags[] = [
  note("Wrapped everybody's presents and ran out of tape at the last one", ["gift", "?holiday"]),
  note("My sister sent me flowers for the new job", ["gift", "?work", "?news"]),
  note("Flu shot and a new prescription for the allergies", ["health"]),
  note("The Prius wouldn't start. Jumped it with the neighbor's truck, needs a new battery.", ["car"]),
  note("Swam forty laps, first time since August", ["exercise"]),
  note("Presentation to the board today. Nobody asked the question I was afraid of.", ["work"]),
  note("Dinner with Sam and Leah at the Vietnamese place, we closed it down again"),
  note("Painted the bathroom green. Dana says it looks like a hospital.", ["home"]),
  note("Landed in Denver two hours late, and my bag is still in Phoenix", ["travel"]),
  note("Leah had the baby, a girl, both are fine", ["news", "?health"]),
  note("The mortgage got approved!", ["money", "?home", "?news"]),
  note("Biscuit learned to give paw, it took a pound of cheese", ["pet"]),
  note("Made dumplings from scratch with Priya, about sixty of them", ["cooking"]),
  note("Saw Hadestown with Mom. She cried before the first act was over.", ["?concert"]),
  note("Tessa's wedding! I gave a toast and didn't faint.", ["party", "?news"]),
  note("Game seven went to overtime and I have no voice left", ["sports"]),
  note("New Year's Eve on the roof with the whole building", ["holiday", "?party", "?home"]),
  note("Couldn't sleep, so I read until three", ["?health"]),
  note("Bumped into my old boss at the grocery store. He looked through me.", ["?work"]),
  note("I'm so sick of this rain"),
  note("Called the bank about the card, someone in Ohio bought $900 worth of tires with it", ["money"]),
  note("The string quartet in the church was the best thing I've done all month", ["concert"]),
  note("Sore throat since yesterday, worked from bed", ["health", "?work"]),
  note("Picked apples with the kids from next door. We have enough for a year."),
  note("Spent the day at the DMV, which is to say in a plastic chair. Number B212. They wanted a document that I had left on the kitchen table, so I drove back for it and took a new number. The woman at the window had the same birthday as me.", ["?car"]),
  note("Omar and I went through the photos from Portugal tonight and picked forty for the album. I'd forgotten about the goat. We ordered pizza and argued about which sunset was the good one.", ["?travel"]),

  // Tags of one's own, kept apart until there was a second look for them.
  note("Beat Omar for the first time, and he asked for a rematch right away", ["chess"], own("chess", "coffee")),
  note("Ramen with Omar, he thinks the place has gone downhill", [], own("chess", "coffee")),
  note("The concert went well and the altos were actually on time", ["choir", "?concert"], own("choir", "camping")),
  note("Picked Dana up from the airport", ["?travel", "?car"], own("thanks", "choir")),
  note("Marcus fixed my laptop and wouldn't take anything for it", ["thanks"], own("thanks", "chess")),
  note("New beans from the place on Halsted, too sour for me", ["coffee"], own("coffee", "camping")),
  note("Coffee with Priya, we talked about her sister the whole time", ["?coffee"], own("coffee", "thanks")),
  note("Two nights at the state park, and a raccoon ate our bread", ["camping", "?travel"], own("camping", "kids")),
  note("Slept in the car while Dana drove", ["?travel"], own("camping", "date night")),
  note("Dinner at Joe's with Grandma, she told me about her first job", [], own("birthday", "date night")),
];

/** What somebody says their tags are for. */
const FOR = {
  dream: "dreams I had at night",
  running: "runs and races, and getting ready for them",
  neighbors: "anything with the people in our building",
  thanks: "something nice that somebody did for me",
  kids: "what Leo and Mia say and do",
  "small wins": "something that finally worked out",
  "recipes to keep": "what we cooked at home and want to make again",
  "apartment hunt": "places we looked at, brokers and leases",
  migraine: "headaches, and what I had before one",
  gift: "presents I gave to somebody, not the ones I got",
  work: "my freelance jobs, not the day job",
  sourdough: "loaves I baked and how they turned out",
  "book club": "our monthly book club, the books and the evenings",
  birds: "birds I saw, and where",
  sports: "only the Cubs",
  "mom's health": "Mom's doctors and how she is feeling",
  firsts: "things I did for the first time in my life",
  complaints: "what I want to bring up with the landlord",
  "date night": "evenings out with Dana, just the two of us",
  balcony: "what grows on our balcony",
  plants: "my houseplants and how they are doing",
  ballpark: "games we went to at the ballpark",
  coffee: "coffee I made at home and how it tasted",
  trains: "trains I took and how late they were",
  letters: "letters and postcards I wrote or got",
  awake: "nights when I could not sleep",
  "lost and found": "things I lost or found again",
  piano: "my piano lessons and practicing",
};
const meant = (...names: (keyof typeof FOR)[]) => Object.fromEntries(names.map((name) => [name, FOR[name]]));
const told = (text: string, right: string[], about: Record<string, string>, own?: Record<string, string>): TrialTags => ({ text, right, about, ...(own ? { own } : {}) });

/** Tags that somebody says the purpose of, some of them never used so far, and some of the usual ones meant in a way of their own. */
export const TRIAL_MEANT_TAGS: TrialTags[] = [
  told("Dreamt that the office was underwater and nobody minded", ["dream"], meant("dream", "small wins")),
  told("Woke up at four from the one where I can't find the exit, heart pounding", ["dream", "?health"], meant("dream", "running"), own("dream", "running")),
  told("Signed up for the half marathon in May", ["running", "?exercise"], meant("running", "thanks")),
  told("New shoes for the race, the old pair had 500 miles on them", ["running", "?exercise"], meant("running", "kids"), own("running", "kids")),
  told("The guy upstairs was drilling at seven in the morning again", ["neighbors", "?home"], meant("neighbors", "dream")),
  told("Mrs. Kowalski from 3B brought us soup when she heard we were sick", ["neighbors", "thanks", "?health", "?gift"], meant("neighbors", "thanks", "running")),
  told("Omar covered my shift so that I could make the train", ["thanks", "?work", "?travel"], meant("thanks", "neighbors"), own("thanks")),
  told("Lunch at Joe's with Omar, short rib again", [], meant("thanks", "neighbors", "dream"), own("thanks")),
  told("Leo asked whether worms have birthdays", ["kids"], meant("kids", "small wins")),
  told("Finally got the drawer to close after two years", ["small wins", "?home"], meant("small wins", "running")),
  told("Dinner at Joe's with Priya", [], meant("small wins", "neighbors")),
  told("The mushroom risotto turned out great, making that one again", ["recipes to keep", "?cooking"], meant("recipes to keep", "dream")),
  told("Mushroom risotto at Luna Rossa, so creamy", [], meant("recipes to keep", "kids")),
  told("Saw a two bedroom on Fullerton, nice light but the kitchen is a closet", ["apartment hunt", "?home"], meant("apartment hunt", "neighbors")),
  told("Headache all afternoon. Two glasses of red last night.", ["migraine", "?health"], meant("migraine", "recipes to keep")),
  told("Dana got me the new Ottolenghi book! Totally unexpected.", [], meant("gift")),
  told("Got Dana a teapot for her birthday", ["gift", "?party"], meant("gift")),
  told("Three meetings before lunch at the office", [], meant("work")),
  told("Sent the second draft of the logo to the bakery", ["work"], meant("work", "small wins")),
  told("Nothing much today, read on the couch and went to bed early", [], meant("dream", "running", "neighbors", "thanks", "kids", "small wins", "apartment hunt")),
  // A word for it alone is no reason, and it takes no word for it.
  told("Chicken wings at Joe's, way too many", [], meant("birds")),
  told("Duck was the best thing at dinner", [], meant("birds")),
  told("Two cardinals on the fence behind the house", ["birds"], meant("birds")),
  told("Fed the pigeons with Leo", ["birds", "?kids"], meant("birds", "kids")),
  told("Tomato soup from a can, and in bed by nine", [], meant("balcony")),
  told("The basil did not survive our week away", ["balcony"], meant("balcony")),
  told("Ran into Omar at the station", [], meant("running")),
  told("The meeting ran an hour over", ["?work"], meant("running", "awake")),
  told("Six slow miles along the lake, legs like lead", ["running", "?exercise"], meant("running")),
  told("Dessert at Kasama was a dream", [], meant("dream")),
  told("I was back in my old school and could not find the classroom, and then the alarm went off", ["dream"], meant("dream", "running")),
  // Whole paragraphs, where it is only a part of what they tell of.
  told(
    "Woke up at three and that was it, so I read until it got light. Work was fine, two calls and a lot of email. Priya came by in the evening with the drill she had borrowed, and we sat outside until it got too cold. The basil is done for.",
    ["awake", "balcony", "?work"],
    meant("awake", "balcony", "birds", "lost and found"),
  ),
  told(
    "The 7:52 never came and the 8:10 stood outside Clybourn for twenty minutes, and nobody said why. Lunch was a sandwich at my desk. After dinner I did my scales and the first page of the Satie, which almost sounds like something now.",
    ["trains", "piano", "?work", "?travel"],
    meant("trains", "piano", "coffee", "letters"),
  ),
  told(
    "Theo's birthday dinner at Luna Rossa, eleven people at a table for eight. The duck was good, the cake was better. Omar told the one about the train to Milwaukee again and nobody stopped him. Walked home the long way with Dana.",
    ["?party", "?date night"],
    meant("birds", "trains", "running", "recipes to keep"),
  ),
  told(
    "Slow Saturday. Made the first pot from the new beans and it was sour, the second one was fine. Then the farmers market, where I ran into Hannah and got talked into buying a fern. It is on the shelf in the kitchen now and looks offended.",
    ["coffee", "plants", "?home"],
    meant("coffee", "plants", "running", "neighbors"),
  ),
];

/** Kept apart until it was built. */
export const UNSEEN_MEANT_TAGS: TrialTags[] = [
  told("Loaf number nine, and finally an open crumb", ["sourdough", "?cooking", "?small wins"], meant("sourdough", "birds")),
  told("Picked up a baguette on the way home, still warm", [], meant("sourdough", "firsts")),
  told("Priya's pick for March is Stoner", ["book club"], meant("book club", "date night"), own("book club")),
  told("Finished Stoner on the train, loved every page", ["?book club"], meant("book club", "birds"), own("book club")),
  told("The couple across the hall is moving out, they left us their grill", ["neighbors", "?gift", "?home", "?thanks"], meant("neighbors", "thanks")),
  told("A heron in the lagoon at Lincoln Park, just standing there", ["birds"], meant("birds", "firsts")),
  told("Chicken wings at Joe's with Theo", [], meant("birds", "recipes to keep")),
  told("Cubs won in extra innings, we stayed to the end", ["sports"], meant("sports")),
  told("Went to the Bulls game with Omar, terrible seats", [], meant("sports")),
  told("Mom's new pills make her dizzy, the doctor wants to see her on Thursday", ["mom's health", "?health"], meant("mom's health", "complaints")),
  told("Dentist at nine, no cavities", ["health"], meant("mom's health", "complaints")),
  told("Drove a stick shift today, stalled only twice. I'd never done that before.", ["firsts", "?car", "?small wins"], meant("firsts", "small wins")),
  told("The radiator in the bedroom is banging again", ["complaints", "?home"], meant("complaints", "date night")),
  told("Lunch was cold and the waiter was rude", [], meant("complaints", "thanks")),
  told("Dana and I finally tried Kasama and stayed until they closed", ["date night", "?firsts"], meant("date night", "neighbors"), own("date night")),
  told("Dinner with Dana and her parents at Joe's", [], meant("date night", "firsts"), own("date night")),
];

/** Kept apart from the ones that go by a word alone, which came later. */
export const UNSEEN_MEANT_WORDS: TrialTags[] = [
  told("Had one of those plant burgers, not bad at all", [], meant("plants")),
  told("The fern is finally putting out new leaves", ["plants"], meant("plants")),
  told("Leo swung a bat at the piñata and missed four times", ["?party"], meant("ballpark")),
  told("Nine innings in the rain and nobody went home", ["ballpark", "?sports"], meant("ballpark", "coffee")),
  told("Coffee with Priya at the place on the corner", [], meant("coffee")),
  told("New beans, ground a bit finer, so much better", ["coffee"], meant("coffee")),
  told("Trained the new guy all day, he'll be fine", ["?work"], meant("trains")),
  told("Forty minutes between two stations because of a cow", ["trains", "?travel"], meant("trains", "letters")),
  told("The letter A fell off the sign above the bakery", [], meant("letters")),
  told("Something from Priya in the mailbox, all in capitals, with a stamp from Lisbon", ["letters"], meant("letters")),
  told("Slept like a stone", [], meant("awake")),
  told("Three in the morning and still staring at the ceiling", ["awake"], meant("awake", "plants")),
  told("Lost at cards to Theo again", [], meant("lost and found")),
  told("The other glove was behind the radiator the whole time", ["lost and found"], meant("lost and found", "piano")),
  told("Helped Omar carry a piano up three flights of stairs", [], meant("piano")),
  told("Scales for an hour, the left hand still limps", ["piano"], meant("piano", "coffee")),
  told(
    "Dana's parents were here from Friday to Sunday. We showed them the lake, the museum and too many restaurants, and her dad fixed the hinge on the bathroom door without being asked. On Sunday my old library card turned up in the box with the chargers. Slept for ten hours after they left.",
    ["thanks", "lost and found", "?home"],
    meant("thanks", "lost and found", "awake", "apartment hunt"),
  ),
  told(
    "Not much of a day. Dentist in the morning, all good, then errands: stamps, light bulbs, the dry cleaner. Wrote back to Grandma, four pages this time. In the evening we watched the one about the lighthouse and I fell asleep before the end.",
    ["letters", "health"],
    meant("letters", "awake", "dream", "thanks"),
  ),
  told(
    "Up north with Omar and Priya. The cabin has one lamp and no bars, which was the point. An owl sat on the woodpile for most of dinner and looked at us like we owed it money. Chili from a can, cards until midnight, and I lost every round.",
    ["birds", "travel"],
    meant("birds", "lost and found", "recipes to keep"),
  ),
  told(
    "Client call at nine that could have been two lines of text. The upstairs people moved out today, the stairs were full of boxes and somebody's piano got stuck on the second landing. We ordered noodles and watched it from the door like a ballgame.",
    ["neighbors", "?work", "?home"],
    meant("neighbors", "piano", "ballpark", "balcony"),
  ),
];

/** The notes of a whole paragraph that are there already, each with its right tags. */
const tagged = (notes: readonly { text: string }[], right: string[][]): TrialTags[] => right.map((tags, at) => note(notes[at]?.text ?? "", tags));

export const TRIAL_LONG_TAGS: TrialTags[] = [
  ...tagged(TRIAL_LONG_NOTES, [
    [],
    [],
    [],
    ["home", "?money"],
    [],
    ["concert"],
    ["?news", "?health"],
    ["work"],
    ["exercise", "?travel"],
    ["car", "?money"],
    ["party", "?gift"],
    ["health", "?exercise"],
    ["travel"],
    ["work", "?news", "?money"],
    ["?party"],
    ["exercise", "cooking", "?gift"],
  ]),
  ...tagged(TRIAL_OTHER_DAYS, [
    ["travel", "?money"],
    ["?home"],
    ["?travel", "?car"],
    [],
    ["?travel"],
    ["?party", "?news"],
    ["?cooking"],
    ["exercise"],
    ["holiday", "?cooking"],
    ["?travel"],
    ["?news"],
    ["travel"],
    ["concert"],
    ["?home"],
    ["?party"],
    ["sports"],
  ]),

  // Kept apart for the first way of asking, which got 15 of these 24. Looked at since.
  ...tagged(UNSEEN_LONG_NOTES, [
    [],
    [],
    ["?home", "?health"],
    ["?party", "?gift"],
    ["sports"],
    [],
    ["pet", "?health", "?money"],
    ["?news"],
    ["?health"],
    ["cooking"],
    [],
    ["gift", "?work", "?holiday"],
    ["travel"],
    ["?home", "?car"],
  ]),
  ...tagged(UNSEEN_OTHER_DAYS, [
    ["travel", "?money"],
    ["health"],
    ["home", "?news"],
    ["?party"],
    ["?party"],
    ["?home"],
    ["?party"],
    ["?work"],
    ["work"],
    ["?home"],
  ]),
];

/** Kept apart until the rules were done. */
export const UNSEEN_LONG_TAGS: TrialTags[] = [
  note(
    "The furnace guy finally showed up, four hours late. He had the panel off for maybe ten minutes, swapped some sensor, and that was it, $240. It's warm again though, and I'd have paid double by then. Theo stopped by in the evening to return the ladder and stayed for a beer.",
    ["home", "?money"],
  ),
  note(
    "Lunch with Priya at the noodle place by her office. She's thinking about quitting to go back to school for nursing, and I told her she'd be great at it. She used to patch us all up in college. Then I walked the long way home because the sun was out for once.",
    ["?news"],
  ),
  note(
    "Couldn't get out of bed until noon, my throat feels like sandpaper and I'm at 101. Dana dropped off soup and those honey drops. Watched four episodes of some baking show without following any of it. If it's not better tomorrow I'll go see somebody.",
    ["health"],
  ),
  note(
    "Leah's recital at the community center tonight. She played the Chopin she's been fighting with since August and only stumbled once, and she kept going like nothing happened. Her dad cried. We all went for pie after, and she had two pieces.",
    ["concert"],
  ),
  note(
    "Spent the whole evening on the couch with Hannah going through old yearbooks. She was on the swim team for four years and never once told me! There's a picture of her with a medal the size of a plate. We laughed until the downstairs neighbor knocked.",
  ),
  note(
    "Quarterly review with Janet this morning. She was happy with the migration and wants me to run the next one by myself, which is flattering and terrifying. Eric from the design team said he'd help. Had a salad at my desk and felt very grown up.",
    ["work"],
  ),
  note(
    "We went out to the dunes early, before it got crowded. Climbed the big one twice, and Marcus did it a third time just to show off. My calves are gone. Ate our sandwiches at the top with sand in every bite and were back in the city by three.",
    ["exercise", "?travel"],
  ),
  note(
    "Started on the presents tonight. I'm making everyone candles this year, and the kitchen smells like a cedar forest. The first two came out lopsided, so those are mine. Nora's gets the blue jar, she'll know why.",
    ["gift", "?holiday", "?home"],
  ),
  note(
    "The transmission is shot. The mechanic showed me something that looked like glitter in the fluid and said that's never good. He wants $3,100, and the thing is worth maybe four. Took the bus home and did the math twice, and it doesn't get better.",
    ["car", "?money"],
  ),
  note(
    "Dinner at Aunt Carol's. She told the one about the goose again, and Uncle Pete did the voices. Leo fell asleep on the dog. I had three helpings of the potatoes and I'm not going to apologize for it. Got home late, straight to bed.",
  ),
  note(
    "Mochi got out through the window this morning and I found her two hours later under the porch next door, very pleased with herself. I'd already printed flyers. She slept all day like she'd run a marathon, and I got nothing done.",
    ["pet"],
  ),
  note(
    "Took the train to Milwaukee with Dana for the night. Our room looks out on a parking garage, but the bed is enormous. We did the art museum, and she stood in front of the same painting for twenty minutes. Fish fry for dinner, of course.",
    ["travel"],
  ),
  note(
    "Went to the Halloween thing at Omar's as a traffic cone. Nobody else dressed up except Tessa, who was also a traffic cone. We didn't plan it! Best night in months. My feet hurt and there's orange paint on the bathroom sink.",
    ["party", "holiday"],
  ),
  note(
    "Read on the porch most of the afternoon. The book is about a man who inherits a lighthouse and hates it, and I'm hoping he comes around. My sister called to say the kids are over the flu. It got chilly around five, so I moved inside and kept going until dinner.",
    ["?health"],
  ),
  note(
    "I finally tried Babcia's pierogi recipe by myself. The dough was too dry, then too wet, and there was flour on the ceiling somehow. But the last dozen looked like hers. I sent Mom a picture and she called right away, crying a little.",
    ["cooking"],
  ),
  note(
    "Weird day. Two guys were filming something on our block, so there was nowhere to park, and I circled for half an hour. Then the power went out at the café while I was waiting for my coffee, and they gave everybody a cookie. Grabbed dinner with Sam after, he thought I was making it all up.",
    ["?car"],
  ),
  note(
    "Closed on the house!!! We signed about four hundred pages and then sat in the empty living room and ate burritos off the floor. The previous owners left a note with the good pizza places on it. I can't believe we did it.",
    ["home", "?news", "?money", "?party"],
  ),
  note(
    "The Hawks blew a three-goal lead and I'm never watching them again, until Thursday. Theo threw his hat at the TV. We'd made nachos in the big pan and there was enough for ten people, so I know what I'm having for lunch.",
    ["sports", "?cooking"],
  ),
  note(
    "Went to see Grandma at the home. She thought I was my dad for a while, and I just went along with it. We looked at the birds. On the way out the nurse said she's been singing in the mornings, which made my whole week.",
    ["?health"],
  ),
  note(
    "Mostly errands. Post office, the pharmacy for Dad's pills, returned the drill to Marcus. Ran into Karen from my old job at the hardware store, and she looks ten years younger since she left. Made pasta, watched half a movie, gave up on it.",
    ["?health", "?work", "?cooking", "?home"],
  ),
];

/** What is missing and what is one too many. */
export function wrongInTags(got: readonly string[], { right }: TrialTags): { missed: string[]; extra: string[] } {
  const has = (name: string) => got.some((one) => norm(one) === norm(name));
  return {
    missed: right.filter((name) => !name.startsWith("?") && !has(name)),
    extra: got.filter((one) => !right.some((name) => norm(name.replace(/^\?/, "")) === norm(one))),
  };
}
