import type { TrialOldNote } from "./oldNoteTrial.ts";

/**
 * Made-up words about old photos (shown.ts), a few sentences about the day they
 * were taken. Such words look back, so "I remember" and "back when" are about
 * that very day, while "two years later" is not. Each has what is right to read
 * out of it, written down before a model saw it, in the same words as for old
 * notes (see oldNoteTrial.ts). Where it was is mostly known from the photos, so
 * a town may be missed.
 */

const about = (text: string, right: string[]): TrialOldNote => ({ date: "2019-08-10", text, right, entries: [1, 1] });

export const TRIAL_PHOTO_WORDS: TrialOldNote[] = [
  about("First night in Tokyo. We were so jet lagged that we had ramen at four in the morning, and it was the best meal of the whole trip.", ["ate ramen :loved/liked", "?at Tokyo :*"]),
  about("This is Dana on the ferry to Miyajima, right before a deer stole her map.", ["with Dana", "?at Miyajima :*", "?at ferry"]),
  about("I remember this one! Marcus had just gotten his license and drove us all the way to Galena in his mom's van. We stopped three times because he was so nervous.", ["with Marcus", "?at Galena :*"]),
  about("Left to right: Nora, Theo, Uncle Pete and me. Taken at the lake house the summer before Theo moved to Denver.", ["with Nora", "with Theo", "with Uncle Pete", "?at lake house", "?mentioned Denver"]),
  about("Grandma's 80th. Everybody came, even Aunt Carol from Phoenix. Leo fell asleep under the table.", ["with Grandma Jo", "with Aunt Carol", "with Leo", "?mentioned Phoenix"]),
  about("Back when we still lived on Elm Street. That's the kitchen before we tore it out. Priya had come over to help us paint and we ended up eating pizza on the floor.", ["with Priya", "ate pizza :*", "?at Elm Street"]),
  about("The day we got Biscuit! She was so small that she slept in my shoe.", ["?with Biscuit"]),
  about("Hiked up to the old fire tower with Omar and Tessa. We thought it would take an hour and it took four. Tessa still brings it up every time we see each other.", ["with Omar", "with Tessa", "?at fire tower"]),
  about("This was the last time we were all at the cabin together, the year before Grandpa died. He taught me how to gut a fish that day, and I hated it.", ["with Grandpa", "?at cabin"]),
  about("Hannah and Colin's wedding in Vermont. It rained the whole day and nobody cared. Hannah's dad cried more than anyone.", ["with Hannah", "with Colin", "?at Vermont :*", "?with Hannah's dad"]),
  about("Theo's first day of kindergarten. He refused to take off the backpack, even at dinner.", ["with Theo"]),
  about("I think this was the place with the amazing dumplings? Eric said he'd been there every week since he moved to Seattle. We went twice in three days.", ["with Eric", "ate dumplings :loved/liked", "?mentioned Seattle"]),
  about("Concert at Red Rocks. The National played for two and a half hours and it was freezing. I went with Sam Reyes and her sister.", ["with Sam Reyes", "at Red Rocks :*", "?listened The National :*", "?watched The National :*"]),
  about("Can't believe how young we all look here. Must have been Ben's graduation party, because Chloe is wearing that awful yellow dress. I ran into Mr. Donnelly there and he didn't recognize me.", ["with Ben", "with Chloe", "with Mr. Donnelly"]),
  about("Nothing special, just a really good Sunday. Pancakes, then the park, then we watched Spirited Away with the window open.", ["ate pancakes :*", "watched Spirited Away :movie *"]),
  about("Omg the haircut. Marcus talked me into it the week before and I regretted it until Christmas.", ["?mentioned Marcus"]),
  about("Our room in Lisbon had no window, so we spent every evening on these steps with the wine from the corner store. That's Inês, who ran the place.", ["?with Inês", "drank wine :*", "?at Lisbon :*"]),
  about("Mom took this picture. Dad had burned the turkey and we all went to Joe's instead, on Thanksgiving, in our good clothes.", ["with Mom", "with Dad", "at Joe's Diner :*"]),
  about("Visited Priya in Boston. She had just started at the hospital and only had one day off, so we walked the Freedom Trail in the snow and she told me about a surgeon who sings.", ["with Priya", "?at Boston :*", "?at Freedom Trail :*"]),
  about("Day two. Everyone else had food poisoning, so I went to the museum alone.", ["?at museum"]),
  about("I always forget how tiny our first apartment was. Dana and Sam Okafor helped us carry the couch up four floors and we paid them in tacos.", ["with Dana", "with Sam Okafor", "?ate tacos :*"]),
  about("You can see Grandma in the background, waving. She'd just beaten all of us at cards, again.", ["with Grandma Jo", "?played cards :*"]),
  about("That's the car I sold to Eric two years later. We drove it to the Badlands and back without a radio.", ["?mentioned Eric", "?at Badlands :*"]),
  about("Zion, the Narrows. Water up to my chest and Nora laughing at me the entire time. I've wanted to go back every year since.", ["with Nora", "?at Zion :*", "?at Narrows :*"]),
];

/** Kept apart until the rules were done, to see how well those do on words they were not made for. */
export const UNSEEN_PHOTO_WORDS: TrialOldNote[] = [
  about("The morning after the storm. Marcus and I walked down to see if the pier was still there, and it wasn't.", ["with Marcus", "?at pier"]),
  about("Remember the goat? It ate Tessa's ticket and we had to talk our way onto the train back to Cusco.", ["with Tessa", "?at Cusco :*"]),
  about("Dad's retirement dinner at Carmine's. His old boss gave a speech that went on forever. I had the lobster ravioli and I still think about it.", ["with Dad", "at Carmine's :*", "ate lobster ravioli :*", "?with old boss"]),
  about("This must be the trip when Omar lost his passport. He isn't in any of the pictures because he spent the whole day at the embassy.", ["?mentioned Omar"]),
  about("From left: me, Chloe, Ben, and the guy who sold us the tent. We never saw that tent again.", ["with Chloe", "with Ben"]),
  about("Snow day! School was closed and we built a whole family of snowmen with the Alvarez kids.", ["?with Alvarez kids", "?with Alvarez"]),
  about("We used to go to Lou's every single Friday. This was the night Theo lost his first tooth in a slice of deep dish.", ["with Theo", "at Lou's :*", "ate deep dish :*"]),
  about("Priya's going-away party. I didn't cry until the next morning.", ["with Priya"]),
  about("The view from our hotel in Athens. It was over a hundred degrees, so we stayed in until six and watched The Bear on my laptop.", ["watched The Bear :tv *", "?at Athens :*"]),
  about("I took this right before Dana told me she was pregnant. I had no idea why she wouldn't touch her wine.", ["with Dana"]),
  about("My first marathon! Eric flew in from Seattle just to hold up a sign at mile 20. I couldn't walk down stairs for a week.", ["with Eric", "?mentioned Seattle"]),
  about("One of the last pictures I have of Uncle Pete. He grilled, like always, and complained about the Bears, like always.", ["with Uncle Pete"]),
  about("Can't remember whose birthday this was. Nora's, maybe? The cake was shaped like a shark.", ["?with Nora", "?ate cake :*"]),
  about("When we got to the top Sam Okafor pulled a whole pineapple out of his bag. He had carried it for nine miles.", ["with Sam Okafor", "?ate pineapple :*"]),
  about("Ada was eleven days old here. My parents drove through the night to meet her.", ["with Ada", "?with parents"]),
  about("The bookstore in Porto that's supposed to have inspired Harry Potter. It didn't, as I learned years later, but the stairs are beautiful. Hannah bought six books and had to wear three sweaters on the plane.", ["with Hannah", "?at Porto :*", "?at bookstore :*", "?mentioned Harry Potter"]),
];
