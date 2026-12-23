import type { TrialOldNote } from "./oldNoteTrial.ts";

/**
 * Made-up quick notes the way someone writes them who likes to write: a whole
 * paragraph about one thing, with authors, actors and people from the news in
 * it. Each has what is right to read out of it, written down before a model saw
 * it, in the same words as for old notes (see oldNoteTrial.ts).
 */

const note = (text: string, right: string[], entries: [number, number] = [1, 1]): TrialOldNote => ({ date: "2026-12-10", text, right, entries });

export const TRIAL_LONG_NOTES: TrialOldNote[] = [
  note(
    "I finished The Overstory by Richard Powers this morning. It's so long, and the middle dragged for me, but I still came away thinking about trees differently. I'd give it 4 out of 5 stars. I liked it less than Bewilderment, which hit me harder as a parent. The part about Patricia Westerford, the scientist everyone laughed at, was easily the best. Not sure I'd recommend it to Priya, she hates slow books.",
    ["read The Overstory :book finished liked", "?mentioned Bewilderment", "?mentioned Priya"],
  ),
  note(
    "Watched Conclave tonight with the lights off. Ralph Fiennes is so good at looking tired and worried, and Isabella Rossellini steals every scene with about ten lines. The ending felt a bit forced to me, like they wanted a twist more than they needed one. Still, I was never bored and the whole thing looks gorgeous. Better than most of what I've seen this year.",
    ["watched Conclave :movie *"],
  ),
  note(
    "Three episodes of Severance in a row, which was a mistake on a work night. Season two is weirder than the first and I'm not sure they know where it's going, but Adam Scott is doing incredible work. The one with the goats made me laugh out loud. I need to stop starting shows at 10pm.",
    ["watched Severance :tv *"],
  ),
  note(
    "The water heater finally gave up. I woke up to a cold shower and a puddle in the basement that had already reached the boxes with the Christmas decorations. The plumber, a very nice guy named Walt, came around noon and said the tank had rusted through. A new one is $1,900 installed, which hurts, but he can do it tomorrow. I spent the afternoon moving boxes and drying the floor with every towel we own.",
    ["?with Walt"],
  ),
  note(
    "We finally got into Sakura House after trying for months. Dana had booked it back in October and refused to tell me until last week. The omakase was twelve courses and I loved every one of them, especially the toro, which just melted. The sake pairing was a bit much on top of everything. The chef, Kenji, talked to everyone at the counter like an old friend. It was expensive but I'd go back tomorrow if I could.",
    ["with Dana", "at Sakura House :*", "ate omakase :loved", "?ate toro :*", "?drank sake :*"],
  ),
  note(
    "Went to see Big Thief at the Riviera with Priya. We got there early enough to stand close to the front, and Adrianne Lenker was maybe ten feet away from us for most of it. They played Masterpiece and I completely lost it. Priya said it was the best show she's seen in years and I agree. My ears are still ringing and I have to be up at six. Worth it.",
    ["with Priya", "at Riviera :*", "?listened Big Thief :*", "?watched Big Thief :*", "?mentioned Big Thief", "?listened Masterpiece :*"],
  ),
  note(
    "Mom called while I was making dinner and we ended up talking for over an hour. Uncle Pete is going in for knee surgery next month and she's worried about who will take care of the dogs. She also told me that my cousin Hannah is engaged, to that guy Colin we met at the lake. I should call Hannah this weekend and congratulate her. I burned the onions while we talked.",
    ["with Mom :call", "?mentioned Uncle Pete", "?mentioned Hannah", "?mentioned Colin"],
  ),
  note(
    "Long day at work. The release got pushed again because the payment tests were failing, and nobody could say whose fault it was. I spent most of the afternoon in meetings about why we have so many meetings. On the bright side I finally got the budget approved for the new laptops, which I've been asking for since spring. Came home exhausted and went straight to bed.",
    [],
  ),
  note(
    "Got up early and hiked Eagle Creek with Sam Okafor before it got too hot. We did the whole loop, about nine miles, and saw a black bear from way too close near the second bridge. Sam froze and I dropped my water bottle. We ate our sandwiches at the falls with our feet in the water. My knees are going to hate me tomorrow but it was one of the best days this summer.",
    ["with Sam Okafor", "at Eagle Creek :*", "?ate sandwiches"],
  ),
  note(
    "Took the car in for the brakes this morning, $640, and they found a nail in the back tire while they were at it. While I waited I walked over to The Daily Grind and had a cortado and a slice of lemon cake, which was dry. Then in the evening Grandma called to ask how to get the photos off her phone, and we got it done in the end, after forty minutes.",
    ["at The Daily Grind", "drank cortado", "ate lemon cake :disliked/fine", "with Grandma Jo :call"],
    [2, 3],
  ),
  note(
    "Leo turned five today! We had eleven kids in the backyard and a bouncy castle that took an hour to blow up. My sister Nora made the cake, a dinosaur that looked more like a dog, and Leo loved it. We gave him a bike, and he rode it up and down the street until it got dark. Grandma fell asleep in the garden chair with a paper crown on. I'm so tired and so happy.",
    ["with Leo", "with Nora", "with Grandma Jo", "?ate cake :*"],
  ),
  note(
    "Finally went to see Dr. Patel about my shoulder. She thinks it's a strained rotator cuff and not a tear, which is a relief. Six weeks of physical therapy and no lifting anything heavy, so no climbing until February at least. The receptionist lost my forms twice. I asked about the headaches too and she said to drink more water and come back if they get worse.",
    ["with Dr. Patel"],
  ),
  note(
    "Second day in Lisbon. We walked up to the castle before breakfast and had the whole place almost to ourselves, just us and the peacocks. Lunch was grilled sardines at a tiny place with no sign, and I could have eaten twenty. In the afternoon we took the tram to Belém, stood in line for the pastéis de nata, and yes, they are as good as everyone says. Dana got sunburned.",
    ["with Dana", "?at Lisbon :*", "?at Belém :*", "ate grilled sardines :*", "ate pastéis de nata :*"],
    [1, 3],
  ),
  note(
    "Been thinking a lot about whether to take the job in Denver. The money is better and I'd be closer to the mountains, but I'd have to leave everyone I know here, and starting over at 38 sounds exhausting. Priya says I should at least fly out and look at the place. I made a list of pros and cons and it came out exactly even, which is no help at all.",
    ["?mentioned Priya", "?mentioned Denver"],
  ),
  note(
    "Game night at ours. Sam Reyes brought Wingspan and explained the rules for so long that Marcus fell asleep on the couch. Once we got going it was really fun, and of course I came in last. We also had the leftover chili, which is better on the second day. Everyone left around midnight and I found Marcus's scarf under the table.",
    ["with Sam Reyes", "with Marcus", "played Wingspan :game *", "ate chili :*"],
  ),
  note(
    "Ran the lakefront path this morning, seven miles, slowly, while listening to the new Radiolab about the moon trees. It made me tear up a little, which is embarrassing at mile five. Afterwards I tried the banana bread recipe from Smitten Kitchen and it came out perfect, the best I've ever made. Brought half of it to Mrs. Alvarez next door and she gave me tomatoes from her garden.",
    ["listened Radiolab :podcast *", "ate banana bread :loved", "with Mrs. Alvarez", "?at lakefront path"],
    [1, 3],
  ),
];

/** Kept apart until the rules were done, to see how well those do on notes they were not made for. */
export const UNSEEN_LONG_NOTES: TrialOldNote[] = [
  note(
    "Saw Megalopolis at the Music Box because Marcus insisted. I don't even know what to say. Adam Driver stops time, people recite Shakespeare, and at one point a man in the theater stood up and talked to the screen and it was part of the movie. I was bored and confused for over two hours. One star, and that's for the costumes. Marcus loved it, of course.",
    ["watched Megalopolis :movie disliked", "with Marcus", "at Music Box"],
  ),
  note(
    "I'm giving up on Infinite Jest, again. I made it to page 212 this time, which is further than last summer, but I just don't care about the tennis academy, and the footnotes make my wrists hurt. I know people swear that it pays off. Life's too short. I started Project Hail Mary instead and read eighty pages in one sitting.",
    ["read Infinite Jest :book abandoned *", "read Project Hail Mary :book started *"],
    [1, 2],
  ),
  note(
    "The neighbors upstairs had a party until 3 am and I barely slept. I went up at one to ask them to turn it down, and the guy who opened the door was wearing a cape. He was very polite about it and did absolutely nothing. I wrote an email to the building manager this morning, Ms. Crawford, and she says it's the third complaint this month. Bought earplugs.",
    ["?with Ms. Crawford :message"],
    [1, 2],
  ),
  note(
    "Took my parents to Osteria Bella for their anniversary and it was a letdown. We waited forty minutes even though I had a reservation, the carbonara was cold, and they brought Dad the wrong steak twice. The tiramisu was great, I'll give them that. Mom was a good sport about it and said the company was what mattered. I left a review, which I never do.",
    ["with Mom", "with Dad", "at Osteria Bella :disliked", "ate carbonara :disliked/fine", "ate tiramisu :loved/liked", "?ate steak :*"],
  ),
  note(
    "Watched the Bears lose to the Packers at Dana's place, which is basically a tradition now. It was close until the fourth quarter and then it just fell apart. Dana's brother Eric made wings that were so spicy I cried in front of everyone. I owe him twenty dollars. We agreed not to talk about football again until next season.",
    ["with Dana", "with Eric", "ate wings :*", "?watched Bears :*", "?watched Packers :*"],
  ),
  note(
    "Volunteered at the food pantry from nine to one. We packed 240 bags, and I got stuck on canned corn the whole time. There was an older man named Frank who told me he's been coming every Saturday since his wife died, first as a guest and now as a volunteer. That stayed with me all day. I signed up for two more shifts in January.",
    ["with Frank", "?at food pantry"],
  ),
  note(
    "Biscuit had her surgery today and everything went fine. The vet said she was the calmest cat she had seen all week, which I don't believe for a second. She's home now, wearing the cone and walking backwards into furniture. I have to give her a pill twice a day, hidden in cheese. The bill was $1,150. I've never been so happy to hear her complain.",
    ["?with Biscuit"],
  ),
  note(
    "Met Priya at the Art Institute to see the Hopper show before it closes. I'd never seen Nighthawks without a crowd in front of it, and we had it to ourselves for maybe a whole minute. Then lunch at Lou's, where she told me she's leaving her job in March to go back to school. I'm proud of her and also a bit jealous. We split a deep dish and I regret nothing.",
    ["with Priya", "at Art Institute", "at Lou's", "ate deep dish :*", "?mentioned Hopper", "?mentioned Nighthawks", "?watched Hopper :*", "?watched Nighthawks :*"],
    [1, 2],
  ),
  note(
    "Weird dream last night: I was back in high school, but it was also an airport, and Mr. Donnelly was checking passports at the door of the gym. I couldn't find my shoes and everybody was very calm about it. I haven't thought of that man in twenty years. Woke up at four and couldn't fall asleep again.",
    ["?mentioned Mr. Donnelly"],
  ),
  note(
    "Had Sam Okafor and his girlfriend Ines over for dinner. I made the short ribs from the New York Times and they took four hours instead of three, so we ate at nine and were all a bit drunk by then. The ribs were incredible though, probably the best thing I've ever cooked. Ines is a carpenter and offered to fix our wobbly table. I like her a lot.",
    ["with Sam Okafor", "with Ines", "ate short ribs :loved"],
  ),
  note(
    "Listened to the new Waxahatchee album twice on the train. Tigers Blood is the one song I keep going back to, and the whole record sounds like driving with the windows down. It's not as raw as Saint Cloud but I think I like it more. Somebody next to me asked what I was listening to and I showed her, so that's my good deed for today.",
    ["listened Tigers Blood :*", "?listened Waxahatchee :*", "?mentioned Waxahatchee", "?mentioned Saint Cloud"],
  ),
  note(
    "My secret santa at work got me a little cast iron pan with a handwritten card, and I'm weirdly touched. No idea who it was, though I suspect Marcus, because he's the only one who knows I ruined mine. I gave Teresa from accounting a puzzle of the Golden Gate Bridge with 2,000 pieces and she hugged me. The cookies ran out before I got there.",
    ["with Teresa", "?mentioned Marcus"],
  ),
  note(
    "Stuck at O'Hare for six hours because of the ice. They moved our gate four times, and by the end people were cheering every time the screen changed. I finished my podcast queue, ate the worst burrito of my life, and played cards with two brothers from Omaha who were on their way to a funeral. Got to Boston at 2 am. The hotel gave my room away, so I slept in a room with a broken heater.",
    ["at O'Hare :*", "ate burrito :disliked", "?at Boston", "?played cards :*"],
    [1, 2],
  ),
  note(
    "Dropped off the old couch at the donation center with Marcus's truck, and of course it started raining the second we got it out. On the way back we stopped at Superdawg for hot dogs and shakes, and I'd forgotten how good those are. In the evening I finally finished The Bear, season three. Honestly a bit of a mess compared to the first two, but that last episode got me.",
    ["with Marcus", "at Superdawg :*", "ate hot dogs :*", "?drank shakes :*", "?ate shakes :*", "watched The Bear :tv finished *"],
    [1, 3],
  ),
];

/**
 * Notes that speak of another day as well: a plan, a ticket, a memory, what
 * someone else told. Whoever is only in that part was not there today, and
 * "When did I last see Dana?" is wrong as soon as one of them counts.
 */
export const TRIAL_OTHER_DAYS: TrialOldNote[] = [
  note(
    "Bought the plane tickets to Portugal today, finally. Dana has wanted to go since college, and I've been putting it off for two years because of the money. $640 each, which is less than I feared. We fly on April 12.",
    ["?mentioned Dana", "?mentioned Portugal"],
  ),
  note(
    "Found a shoebox of old pictures while I was cleaning out the closet. There was one of me and Marcus at Lake Geneva, the summer we both worked at the marina. We had terrible haircuts and no money, and we ate hot dogs for about three months straight. I should send him a copy.",
    ["?mentioned Marcus", "?mentioned Lake Geneva"],
  ),
  note(
    "Sam Okafor called this morning to ask if I can drive him to the airport on Friday. Of course I said yes. Last year he drove me there at four in the morning and didn't complain once.",
    ["with Sam Okafor :call"],
  ),
  note(
    "Walked past the old Rialto on my way home and it's a gym now. When I was ten my grandpa took me there to see Jurassic Park, and I spent half of it under the seat. We got ice cream afterwards at a place that is now a bank. Felt old all evening.",
    ["?mentioned Rialto", "?at Rialto", "?mentioned Jurassic Park", "?mentioned Grandpa"],
  ),
  note(
    "Dinner at Joe's with Priya. We talked about the road trip in 2016 for most of it, the one where Dana locked the keys in the car in the middle of Nebraska and we had to wait four hours for a guy named Earl. I laughed so hard I couldn't finish my fries.",
    ["with Priya", "at Joe's Diner", "ate fries :*", "?mentioned Dana", "?mentioned Earl", "?mentioned Nebraska"],
  ),
  note(
    "The wedding invitation from Hannah and Colin came in the mail. It's in June, in Vermont, and there is a whole page about what to wear. I haven't seen Hannah since her graduation party, when she told everyone she was never getting married. I'm really happy for her.",
    ["?mentioned Hannah", "?mentioned Colin", "?mentioned Vermont"],
  ),
  note(
    "Signed us up for the pasta class at Eataly next month, me and Nora. She's been talking about it ever since she came back from Bologna. It's on a Sunday and they give you wine, so it can't go too wrong.",
    ["?mentioned Nora", "?mentioned Eataly", "?mentioned Bologna"],
  ),
  note(
    "Went for a run along the river before work, five miles. It was where I used to run with Eric before he moved to Seattle, and I always think of him when I get to the second bridge. My time was terrible but the sun came up right when I turned around.",
    ["?mentioned Eric", "?mentioned Seattle"],
  ),
  note(
    "We're going to Grandma's for Christmas Eve, it's decided. My aunt wanted everyone at hers but nobody has the space. I'm supposed to bring a dessert, so I'm thinking about the lemon tart I made for Thanksgiving two years ago. Made a shopping list tonight and ordered the tart pan.",
    ["?mentioned Grandma Jo", "?mentioned lemon tart"],
  ),
  note(
    "Tessa texted me a picture of the two of us in Rome, from 2014. I'd completely forgotten about that night. We got lost after dinner and ended up at a concert in a church, and some old lady shared her blanket with us. I wrote back that we should do it again, and she sent about forty hearts.",
    ["with Tessa :message", "?mentioned Rome"],
  ),
  note(
    "Coffee with Omar this afternoon. He's moving to Berlin in March, which I still can't believe. I met him on my very first day at the old job, when he showed me where they hid the good snacks. We've had lunch together nearly every week since then. I'm going to miss him so much.",
    ["with Omar", "drank coffee", "?mentioned Berlin"],
  ),
  note(
    "Nothing much today. It's raining and I keep thinking about last summer, when we rented the cabin in Door County with the Millers and swam every single day. Ben caught a fish and cried because he didn't want to kill it. Booked the same cabin for August just now, so at least there's that.",
    ["?mentioned Ben", "?mentioned Door County", "?mentioned Millers"],
  ),
  note(
    "Bought a ticket for the Big Thief show in February. Priya can't come because she's in London that week, and Marcus says he hates standing, so I'm going alone, which is fine. I went alone to see Wilco in 2019 and it was one of the best nights of that year.",
    ["?mentioned Priya", "?mentioned Marcus", "?mentioned Big Thief", "?mentioned Wilco", "?mentioned London"],
  ),
  note(
    "Ran into my old neighbor Lou at the hardware store. He told me that the house on the corner sold for almost a million, and that Mrs. Petrov, who lived there for fifty years, moved in with her daughter in Tampa. She used to give us cookies when we mowed her lawn. I bought the wrong screws, of course.",
    ["with Lou", "?at hardware store", "?mentioned Mrs. Petrov", "?mentioned Tampa"],
  ),
  note(
    "Had the whole family over tonight. Mom made her lasagna, and Dad told the story about how they met, at a bus stop in Cleveland in 1978, with all the voices. I've heard it a hundred times. Aunt Carol fell asleep on the couch around ten and nobody wanted to wake her.",
    ["with Mom", "with Dad", "with Aunt Carol", "ate lasagna :*", "?mentioned Cleveland"],
  ),
  note(
    "Got the tickets for the game on Saturday! Section 112, so pretty close. My brother Nick has never been to a game at Wrigley and he's flying in just for it. I promised him a hot dog and at least one bad song. Can't wait.",
    ["?mentioned Nick", "?mentioned Wrigley"],
  ),
  note(
    "Got two passes for the comedy festival, because Marcus has been begging me to go with him for years. $95 apiece, and that's before parking. I'd much rather stay in, but it will be nice to see him and Leah again, we've hardly seen them since they moved to the suburbs.",
    ["?mentioned Marcus", "?mentioned Leah"],
  ),
  note(
    "Ordered the cookbook Nora wouldn't stop talking about at Thanksgiving. It won't be here until after the holidays. I've already promised her the first lasagna out of it.",
    ["?mentioned Nora"],
  ),
  note(
    "Booked the escape room for the 30th. Dana wanted the haunted one and Sam Okafor wanted the bank heist, so it's the bank heist, because he's paying for dinner.",
    ["?mentioned Dana", "?mentioned Sam Okafor"],
  ),
  note(
    "Omar stopped by after work and we finally put the shelf up. He wants to see the new Dune movie this weekend, and I said I'd get the tickets. It will be good to get out of the house.",
    ["with Omar", "?mentioned Dune"],
  ),
  note(
    "Bought Grandma a heated blanket for Christmas. She'd never ask for one, but Mom says she's cold all the time. I can't wait to see her face.",
    ["?mentioned Grandma Jo", "?mentioned Mom"],
  ),
  note(
    "Tried the ramen place that Priya recommended. She was right about the broth and wrong about the gyoza.",
    ["?at ramen place", "?ate ramen :*", "?ate gyoza :*", "?ate broth :*", "?mentioned Priya"],
  ),
  note(
    "Lunch with Hannah at the deli on Grand. Colin couldn't make it, he'd love to come next time. We split a reuben, and she told me that Theo is engaged.",
    ["with Hannah", "?at deli on Grand", "ate reuben :*", "?mentioned Colin", "?mentioned Theo"],
  ),
  note(
    "Spent the evening making the playlist Eric asked me for, forty songs for his wedding. He wants nothing newer than 1995. It'll be great to have everybody in one room in May.",
    ["?mentioned Eric"],
  ),
  note(
    "Drinks with the team after work. Karen was supposed to come but her kid is sick. Theo told the story about the printer again.",
    ["with Theo", "?with team", "?mentioned Karen"],
  ),
  note(
    "Hadn't seen Walt in about ten years, and then he was standing in front of me at the hardware store. He looks exactly the same. We should get a beer sometime, and this time I mean it.",
    ["with Walt", "?at hardware store"],
  ),
  note(
    "Picked up the suit for Colin's wedding. $40 for letting out the pants, which is an insult in more than one way. I'm looking forward to it though, the whole old crew is going to be there.",
    ["?mentioned Colin"],
  ),
  note(
    "Grandpa would have loved today. First snow, and the whole street out shoveling. I made his pancakes and burned the first two, like he always did.",
    ["ate pancakes :*", "?mentioned Grandpa"],
  ),
  note(
    "FaceTimed with Tessa while I cooked. She really wants me to come to Lisbon in the spring, and I'm this close to saying yes. Made the lentil soup, it was okay.",
    ["with Tessa :video", "ate lentil soup :*", "?mentioned Lisbon"],
  ),
  note(
    "Nobody wanted to come to the movies, so I went by myself. Saw Paddington 2 for the third time. Dana says I have a problem.",
    ["watched Paddington 2 :*", "?mentioned Dana"],
  ),
];

/** Kept apart until the rules were done. */
export const UNSEEN_OTHER_DAYS: TrialOldNote[] = [
  note(
    "Put down the deposit for the beach house today. It's the same one where Dana broke her toe on the stairs in 2021, so I've already asked them about the railing. Six of us this time, and Omar is bringing his new girlfriend. $1,200 for the week, split six ways.",
    ["?mentioned Dana", "?mentioned Omar"],
  ),
  note(
    "I was at the dentist this morning, and in the waiting room they had the same fish tank as the one at Dr. Moore's when I was little. My mother used to bribe me with a milkshake from Zephyr's afterwards. No cavities. I bought myself a milkshake on the way home anyway, for old times' sake.",
    ["?drank milkshake :*", "?ate milkshake :*", "?mentioned Dr. Moore", "?mentioned Zephyr's", "?mentioned Mom"],
  ),
  note(
    "Priya came over to help me pack. We found the menu from Luna Rossa, where we had my thirtieth birthday, and the napkin that Sam Reyes drew on. We got nothing done for an hour after that. The kitchen is all in boxes now, so it's takeout until Friday.",
    ["with Priya", "?mentioned Sam Reyes", "?mentioned Luna Rossa"],
  ),
  note(
    "Phoned Grandpa for his birthday. He told me about the winter of 1962 again, when he and his brother Walt walked across the frozen lake to see a movie. He can't remember what he had for breakfast, but he remembers the movie. It was The Music Man. I'm going to visit him in January.",
    ["with Grandpa :call", "?mentioned Walt", "?mentioned The Music Man"],
  ),
  note(
    "Booked a table at Alinea for our anniversary, which took three alarms and two browsers. The last time we went somewhere that fancy was on our honeymoon, and we stopped for pizza on the way home. Not telling Dana until the day itself.",
    ["?mentioned Dana", "?mentioned Alinea"],
  ),
  note(
    "The kids from next door rang the bell to sell cookies for their school trip. I bought six boxes because I remember how I had to do that, and only Mr. Kowalski on the second floor ever bought anything. The mint ones are already gone.",
    ["?ate cookies :*", "?ate mint cookies :*", "?mentioned Mr. Kowalski"],
  ),
  note(
    "Lunch with Nora at the museum café. She's planning a surprise party for Mom's sixtieth in May and wants to fly Uncle Pete in from Phoenix. I have to keep my mouth shut for five months. The soup was fine.",
    ["with Nora", "?at museum café", "ate soup :fine", "?mentioned Mom", "?mentioned Uncle Pete", "?mentioned Phoenix"],
  ),
  note(
    "Somebody at work brought in pączki, and all I could think about was Babcia's kitchen, with the radio on and flour everywhere. She let me do the jam. I haven't had one that good since she died. Ate two anyway.",
    ["ate pączki :*", "?mentioned Babcia"],
  ),
  note(
    "Exhausting day, four meetings back to back. In the last one we found out that Karen is leaving in the spring, and that Theo will take over the team. I worked for Theo in 2018 and it was fine, he just writes very long emails. Ordered Thai and fell asleep before it came.",
    ["?ate Thai :*", "?mentioned Karen", "?mentioned Theo"],
  ),
  note(
    "Went by the old apartment with Marcus to pick up the mail. The new people have painted the door yellow. We lived there for six years, and it's where I met Dana, at the party where the sink came off the wall. Marcus wants to put up a plaque. Got a burger on the way back.",
    ["with Marcus", "?at old apartment", "ate burger :*", "?mentioned Dana"],
  ),
  note(
    "Finally bought the concert tickets Leah kept sending me links to. $210 for the two of us, and we'll be so far up that we might as well stay home. She owes me.",
    ["?mentioned Leah"],
  ),
  note(
    "Emailed the landlord about the heating, again. My brother thinks I should just stop paying. It'll be good to talk it through with Dana when she's back from Denver.",
    ["?with landlord :message", "?mentioned Dana", "?mentioned brother", "?mentioned Denver"],
  ),
  note(
    "Breakfast at Lou Mitchell's with Mom. She'd like to take Grandma there for her ninetieth, but the stairs are a problem. The waitress gave us both a box of Milk Duds.",
    ["with Mom", "at Lou Mitchell's", "?ate Milk Duds :*", "?mentioned Grandma Jo"],
  ),
  note(
    "Got the good camera out of the closet, because Omar wants pictures of the baby before she can walk. Took a hundred of my own feet to remember how it works.",
    ["?mentioned Omar"],
  ),
  note(
    "Ran into Eric at the gym. He was supposed to be in Seattle! He wants me to meet his girlfriend, so we're all having dinner on Saturday.",
    ["with Eric", "?at gym", "?mentioned Seattle"],
  ),
  note(
    "Wrapped presents all evening. Tessa's is the one I'm proud of, an old map of the town she grew up in. I can't wait to give it to her.",
    ["?mentioned Tessa"],
  ),
  note(
    "Book club tonight, five of us. Hannah hated the ending and Priya cried at it. Nora hasn't shown up since October, we should check on her.",
    ["with Hannah", "with Priya", "?mentioned Nora"],
  ),
  note(
    "My sister has wanted to see the northern lights since she was nine, so that's her birthday present sorted. Flights to Tromsø, first week of March, $780 each. I'm not telling her until the morning we leave.",
    ["?mentioned sister", "?mentioned Tromsø"],
  ),
];
