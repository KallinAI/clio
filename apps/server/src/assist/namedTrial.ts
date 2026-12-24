import type { ReadLink } from "@forget-me-not/schema";
import { norm, words } from "./match.ts";

/**
 * Made-up notes and everybody they name, written down before trying them.
 * Whoever comes up belongs on the entry: somebody in a plan or a memory,
 * whoever a present is for, an author, an actor. A character in a book does
 * not, and neither does a dog, a shop or Santa.
 */
export interface TrialNamed {
  text: string;
  /**
   * "Dev" comes up in it, "with Tamika" was there, "Octavia Butler *" is
   * somebody the writer knows of and does not know, and "?Chopin *" may be
   * there and need not.
   */
  right: string[];
}

const named = (text: string, ...right: string[]): TrialNamed => ({ text, right });

export const TRIAL_NAMED: TrialNamed[] = [
  named("Mailed Oren's package and finally paid the parking ticket.", "Oren"),
  named("Started Parable of the Sower on the train. Octavia Butler wrote this in 1993?? How.", "Octavia Butler *"),
  named("Halloween is at Priya's this year. I told Marcus I would bring the good speaker.", "Priya", "Marcus"),
  named("Rewatched Fleabag, the bus stop scene. Claire's haircut gets me every time. Phoebe Waller-Bridge is a genius.", "Phoebe Waller-Bridge *"),
  named("Reading Pride and Prejudice for book club. Mr. Collins is my manager, I swear. Leonie picked it.", "Leonie"),
  named("Long shift. Dev called in sick so Tamika and I closed alone.", "with Tamika", "Dev"),
  named("Found the scarf Aunt Noreen knitted me in third grade. Still itchy.", "Aunt Noreen"),
  named("Ran 5k in 31 minutes. My cousin Thaddeus would laugh.", "Thaddeus"),
  named("Need to ask Beatriz about the spare key before Friday.", "Beatriz"),
  named("Dreamt that Lionel Messi was my dentist.", "Lionel Messi *"),
  named("Listened to Phoebe Bridgers all morning and cleaned the oven. Milo barked at the vacuum the whole time.", "Phoebe Bridgers *"),
  named("Picked up my prescription at Walgreens, then a slice at Sal's."),
  named("The mayor was on the news again. Grandpa Joe would have thrown his shoe.", "Grandpa Joe"),
  named("Ordered the cookbook Nadia keeps raving about, by Samin Nosrat.", "Nadia", "Samin Nosrat *"),
  named("Practiced the Chopin nocturne for an hour, left hand is a mess. Ms. Abernathy wants it by memory in January.", "Ms. Abernathy", "?Chopin *"),
  named("Hugo's mom texted: he left his helmet at ours.", "Hugo"),
  named("Interview went ok I think. The recruiter, Imani, said that a guy named Walt decides.", "Imani", "Walt"),
  named("Finished the audiobook of Just Kids, read by Patti Smith herself.", "Patti Smith *"),
  named("Theo turned in his two weeks notice today. Rosalind is thrilled, she never liked that place.", "Theo", "Rosalind"),
  named("Snow all day. Shoveled twice, then soup."),
  named("Santa is bringing Juno a scooter, I'm told.", "Juno"),
  named("Kendrick at the stadium in June!!! Marisol is making a list of what they have to play.", "Kendrick *", "Marisol"),
  named("Saw Dune again. Zendaya is barely in it.", "Zendaya *"),
  named("Sorry but Paul Atreides is the villain of Dune, and I told the whole bus."),
  named("Shoshana sent the baby pictures. His name is Ezra, eight pounds.", "Shoshana", "Ezra"),
  named("Walked past the old house. Thought of Mrs. Delacroix and her roses.", "Mrs. Delacroix"),
  named("Bought Ingrid's present, a kite. Wrapping it badly now.", "Ingrid"),
  named("Lunch with Farid. He says Yusuf and Amal are moving to Halifax in spring.", "with Farid", "Yusuf", "Amal"),
  named("Tried the Ottolenghi cauliflower. Kitchen smells like a cathedral.", "?Ottolenghi *"),
  named("Trivia night: we lost because nobody knew who Rosalind Franklin was.", "Rosalind Franklin *"),
  named("The Johnsons next door got a trampoline. Pray for us.", "?The Johnsons", "?Johnsons"),
  named("Game seven! Jokic is not human. Watched at home with chips.", "Jokic *"),
  named("Read Luca three chapters of The Hobbit. He wants a sword like Thorin's.", "with Luca"),
  named("told mags abt the leak, she said call ollie, he knows a guy", "mags", "ollie"),
  named("reread emma for the 5th time, jane austen supremacy. knightley >>> darcy", "jane austen *"),
  named("Got the job!!! Called Mom, then called Mom again. Dad cried, she says.", "with Mom", "Dad"),
  named("Volunteer shift at the shelter. Walked Pepper and a grumpy one named Winston."),
  named("Therapy. Talked about Colin for the whole hour, again.", "Colin"),
  named("Booked the campsite for August. Renske and Bo are in, Femke is a maybe.", "Renske", "Bo", "Femke"),
  named("Woke up late and the pipes were frozen so I melted snow on the stove like some kind of pioneer. Idris from downstairs had the same idea and we met on the stairs with our pots. He said the landlord, Mr. Pettibone, is in Florida until the tenth. Read some Mary Oliver by the window after and felt better about all of it.", "with Idris", "Mr. Pettibone", "Mary Oliver *"),
  named("Rehearsal ran three hours. We're doing Twelfth Night and I'm Malvolio, yellow stockings and all, and Saoirse is Viola and she's so good that I forget my lines. Our director Benedikt keeps quoting Judi Dench at us. On the way home I called Nneka, who can't make opening night because her sister Adaeze is getting married that weekend.", "with Saoirse", "with Benedikt", "with Nneka", "Judi Dench *", "Adaeze"),
  named("Cleaned out the garage for the yard sale. Found Grandma Inez's rolling pin, Tobias's skates, a box of National Geographics and the letter that Wendell wrote me the summer before college. I read it sitting on the paint cans. Sold nothing, gave the skates to the boy across the street, and ordered Thai.", "Grandma Inez", "Tobias", "Wendell"),
  named("The conference in a nutshell: bad coffee, good talks. Dr. Amara Osei's one on soil was the best thing I've heard in years, and she signed my copy of her book. Sat with Lindiwe at lunch and we complained about Gareth, who is our boss and was two tables over. Flight home at nine, asleep by the pretzels.", "?Dr. Amara Osei *", "?Dr. Amara Osei", "with Lindiwe", "Gareth"),
  named("Movie marathon with the roommates because of the storm. We did all three Lord of the Rings and cried at Sam carrying Frodo, every one of us. Kwame had never seen them, can you believe it. Ian McKellen forever. Then the power went out at the end of the third and Delphine told ghost stories about her uncle Anatole until two.", "with Kwame", "with Delphine", "Ian McKellen *", "Anatole"),
  named("Quiet Sunday. Called my sister Magda and she was at the pool with the twins, so we talked for four minutes. Made the lentil soup from Priscilla's recipe and put way too much cumin in it. Started knitting the hat for Baby Otis, who isn't due until March but already has more clothes than I do. The radio said that Dolly Parton gave away another million books.", "with Magda", "Priscilla", "Otis", "Dolly Parton *"),
];

/** By somebody else, who had not tried any of them. Measured once, when the rules were done. */
export const UNSEEN_NAMED: TrialNamed[] = [
  named("kevin bit me again. its fine, washed it. who names a cockatiel kevin"),
  named("mom called while i was elbow deep in a great dane. called her back from the bus. uncle kwabena is selling the house in reading after all. also shes at the greys ep w george n shes not ok", "with mom", "uncle kwabena"),
  named("party at ploys new place, finally. her bf art made 3 kinds of larb n i ate most of all of them. met this guy ferdinand oyelaran who does sound for bands, he worked w bjork once apparently?? then a very dumb hr w chase abt whether the singer in franz ferdinand is called franz (no). wren left early bc of her back. thinking of getting the same couch as ploy. bus home at 1, some dude singing whitney houston the whole way n ngl he was good", "with ploy", "with art", "with ferdinand oyelaran", "bjork *", "with chase", "with wren", "whitney houston *"),
  named("finished the new stephen king at lunch. too long, cried anyway. hodan gets it next, bringing it in tmrw", "stephen king *", "hodan"),
  named("10k in the rain bc im training for that thing in april. shoes are dead. hope the new ones get here b4 sat"),
  named("sixers lost, maxey had 41 n it didnt matter. watched at tundes, he threw a slipper at the tv. then an hr of pats vs genos (its angelos, obviously)", "maxey *", "with tunde"),
  named("matty sent a pic of the baby!! 7lb 9, shes called solveig. mattias is a dad. crying at the bus stop", "with mattias", "solveig"),
  named("farmers mkt w wren n chase. peaches, a weird candle, 1 sunburn. chase will not shut up abt his sourdough", "with wren", "with chase"),
  named("3 yrs today since abuelo chucho died. made his caldo, burned it, made it again. called dad n we mostly talked abt the truck, n how he called every dog he ever met roberto. yamilet posted that pic from the lake where im like 6 w no front teeth. dad says shes moving to denver w that guy idris from her work. not sad exactly. ate the whole pot, then found the old radio on the shelf n put batteries in it n it still works", "abuelo chucho", "with dad", "yamilet", "idris"),
  named("got imanis bday present, the big lego orchid. hid it at hodans so theres no way she finds it", "imani", "hodan"),
  named("stardew til 2am. finally married shane, i can fix him. abigail is being weird abt it"),
  named("rewatched get out w imani. rose is the scariest person in that whole movie n its not close. daniel kaluuya deserved the oscar, jordan peele deserved 2", "with imani", "daniel kaluuya *", "jordan peele *"),
  named("so hodan is leaving the clinic. told us at lunch. shes going back to minneapolis to help her sister ayaan w the twins n maybe finish nursing school. happy for her n also devastated?? who is gonna laugh at my dumb jokes. jomar already asking if his cousin can have her job lol. made her a playlist after work, mostly sade n rihanna n the one beatles song she pretends not to like. last day is the 14th. need a card for everyone to sign n smth from that candle place", "with hodan", "ayaan", "with jomar", "sade *", "rihanna *"),
  named("voted b4 work, line around the block. guy ahead of me in a bernie shirt from 2016, lady behind me telling everyone she shook obamas hand once. got a sticker, cried a lil", "?bernie *", "obama *"),
  named("dr amirkhanian let me do the whole dental by myself today!! patient was a pug named linda, 4 extractions. dr a said good job n bought me a coffee", "with dr amirkhanian"),
  named("lost 3 rounds of madden to wrens nephew tobias. hes 9. he did a dance abt it. also still owe ferdi for the tix", "?madden *", "wren", "with tobias", "ferdi"),
  named("trivia w wren n skye n wrens bf desmond who knows literally everything abt boats n nothing else. lost by 1 pt bc i was so sure it was amelia earhart n it was bessie coleman. skye got every single music one, she can tell its fleetwood mac from like half a second. the host is called gideon n i think he hates us. chase couldnt come, bad oyster. team name was quizzy mcguire (my idea)", "with wren", "with skye", "with desmond", "amelia earhart *", "bessie coleman *", "with gideon", "chase"),
  named("still thinking abt what skye said on sunday. shes right n i hate it. did laundry, all of it, even the sheets. drinks w jomar fri", "skye", "jomar"),
  named("Choir at St. Luke's this evening. Folasade took us through the Fauré again, bar by bar, and Begoña and I have at last agreed on where to breathe.", "with Folasade", "?Fauré *", "with Begoña"),
  named("I collected Nuala's prescription and left it at the desk of the nursing home, as visiting hours were over.", "Nuala"),
  named("I have finished Middlemarch at last. Dorothea deserved better than the pair of them, though I will admit to a weakness for Will Ladislaw."),
  named("Philomena and I took the early train to Dublin for the matinée of Dancing at Lughnasa. Brian Friel never fails me. The young woman playing Rose was marvellous, and the one who played Kate had us both in tears before the interval. Philomena maintains that Meryl Streep was better in the film, which I have not seen. On the way home we sat across from an engineering student named Kyrylo, who comes from Poltava and misses his grandmother's dumplings. I gave him my last sandwich. Home at ten, with sore feet, and glad that we went.", "with Philomena", "Brian Friel *", "Meryl Streep *", "with Kyrylo"),
  named("Orlaith rang from Copenhagen. Little Astrid has lost her first tooth, and Søren starts his new post on the first of the month.", "with Orlaith", "Astrid", "Søren"),
  named("To buy: a card for Hope's retirement, stamps, lamp oil, and the good marmalade from Marks & Spencer.", "Hope"),
  named("The funeral of Tadhg Moynihan was this morning. Father Declan spoke well and briefly, which Tadhg would have liked. Assumpta held my hand for a long time and said very little. Their son Fergal had flown home from Perth with his wife, Thandiwe, whom I had only ever seen in photographs, and she read a poem by Seamus Heaney without a tremor. I taught Fergal chemistry in 1988, and he once set fire to a curtain; he reminded me of it himself over the sandwiches. I came home, took off my good shoes, and sat for a while in the kitchen without the radio.", "Tadhg Moynihan", "with Father Declan", "with Assumpta", "with Fergal", "with Thandiwe", "Seamus Heaney *"),
  named("Storm Dave has taken two panes out of the greenhouse and the lid off the compost. I swept up the glass and will ring the insurance on Monday."),
  named("Grace came at ten to do the windows and stayed until noon, because we fell to talking about Katie Taylor and neither of us would let it go.", "with Grace", "Katie Taylor *"),
  named("There was a documentary about Mary Robinson on the television, and it took me straight back to canvassing with Cormac in the rain in 1990. Eoin rang from Toronto in the middle of it. He has met someone. Her name is Soo-ah, she plays the cello, and he sounds happier than he has since that business with Claudia. I asked whether she plays Bach. He said that this was a very Mam question, and that of course she does. I missed the end of the programme and did not mind.", "Mary Robinson *", "Cormac", "with Eoin", "Soo-ah", "Claudia", "Bach *"),
  named("Lunch with Rosaleen Ní Chonaill, who has been Rosie to me since 1961. She has sold the boat.", "with Rosaleen Ní Chonaill"),
  named("The book club met at Gretel's, seven of us, with Nermin in the chair. We were to discuss The Thursday Murder Club, which I had expected to dislike and did not. Most of us would like to be Joyce, and nobody would admit to being Ron. Richard Osman has clearly spent time among people of our age. Nermin has also seen the film, which Chris Columbus directed, and prefers the book. Haruka could not come, as her mother is visiting from Sendai. Next month it is Elena Ferrante, if the library can find us six copies. Gretel's dog, Winston, ate the last of the shortbread while we were putting on our coats.", "with Gretel", "with Nermin", "Richard Osman *", "Chris Columbus *", "Haruka", "Elena Ferrante *"),
  named("Cormac would have been seventy-four today. I wore the green scarf and told nobody why.", "Cormac"),
  named("The choir supper is put off until the ninth, as Folasade's mother is in hospital in Ibadan. I must ask Begoña for her tortilla recipe before then.", "Folasade", "Begoña"),
  named("I was at the allotment by nine. Haruka was there before me, as ever, and her beans are a foot higher than mine. The roses have come through the wind: the Gertrude Jekyll by the gate has three buds, and the white one that Nuala gave us on our tenth anniversary has climbed over the wall into Mr. Wojciechowski's plot, where I hope he will leave it alone. We drank our tea sitting on the upturned crates and listened to a robin. Haruka is teaching me the Japanese names of the birds. I remember about one in five.", "with Haruka", "?Gertrude Jekyll *", "Nuala", "Mr. Wojciechowski"),
  named("Lorcan called in for the Patrick O'Brian novels I had promised him. He wished to know whether Jack and Stephen ever quarrel, and I said that he would have to read on.", "with Lorcan", "Patrick O'Brian *"),
  named("Portuguese class, lesson six. Inês had each of us describe a famous person without giving the name. I chose Marie Curie, and Frank had it before I reached the second sentence. Rūta chose Cristiano Ronaldo, which took the rest of us ten minutes, because she would only say that he was always very clean. Frank, who was a guard for thirty years, described a man he had once arrested in Mallow, which was not the exercise. At the end Inês played us a song by Amália Rodrigues and we followed the words on a sheet. The homework is the past tense.", "with Inês", "Marie Curie *", "with Frank", "with Rūta", "Cristiano Ronaldo *", "Amália Rodrigues *"),
  named("Colm Tóibín read at the library this evening, and Nermin had kept me a seat. When he signed my copy, I told him that his Eilis was my own cousin to the life, and he laughed.", "with Colm Tóibín *", "with Nermin"),
  named("Okay quick one Thuan found the leak at Mrs. Abernathy's it was the drain line the whole time I could have kissed him", "with Thuan", "Mrs. Abernathy"),
  named("Alright so Paloma's game they lost eleven to two but she got a hit her first real hit and Coach Ferreira jumped so high she lost her hat and Autumn the shortstop slid into second and lost a shoe and her dad Emeka was telling me again how he played in the minors with a guy who played with Nolan Ryan he tells me every game and anyway we got Whataburger after and Gus fell asleep in his french fries and Marisol took a picture and she wants to send it to Mom who does not know how to open a picture but okay", "with Paloma", "with Coach Ferreira", "with Autumn", "with Emeka", "Nolan Ryan *", "with Gus", "with Marisol", "Mom"),
  named("Reminder call Ruben about the trailer and get Paloma her poster board for the Frida Kahlo project before Thursday or I am going to hear about it", "Ruben", "Paloma", "Frida Kahlo *"),
  named("Truck is back with Elvis and he says it's the alternator which is what he said in March so we will see", "with Elvis"),
  named("So I'm on hour six of this audiobook about Shackleton and the boat is stuck in the ice and they're eating penguins and this guy Frank Worsley is finding an island with the sun and a little book of numbers and meanwhile I'm in traffic on 410 complaining about my air conditioning when I do air conditioning for a living and Delroy calls and says they sent the wrong compressor again so I tell him call Big Lou at the warehouse he owes me one and Delroy goes who's Big Lou and I realize Lou retired like two years ago anyway Captain Cook is next I think or something funny", "Shackleton *", "Frank Worsley *", "with Delroy", "Big Lou", "Captain Cook *"),
  named("We did the early service and Pastor Lorraine talked about Job and patience and I about fell asleep and Marisol got me with the elbow and Miss Rose saw the whole thing", "with Pastor Lorraine", "?Job *", "with Marisol", "with Miss Rose"),
  named("Nothing today just drove and drove and ate a burrito at the gas station and my back is killing me so I'm going to bed"),
  named("Okay so the birthday party was at Peter Piper Pizza which is the loudest place on earth and it was for Nico's friend Miles he's thirteen now and his mom Selamawit made this honey bread I would fight somebody for and we talked a good hour about her brother Dawit who drives trucks up in North Dakota and how nobody can get parts and then Nico won a stuffed shark in the claw machine and gave it to Gus and Gus named it Mrs. Johnson and in the car everybody wanted Selena so it was Selena all the way home at full volume", "with Nico", "with Miles", "with Selamawit", "Dawit", "with Gus", "Selena *"),
  named("Watched the Cowboys over at Skip's and Dak threw three interceptions and Skip turned the TV off in the third quarter and just stood there", "with Skip", "Dak *"),
  named("We watched Encanto again that's eleven times now and I know more about Bruno than I know about my own cousins"),
  named("Dinner at Ruben's and his wife Lupe said grace and nobody got past the salad before him and Tío Nacho were going at it about Reagan and Nacho says well your grandfather shook hands with LBJ at a barbecue in Johnson City and Ruben says no he did not and they go back and forth so I called Mom to settle it and she says it was Lady Bird and it was a pie table and she was the one who shook her hand not him so there you go and the brisket was dry but I did not say that to anybody except right here", "with Ruben", "with Lupe", "with Tío Nacho", "Reagan *", "LBJ *", "with Mom", "Lady Bird *"),
  named("Dad would have hated this thermostat he would have stood in front of it with his arms crossed for an hour just hating it", "Dad"),
  named("Paloma got Miss Honey in the school play so I have been Miss Trunchbull in my own kitchen all week running lines and I'm good I'm real good Marisol says I'm too good and the kid who has to eat the cake is this boy Will well Wilhelm his folks just moved here from Germany and Paloma says he practices at lunch with actual cake and her teacher Mr. Villalobos told them Roald Dahl used to taste chocolate for a candy company when he was in school and now she wants that job and honestly so do I", "with Paloma", "with Marisol", "Wilhelm", "Mr. Villalobos", "Roald Dahl *"),
  named("So Marisol's sister is in town Yesenia not the loud one and she brought me hot sauce from Oaxaca so she can stay forever even if it's Gilmore Girls every night and Luke this and Luke that", "Marisol", "with Yesenia"),
  named("So Delroy is reading Epictetus now the philosopher and every time something breaks he goes we do not control the wind boss and Thuan told him Epictetus never did a crawl space in July and I about fell off the ladder and the lady at this house over on Cesar Chavez has a parrot named Carlos who does a perfect smoke alarm so that was four hours of that plus Steely Dan because Delroy had the radio and then Bill Haverkamp called me about the church job and wants a number by Monday so I guess I'm doing math tonight", "with Delroy", "Epictetus *", "with Thuan", "with Bill Haverkamp"),
  named("Mark from the supply house quit so now nobody over there knows where anything is and I stood at that counter forty minutes for one capacitor and I'm fishing with Skip Saturday and I am not bringing my phone", "Mark", "Skip"),
  named("Went by the VA to see Walt and he looks thin but he looks good and his daughter Penny was there from Tacoma and she has him doing puzzles which he hates and he told me again about him and Ernesto driving to Monterrey for a carburetor and Ernesto's been gone what nine years now and there was a Denzel movie on with no sound and the nurse her name was Blessing she let me stay past eight and Walt says when he gets out we're doing brisket and I said yes sir and I hope so I really do and I put on Johnny Cash and didn't call anybody the whole way home", "with Walt", "with Penny", "Ernesto", "?Denzel *", "with Blessing", "Johnny Cash *"),
  named("Okay so parent teacher night and Mr. Haddad says Nico is doing great but he will not stop talking about rockets and I said well sir that's my fault and he's got this partner for the science fair Zoltan I think it's Zoltan and Zoltan's dad already bought two hundred dollars of parts so I guess we are in it now and Nico has a poster of Victor Glover over his bed where I had Emmitt Smith and I told Marisol you know Katherine Johnson did all that math with a pencil and she said good then you can help him with it", "with Mr. Haddad", "Nico", "Zoltan", "Victor Glover *", "Emmitt Smith *", "with Marisol", "Katherine Johnson *"),
];

const isFor = (wanted: string, name: string) => norm(wanted) === norm(name) || (words(wanted).length > 0 && (words(wanted).every((word) => words(name).includes(word)) || words(name).every((word) => words(wanted).includes(word))));

/** What is wrong with everybody that was found in a note, and how many of those it names are there. */
export function wrongInNamed(links: readonly Pick<ReadLink, "role" | "kind" | "name" | "isPublic">[], { right }: TrialNamed): { named: number; found: number; wrong: string[] } {
  const wanted = right.map((line) => ({ may: line.startsWith("?"), there: /^\??with /.test(line), isPublic: line.endsWith("*"), name: line.replace(/^\?/, "").replace(/^with /, "").replace(/\s*\*$/, "") }));
  const people = links.filter(({ kind, role }) => kind === "person" && (role === "with" || role === "mentioned"));
  const wrong: string[] = [];
  let found = 0;
  for (const one of wanted.filter(({ may }) => !may)) {
    const its = people.filter(({ name }) => isFor(one.name, name));
    if (its.length === 0) wrong.push(`missed: ${one.name}`);
    else {
      found += 1;
      if (one.there && !its.some(({ role }) => role === "with")) wrong.push(`was there: ${one.name}`);
      if (one.isPublic !== its.some(({ isPublic }) => isPublic === true)) wrong.push(`${one.isPublic ? "not theirs" : "one of theirs"}: ${one.name}`);
    }
  }
  for (const { name, role } of people) if (!wanted.some((one) => isFor(one.name, name))) wrong.push(`one too many: ${role} ${name}`);
  return { named: wanted.filter(({ may }) => !may).length, found, wrong };
}
