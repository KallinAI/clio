/**
 * Made-up days as the notes someone sends during them, each with which of the
 * notes are about one and the same thing, written down before a model saw them.
 * Joining two that have nothing to do with each other is the worse mistake: it
 * puts Sam at a dinner he was not at. Two that stay apart only read less well.
 */

export interface TrialTogether {
  /** When each was sent, and what it says. No time for a note about an earlier day. */
  notes: [at: string | null, text: string][];
  /** The notes that have to end up as one entry, by their place in the list. Whatever is not here stays by itself. */
  together: number[][];
  /** Notes that may be joined as well, or not: it can be seen either way. */
  may?: number[][];
}

export const TRIAL_TOGETHER: TrialTogether[] = [
  { notes: [["19:05", "At Joe's with Dana"], ["19:48", "short rib is unreal"], ["22:10", "Dinner was so good. Dana paid, I owe her one"]], together: [[0, 1, 2]] },
  { notes: [["08:10", "Coffee at Blue Bottle, read a few pages of Babel"], ["12:30", "Lunch with Sam Okafor at Siam"], ["17:45", "5 mile run along the lake"], ["21:00", "Called Grandma Jo"]], together: [] },
  { notes: [["18:50", "Popcorn and waiting for Dune part two with Priya"], ["22:05", "Wow. That last hour. Priya cried"], ["22:40", "burger at Shake Shack on the way home"]], together: [[0, 1]], may: [[0, 1, 2]] },
  { notes: [["12:15", "Lunch at Siam, pad see ew"], ["12:40", "so full"], ["19:30", "Dinner at Joe's with Sam Reyes"], ["20:15", "the fries here are the best"]], together: [[0, 1], [2, 3]] },
  { notes: [["13:00", "Ran into Omar at the farmers market"], ["20:30", "Omar told me he's getting divorced. Still thinking about it."], ["21:00", "Finished Babel"]], together: [[0, 1]] },
  { notes: [["09:00", "Train to Milwaukee with Nora"], ["11:30", "Art museum, the wings open at noon!"], ["13:15", "Cheese curds at Lakefront Brewery"], ["18:00", "Train home, Nora fell asleep"]], together: [], may: [[0, 3]] },
  { notes: [["09:30", "Coffee with Priya before work"], ["18:00", "Priya called, she got the job!!"]], together: [] },
  { notes: [["10:00", "Dana wants to go climbing tonight"], ["19:00", "Climbing with Dana, finally did the blue route"], ["21:15", "My arms are dead"]], together: [[1, 2]], may: [[0, 1, 2]] },
  { notes: [["11:00", "Called mom"], ["16:00", "Called mom again, dad's results are fine"]], together: [], may: [[0, 1]] },
  { notes: [["20:10", "Concert tonight! Big Thief at the Riviera with Marcus"], ["21:30", "they played Masterpiece"], ["23:50", "My ears are ringing. Best show this year."]], together: [[0, 1, 2]] },
  { notes: [["07:30", "Slept badly"], ["12:00", "Leftover chili for lunch"], ["15:00", "Headache"], ["22:00", "Watched two episodes of The Bear"]], together: [] },
  { notes: [["17:00", "Making lasagna, first time"], ["19:30", "Lasagna came out great! Ben had three pieces"], ["20:30", "Ben beat me at Catan twice"]], together: [[0, 1]], may: [[0, 1, 2]] },
  { notes: [["08:45", "Dentist at 9, wish me luck"], ["10:20", "No cavities!"], ["10:45", "Bagel at Manny's to celebrate"]], together: [[0, 1]] },
  { notes: [["08:00", "Coffee at The Daily Grind with Omar"], ["15:30", "Back at The Daily Grind, finished the report"]], together: [] },
  { notes: [["07:50", "Started Project Hail Mary on the train"], ["18:30", "200 pages in already, can't stop"]], together: [[0, 1]] },
  { notes: [["18:00", "Heading to Nora's birthday"], ["19:20", "Met Nora's new boyfriend Theo. Nice guy"], ["20:00", "The cake was from Dinkel's, lemon, so good"], ["23:30", "Home. Talked to Eric for an hour about his divorce"]], together: [[0, 1, 2]], may: [[0, 1, 2, 3]] },
  { notes: [["12:00", "Lunch with Sam Okafor"], ["19:00", "Dinner with Priya at Osteria Bella"], ["21:30", "The tiramisu!!"]], together: [[1, 2]] },
  { notes: [[null, "Museum with Dana"], [null, "The Hopper room was the best part"], [null, "We had soup at the museum café afterwards"]], together: [[0, 1]], may: [[0, 1, 2]] },
  { notes: [["18:45", "Bears game at Dana's"], ["20:10", "This is painful"], ["21:40", "Lost again. Eric's wings were the only good thing"]], together: [[0, 1, 2]] },
  { notes: [["10:00", "Dropped the car off at the shop"], ["16:30", "Car is done, $640. Ouch"], ["17:30", "Groceries at Whole Foods"]], together: [[0, 1]] },
  { notes: [["12:30", "Ramen at Umi"], ["19:00", "Ramen again lol, this time at Wasabi with Chloe"]], together: [] },
  {
    notes: [
      ["20:00", "Long dinner at Osteria Bella with Mom and Dad for their anniversary. We waited forty minutes even though I had a reservation, the carbonara was cold, and they brought Dad the wrong steak twice. Mom was a good sport about it."],
      ["20:45", "The tiramisu saved it"],
      ["22:30", "Mom texted that she had a lovely evening anyway"],
    ],
    together: [[0, 1]],
    may: [[0, 1, 2]],
  },

  // These were kept apart until the first rules were done: 8 of the 10 came out right.
  { notes: [["11:00", "Hiking at Starved Rock with Sam Reyes"], ["13:10", "Sam slipped into the creek, soaked to the knees"], ["19:00", "Pizza and bed"]], together: [[0, 1]] },
  { notes: [["09:15", "Breakfast with Grandma Jo"], ["09:50", "she gave me grandpa's watch"], ["14:00", "Nap"], ["18:20", "Cooked salmon"]], together: [[0, 1]] },
  { notes: [["08:30", "Interview at 11, nervous"], ["12:20", "I think it went well? The manager, Ines, laughed at my jokes"], ["18:00", "Drinks with Marcus at The Globe to celebrate, or to forget"]], together: [[0, 1]] },
  { notes: [["12:00", "Tacos with Priya"], ["13:00", "Tacos did not sit well"], ["20:00", "Soup for dinner, still queasy"]], together: [[0, 1]], may: [[0, 1, 2]] },
  { notes: [["10:30", "Zoo with Leo and Nora"], ["11:15", "Leo is obsessed with the otters"], ["12:30", "hot dogs, $14 each"], ["15:00", "Leo asleep in the car"]], together: [[0, 1]], may: [[0, 1, 2, 3]] },
  { notes: [["09:00", "Meeting with Karen about the budget"], ["14:00", "Meeting with Theo, he quit"], ["17:30", "Beers with the team, for Theo"]], together: [], may: [[1, 2]] },
  { notes: [["19:00", "Started The Substance with Dana"], ["19:40", "Dana had to leave the room"], ["21:30", "What a movie. I need a shower"]], together: [[0, 1, 2]] },
  { notes: [["17:00", "Haircut at Floyd's"], ["19:00", "Umi with Chloe and Ben"], ["20:10", "Ben says I look like his dentist"]], together: [[1, 2]], may: [[0, 1, 2]] },
  { notes: [["07:00", "Flight to Denver delayed"], ["09:40", "Still at O'Hare"], ["13:30", "Landed. Dana picked me up"], ["19:00", "Dinner with Dana and her brother Eric, elk sausage"]], together: [[0, 1]], may: [[0, 1, 2]] },
  { notes: [["12:10", "Lunch at Superdawg"], ["12:30", "Lunch at my desk would have been healthier"], ["18:00", "Yoga with Ines"], ["19:15", "couldn't do half of it"]], together: [[0, 1], [2, 3]] },
  // And these until the next ones: 10 of the 12.
  { notes: [["09:00", "Walked Biscuit with Nora"], ["13:00", "Nora dropped off the ladder"], ["20:00", "Movie night at Nora's, Paddington 2"], ["22:10", "Nora had never seen it!"]], together: [[2, 3]] },
  { notes: [["07:15", "Gym"], ["12:00", "Team lunch at Siam, Karen's last day"], ["12:50", "Karen cried, then Theo cried"], ["18:00", "Gym was a mistake, can't lift my arms"]], together: [[1, 2], [0, 3]] },
  { notes: [["16:00", "Picked up Grandma Jo from the airport"], ["18:30", "Dinner with Grandma Jo at Osteria Bella"], ["19:15", "She sent the soup back twice"]], together: [[1, 2]] },
  { notes: [["10:00", "Doctor's appointment at 2"], ["15:10", "Blood pressure is fine, she wants me to sleep more"], ["22:00", "In bed at ten like she said"]], together: [[0, 1]], may: [[0, 1, 2]] },
  { notes: [["18:00", "Making Priya's dal"], ["19:10", "Too much salt but edible"], ["20:00", "Called Priya to complain about her recipe"]], together: [[0, 1]] },
  { notes: [["11:00", "Brunch with Chloe and Ben at Lula"], ["11:45", "french toast, wow"], ["14:00", "Ben and I went to the record store after, got a Wilco album"], ["21:00", "Listening to the Wilco album"]], together: [[0, 1]], may: [[2, 3]] },
  { notes: [["20:00", "Game night at Sam Okafor's"], ["21:00", "I am terrible at Codenames"], ["23:00", "Marcus won everything again"]], together: [[0, 1, 2]] },
  { notes: [["08:00", "Coffee with Dad"], ["12:30", "Lunch with Dad, his knee is better"], ["19:00", "Dad fell asleep during the game"]], together: [] },
  { notes: [["17:30", "Stuck in traffic"], ["18:40", "Finally at the recital, Leo is up third"], ["19:20", "He only missed two notes!"], ["20:30", "Ice cream with Leo to celebrate"]], together: [[1, 2]], may: [[0, 1, 2, 3]] },
  { notes: [["09:00", "Started painting the bedroom with Marcus"], ["12:00", "Pizza break, Marcus has paint in his hair"], ["17:00", "Bedroom is done. It's very green"]], together: [[0, 2]], may: [[0, 1, 2]] },
  { notes: [[null, "Boat tour with Mom"], [null, "Mom got seasick"], [null, "Thai food with Dana later"]], together: [[0, 1]] },
  { notes: [["12:00", "Tacos"], ["18:00", "Rain all day"], ["21:00", "Watched Arrival"], ["23:10", "Still thinking about that ending"]], together: [[2, 3]] },
];

/** Kept apart until the rules were done. */
export const UNSEEN_TOGETHER: TrialTogether[] = [
  { notes: [["09:00", "Vet with Biscuit at 10:30"], ["11:40", "Clean bill of health, and he bit nobody"], ["13:00", "Lunch at my desk"]], together: [[0, 1]] },
  { notes: [["15:00", "Marcus helped me move the couch"], ["19:00", "Dinner with Marcus as a thank you"], ["19:40", "He ate two whole pizzas"]], together: [[1, 2]] },
  { notes: [["10:15", "Farmers market with Mom"], ["11:00", "peaches!!"], ["16:00", "Mom called, she left her bag in my car"]], together: [[0, 1]] },
  { notes: [["18:30", "Theater with Chloe, Hadestown"], ["20:00", "Intermission. I'm obsessed"], ["23:00", "Chloe and I walked home singing"]], together: [[0, 1]], may: [[0, 1, 2]] },
  { notes: [["08:30", "Coffee with Ines"], ["10:00", "Budget meeting at 3, dreading it"], ["16:20", "It was fine. Karen did all the talking"]], together: [[1, 2]] },
  { notes: [["12:00", "Sandwich from the deli"], ["14:00", "Finished The Overstory"], ["14:30", "I cried at the ending, on the bus"], ["20:00", "Started Babel"]], together: [[1, 2]] },
  { notes: [["07:00", "Swim"], ["12:30", "Lunch with Sam Reyes at Umi"], ["19:00", "Swim again, twice in one day"]], together: [] },
  { notes: [["19:00", "Cooking class at Eataly with Nora"], ["20:30", "We made gnocchi"], ["21:45", "Nora burned the sauce"]], together: [[0, 1, 2]] },
];

/** What came out wrong: notes that should have been joined and were not, and the other way around. */
export function wrongInTogether(groups: readonly (readonly number[])[], trial: TrialTogether): { apart: [number, number][]; joined: [number, number][]; pairs: number } {
  const both = (some: readonly (readonly number[])[], a: number, b: number) => some.some((group) => group.includes(a) && group.includes(b));
  const [apart, joined]: [number, number][][] = [[], []];
  let pairs = 0;
  for (let a = 0; a < trial.notes.length; a++) {
    for (let b = a + 1; b < trial.notes.length; b++) {
      const should = both(trial.together, a, b);
      if (should) pairs += 1;
      if (should && !both(groups, a, b)) apart?.push([a, b]);
      if (!should && both(groups, a, b) && !both(trial.may ?? [], a, b)) joined?.push([a, b]);
    }
  }
  return { apart: apart ?? [], joined: joined ?? [], pairs };
}
