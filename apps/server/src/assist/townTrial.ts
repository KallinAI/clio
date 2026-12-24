import type { ReadNote } from "@forget-me-not/schema";
import { TRIAL_LONG_NOTES, TRIAL_OTHER_DAYS, UNSEEN_LONG_NOTES, UNSEEN_OTHER_DAYS } from "./noteTrial.ts";

/**
 * Made-up notes that speak of a town (townsSaid.ts), and whether the writer was
 * there that day. What is right was written down before a model saw them. "?"
 * marks a town that is right either way, and `not` has the ones that only come up.
 */
export interface TrialTowns {
  text: string;
  right: string[];
  not: string[];
}

/** A whole note from the long ones, by some words of it. */
function noteWith(words: string): string {
  const note = [...TRIAL_LONG_NOTES, ...UNSEEN_LONG_NOTES, ...TRIAL_OTHER_DAYS, ...UNSEEN_OTHER_DAYS].find(({ text }) => text.includes(words));
  if (!note) throw new Error(`No note has "${words}"`);
  return note.text;
}
const there = (text: string, ...right: string[]): TrialTowns => ({ text, right, not: [] });
const comesUp = (text: string, ...not: string[]): TrialTowns => ({ text, right: [], not });

export const TRIAL_TOWNS: TrialTowns[] = [
  there(noteWith("Second day in Lisbon."), "Lisbon", "?Belém"),
  comesUp(noteWith("take the job in Denver"), "Denver"),
  comesUp(noteWith("plane tickets to Portugal"), "Portugal"),
  comesUp(noteWith("in Vermont, and there is a whole page"), "Vermont"),
  comesUp(noteWith("came back from Bologna"), "Bologna"),
  comesUp(noteWith("before he moved to Seattle"), "Seattle"),
  comesUp(noteWith("in Rome, from 2014"), "Rome"),
  comesUp(noteWith("He's moving to Berlin"), "Berlin"),
  comesUp(noteWith("she's in London that week"), "London"),
  comesUp(noteWith("Mrs. Petrov"), "Tampa"),
  comesUp(noteWith("at a bus stop in Cleveland"), "Cleveland"),
  comesUp(noteWith("come to Lisbon in the spring"), "Lisbon"),
  { ...there(noteWith("two brothers from Omaha"), "Boston"), not: ["Omaha"] },
  comesUp(noteWith("Uncle Pete in from Phoenix"), "Phoenix"),
  comesUp(noteWith("when she's back from Denver"), "Denver"),
  comesUp(noteWith("supposed to be in Seattle"), "Seattle"),
  comesUp(noteWith("Flights to Tromsø"), "Tromsø"),
  there("Moved to Chicago. New apartment, no furniture.", "Chicago"),
  comesUp("Graduation dinner! Everyone came, even Uncle Rob from Denver.", "Denver"),
  comesUp("Called Eleanor, she’s planning a weekend trip to Bath.", "Bath"),
  comesUp("Poker at Theo's. Omar told the one about the train to Milwaukee again and nobody stopped him.", "Milwaukee"),
  comesUp("Booked flights to Lisbon for April, $640 each", "Lisbon"),
  comesUp("Coffee with Omar, he's thinking about moving back to Boston", "Boston"),
  comesUp("Dana is back from Denver with a cold", "Denver"),
  there("Flew to Austin with Karen for the client meeting, back tomorrow night", "Austin"),
  there("Took the train to Milwaukee with Dana for the night.", "Milwaukee"),
  comesUp("Something from Priya in the mailbox, all in capitals, with a stamp from Lisbon", "Lisbon"),
  there("Landed in Denver two hours late, and my bag is still in Phoenix", "Denver", "?Phoenix"),
  comesUp("Called the bank about the card, someone in Ohio bought $900 worth of tires with it", "Ohio"),
  comesUp("Omar and I went through the photos from Portugal tonight and picked forty for the album.", "Portugal"),
  there("Drove to Milwaukee and back, the car makes a noise like a kettle now", "Milwaukee"),
  there("flew to Denver for Nora's graduation, cap fell off in the wind.", "Denver"),
  comesUp("lunch with Ben, he's moving to Austin", "Austin"),
  comesUp("Called Priya on my lunch break, she's moving to Denver in March.", "Denver"),
  there("Drove up to Fredericksburg with Dana this morning. Peaches everywhere.", "Fredericksburg"),
  there("Drove up to Duluth with Dana after work, snow the whole way. Got in around 11.", "Duluth"),
  there("Pancakes, then the drive home. Stopped in Hinckley for caramel rolls.", "Hinckley"),
  there("Flew to Denver for the offsite. Hotel is fine, room smells like carpet.", "Denver"),
  there("Red eye home from Denver, slept maybe two hours.", "Denver"),
  there("Landed in Lisbon! Sam was waiting at the airport with a sign.", "Lisbon"),
  there("Day trip to Sintra, the palace was foggy and perfect", "Sintra"),
  there("Back in Lisbon, lazy day. Read half of my book in a park", "Lisbon"),
  there("Dinner in Chicago with Sam and Dana at that Thai place", "Chicago"),
  there("Concert in Chicago, the opener was better than the band", "Chicago"),
  comesUp("Booked flights to Tokyo for October!", "Tokyo"),
  comesUp("Dana is in Boston this week, so I have the couch to myself", "Boston"),
  comesUp("Dana called from Boston, she hates the heat", "Boston"),
  there("Road trip day one: Chicago to Madison. Cheese curds, obviously", "Chicago", "Madison"),
  there("Madison to Minneapolis, rain the whole time", "Madison", "Minneapolis"),
  there("Walked around Minneapolis all day, the sculpture garden was great", "Minneapolis"),
  there("Took the train to Cincinnati to see Theo's new place", "Cincinnati"),
  there("Theo made chili, we watched the game and walked along the river in Cincinnati", "Cincinnati"),
  there("Train back to Chicago, laundry", "Chicago"),
];

/** Kept apart until the rules were done. */
export const UNSEEN_TOWNS: TrialTowns[] = [
  there("Made it to Santa Fe just before the storm. Enchiladas, green, obviously.", "Santa Fe"),
  comesUp("Nora's flight to Phoenix got cancelled so she stayed another night", "Phoenix"),
  there("Quiet morning in Galena, then antique shops with Priya until our feet gave out", "Galena"),
  there("Watched the parade from the balcony, then the night bus to Oaxaca", "Oaxaca"),
  comesUp("Thinking about a long weekend in Montreal, maybe in May", "Montreal"),
  comesUp("Marcus sent pictures from Kyoto, the gardens look unreal", "Kyoto"),
  there("drove to madison for the farmers market, got way too much cheese", "Madison"),
  there("In Seattle for the conference. Keynote was two hours long, my feet hurt", "Seattle"),
  comesUp("Interview for the Denver job went fine, they want me to come to Denver next month", "Denver"),
  there("Left Savannah at six, home by midnight", "Savannah"),
  comesUp("Mom is still in Tucson, the house is so quiet", "Tucson"),
  there("Lunch in Evanston with Dana, then the lake", "Evanston"),
  comesUp("Grandpa told me about the winter he spent in Anchorage", "Anchorage"),
  there("Finally saw the Book of Kells. Dublin is cold and I love it", "?Dublin"),
  there("Rained all day in Portland, spent it in the bookstore", "Portland"),
  there("Flight home from Tampa delayed by four hours, ate a pretzel for dinner", "Tampa"),
  comesUp("Ordered the tile from a shop in Naples", "Naples"),
  comesUp("Eleanor flew to Oslo this morning, dropped her at the airport at five", "Oslo"),
  there("Hiked around Sedona with Theo and Omar, nobody fell off anything", "Sedona"),
  there("The wedding in Asheville! Tessa danced with everyone's grandmother", "Asheville"),
  comesUp("Sold the old bike to a guy from Naperville", "Naperville"),
  comesUp("We should go to Lisbon again", "Lisbon"),
  there("Walked through Savannah until it got dark, ghost tour after", "Savannah"),
  there("Kids' soccer tournament in Rockford, two wins, one loss, one sunburn", "Rockford"),
  comesUp("Read about the fires in Maui all evening, so sad", "Maui"),
  there("Road trip: Nashville to Memphis, barbecue in both", "Nashville", "Memphis"),
];

/** What is missing, and what only came up and was taken for a place the writer was at. */
export function wrongInTowns({ entries }: Pick<ReadNote, "entries">, { right, not }: TrialTowns): string[] {
  const got = new Set(entries.flatMap(({ links }) => links.filter(({ role }) => role === "at").map(({ name }) => name.toLowerCase())));
  return [...right.filter((name) => !name.startsWith("?") && !got.has(name.toLowerCase())).map((name) => `missing: ${name}`), ...not.filter((name) => got.has(name.toLowerCase())).map((name) => `was not in ${name}`)];
}
