import type { LogNames } from "./oldNote.ts";
import type { TrialOldNote } from "./oldNoteTrial.ts";

/**
 * Short notes the way people jot them down, by two authors who did not know
 * the rules, and who was there according to them. Most name somebody in
 * passing, like "teo up on the table screaming". Only the people
 * count here. Whoever comes up and was not there is in none of the answers, and
 * neither are cats, dogs and restaurants. The rules have been held against all
 * of these since, so new notes will do somewhat worse.
 */

/** What is right, as in `oldNoteTrial.ts`: "with teo", "with Aoife :call", and "?with" for somebody who may be there and need not. */
const who = (text: string, ...right: string[]): TrialOldNote => ({ date: "2026-12-10", text, right, entries: [0, 9] });

/** Nobody of these is in the log yet. */
export const NOBODY_YET: LogNames = { people: [], places: [], tags: [] };

export const TRIAL_WHO: TrialOldNote[] = [
  who("9 hrs on the bike, 41 drops, legs r cooked. noodels w teo after, he paid for once", "with teo"),
  who("well I was over at Dolores's and we had the pea soup and she told me Winnie broke her hip on the ice poor thing and I said those shoes I always said it was the shoes", "with Dolores"),
  who("Snow day! No school. Built a fort in the living room and the kids lived in it until bedtime. My back is ruined."),
  who("Sunday roast at my parents'. Declan carved, Aoife and Mam fought over the gravy for twenty minutes, Kofi fell asleep under the table. Fergus is still in Perth, so it was almost quiet.", "with Declan", "with Aoife", "with Mam", "with Kofi"),
  who("sick, day 2. nobdy home. ximena keeps texting me pics of her lunch, cruel", "with ximena :message"),
  who("Blood test at nine, nothing to eat since supper. The girl found the vein first go, and I do notice these things. Best toast of my life afterwards."),
  who("will came in late as usual but patched my tube in 2 min so i didnt lose the shift. owe him a beer", "with will"),
  who("The staff meeting ran over, as always. Afterwards I walked to the bus with Ms. Lindqvist, and we swore never to join another committee.", "with Ms. Lindqvist"),
  who("it would have been Harold's birthday today so I made the lemon cake and ate one slice and took the rest next door and their little boy waved at me from the stairs"),
  who("gravy brought a live mouse in thru the window. teo up on the table screaming. showed wren on facetime, she wants to keep it", "with teo", "with wren :video"),
  who("Parents' evening: Mrs. Vandermeer cried, Mr. Haddad never came, coffee gone by six. Home at half past nine. Shoes off.", "with Mrs. Vandermeer"),
  who("rained. rode. rained more. some guy yelled at me to use the bike lane. i was in it"),
  who("Cards this afternoon. Art won again, which I put down to cheating, and then he had the nerve to pay for the cake.", "with Art"),
  who("Big fight with Aoife on the phone about who takes Mam for Christmas. I hung up on her. Not proud of it.", "with Aoife :call"),
  who("show at the old cannery w anh & jonno. juno vask played the whole first album n i cried at track 4", "with anh", "with jonno"),
  who("so Mark drove me to the eye doctor and we sat there an hour and a half for ten minutes with Dr. Okonkwo and Siobhan would have come but she has the flu", "with Mark", "with Dr. Okonkwo"),
  who("Swimming w/ Esi. Whole face in the water, finally!! Then chips in the car, heater on.", "with Esi"),
  who("movie night on our couch. wren snored thru the entire thing again, even the explosions", "with wren"),
  who("Walked Pepper round the pond twice. She saw a heron and lost her mind. Post office, chemist, bread from Miller's, still warm."),
  who("Uncle Pat's funeral in Sligo. It rained the whole way through, Declan sang at the grave, and Aunt Breda held my hand the entire time.", "with Declan", "with Aunt Breda"),
  who("delivered a wedding cake by bike n it survived!! moms flying in friday, gotta scrub the bathroom"),
  who("choir tonight and I sat next to Joy and we laughed so hard at the new man's tie that we got a look and then we both forgot to come in", "with Joy"),
  who("critical mass tonight, like 300 bikes. rode w bashir, jonno had to work. think i saw priya way up front but maybe not", "with bashir", "?with priya"),
  who("Marked 28 spelling tests. Laundry. Nits again, all of us. Wine."),
  who("Sat with Grace at the hospital for a couple of hours, and she knew me today. Nobody checked the drip once, I ask you. Rang May afterwards to tell her.", "with Grace", "with May :call"),
  who("lasagna w wren, burnt the edges on purpose. ate it standing up, too hungry for plates", "with wren"),
  who("Zainab read a whole page out loud today, first time since September. I had to look out of the window for a minute.", "with Zainab"),
  who("Dull old day, nothing on the television. Dolores is coming Thursday with her casserole, heaven help me. Cut my toenails, that was the event."),
  who("mags chewed me out in front of the whole depot. bashir stuck up for me tho, legend. still mad abt it", "with mags", "with bashir"),
  who("Christmas market with Kwame, just the two of us for once. Overpaid for a candle and didn't even mind.", "with Kwame"),
  who("Mark called from the airport and his flight is late again and I told him eat something proper and he said he is forty six and I said well eat something then", "with Mark :call"),
  who("flat tire outside frankie's pizza. then a second one. walked 3 km in cleats, hate everything"),
  who("Took the train up to see Imogen and little Arlo. He has Harold's chin, rest his soul. I held that baby the whole afternoon and my arm is dead.", "with Imogen", "with Arlo"),
  who("Kofi's party today. Eleven six-year-olds, one trampoline, two ice packs. The cake leaned but it held.", "with Kofi"),
  who("6am ferry to the island w tomasz, bikes n one sandwich between us. sunburnt knees, worth it", "with tomasz"),
  who("Field trip forms finally done. Kwame is in Rotterdam until Thursday, so it was pancakes for dinner and nobody complained."),
  who("the power went out around for and I sat in the kitchen with the candles and the radio like when I was a girl and honestly it was lovely until my feet went cold"),
  who("climbing gym w/ sunny for his bday. got him new chalk, forearms r jelly, did the green one finally", "with sunny"),
  who("Took Murphy to the vet because he ate half a glue stick. He is fine, I am not. St. Anne's was closed for the storm anyway."),
  who("Finished the last Elspeth Crane. It was the doctor who did it, it always is. Then tea, the news, and bed."),
  who("Juno up all night, 102.4. Took her to Dr. Osei first thing. Ear again. Pink medicine, cartoons, both of us on the floor. Marisol in Denver till Friday.", "with Juno", "with Dr. Osei"),
  who("laundry took three hours. lost one sock and most of my will to live. dinner was crackers and one grape"),
  who("Gym after work, Tomasz showed up 40 min late and then flashed my porject. Fingers wrecked. Pad thai on the way home", "with Tomasz"),
  who("mama called at 5am because time zones are a rumor to her. told her i'm eating well. i was holding a pop tart", "with mama :call"),
  who("the van is still in the shop so Art drove me to the wholesaler and he talked about his divorce the whole way there and the whole way back and I bought way too much butter", "with Art"),
  who("Errands: spare key, stamps, chalk, oat milk, return the drill to Murphy's Hardware (closed on mondays?? since when)"),
  who("friendsgiving at zeynep's. her cat habeas sat in the mashed potatoes and we ate around him. i have never missed lola's cooking more", "with zeynep"),
  who("First day outside since October w Tomasz + Dave!! Cold but super sticky, tore a flapper on the last route. Ximena still in the boot, sent us a sad selfie", "with Tomasz", "with Dave", "with Ximena :message"),
  who("Found Oma's card for the poppy seed cake. Baked it. Close. Not the same."),
  who("moot court. my knees were audible. the judge asked if i needed water. hope won best speaker and i screamed so loud we got a warning", "with hope"),
  who("Zoo with Juno. Goats good. Lion asleep. Penguins best.", "with Juno"),
  who("My one-on-one was moved again because Mark is in Lisbon until Monday. I spent the day removing old feature flags, which was oddly satisfying."),
  who("snow!!! actual snow!!! stood in the parking lot w my mouth open like a carp. a man asked if i was ok. sir i am from the tropics"),
  who("three hours to the lake and Katie fell asleep before the highway so it was me and the radio and I sent Noor a picture of the fog and she wrote back is that a loading screen", "with Katie", "with Noor :message"),
  who("Daycare meeting w/ Ms. Kemi. My kid bites now. Phase, she says. Hope so.", "with Ms. Kemi"),
  who("bea got married today on the other side of the planet without me. wore my good dress to buy milk in her honor"),
  who("On call. Paged at 3, 4:10 and 5, same disk alert every time. Useless all day, closed one ticket, bed by 8"),
  who("so the mixer died at four in the morning and Tibor came in on his day off and we did sixty loaves by hand because Anh is still in Hanoi and now I can't lift my arms", "with Tibor"),
  who("cold called in contracts. forgot how english works. ritwik whispered the answer to me and it was for the wrong case. we go down together", "with ritwik"),
  who("Aunt Ilse's funeral was this morning at St. Brendan's. Dad read the poem and only stopped once. Afterwards there were sandwiches, and cousins I could not place. It rained, which she would have found appropriate.", "with Dad"),
  who("Rain. Invoices. Nine customers. Soup. Bed."),
  who("will and i are no longer speaking. he ate my leftovers and said 'what leftovers' with rice on his chin. betrayal. in my own kitchen", "with will"),
  who("Odile Varga at the Lantern tonight, went alone. She played the whole first record start to finish + 2 encores. Ears ringing, caught teh last bus"),
  who("we had the school group in this morning twenty kids with dough in their hair and Anh dropped a whole tray of eggs and laughed so hard she had to sit down on the flour", "with Anh"),
  who("bday party for a person called drew, whom i had never met. drew cried at the cake. drew gets me. texted migs a blurry pic of it", "with drew", "with migs :message"),
  who("Lunch w/ May from infra at Auntie Wu's, the new dumpling place. Fine, not worth the line. Prod went down while we were paying", "with May"),
  who("Day off. First since August. Crumb ate a whole stick of butter. Vet says wait and see. Sleeping now, dog and me both."),
  who("torts reading. cardozo wrote this a hundred years ago specifically to hurt me. read it three times and understood the word the"),
  who("trivia at the pub, we came third. joaquin knew every flag and would not shut up abt it. jen bailed, early flight tmrw", "with joaquin"),
  who("Phone w/ Gerald. Lease again. Rent up 8% from April. Sat in the van a while after.", "with Gerald :call"),
  who("fever day 3. watched four movies w zeynep, remember none of them. kwabena left soup at the door, knocked and ran. hero. coward. hero", "with zeynep", "?with kwabena"),
  who("I was so bored that I alphabetized the spice rack and then watched climbing videos until one in the morning."),
  who("Took Juno for her first haircut. Screamed. Barber very patient. Kept a curl in an envelope.", "with Juno"),
  who("Fight w Wren about the move again. Slept on the couch. Miso came & sat on me at 4am, at least the cat isn't mad", "with Wren"),
  who("libary till midnight w hope. she has color coded tabs. i have dread. her ex preston once sued a bouncy castle, apparently, and lost", "with hope"),
  who("It is five in the morning and it's snowing sideways and nobody is coming out for bread today and I already made all of it"),
  who("went to see Dr. Banerjee about the shoulder and she pressed on one spot and I almost hit the ceiling and now it's six weeks no overhangs and exercises with a rubber band every morning", "with Dr. Banerjee"),
  who("took the train to the ocean w ritwik. it's the wrong ocean but i'll take it. cried a normal amount. blamed the wind", "with ritwik"),
  who("Christmas. Abuela cooked for twelve, we were four. Juno got a drum and hasn't stopped. Grandpa on video, phone against his ear the whole time.", "with Abuela", "with Juno", "with Grandpa :video"),
  who("Planning dinner for Saturday. Ximena no gluten, Tomasz no spicy, so chili minus everything good. Bought the beans already"),
];
