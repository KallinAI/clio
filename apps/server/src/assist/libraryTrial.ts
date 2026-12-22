import type { NamedInLog } from "./question.ts";
import { ofLists, type TrialQuestion } from "./questionTrial.ts";
import type { KnownList } from "./wishes.ts";
import { TRIAL_LISTS } from "./wishTrial.ts";

/**
 * A log with a whole library in it, as it is after bringing one in from
 * Goodreads. Many books are called something people say every day, so a question
 * has to be read the same with them there as without.
 */

const TITLES = `
1984|11/22/63|2001: A Space Odyssey|A Brief History of Time|A Christmas Carol|A Clockwork Orange|A Farewell to Arms|A Fine Balance|A Gentleman in Moscow|A Little Life
A Long Way Gone: Memoirs of a Boy Soldier|A Man Called Ove|A Moveable Feast|A Room of One's Own|A Room with a View|A Separate Peace|A Tale of Two Cities|A Thousand Splendid Suns|A Tree Grows in Brooklyn|A Visit from the Goon Squad
A Walk in the Woods: Rediscovering America on the Appalachian Trail|A Wrinkle in Time|Alaska|All About Love: New Visions|All Fours|All Quiet on the Western Front|All the Light We Cannot See|All the Pretty Horses|American Gods|American Pastoral
Americanah|And Then There Were None|Angela's Ashes|Animal Farm|Anna Karenina|Anne of Green Gables|Anxious People|Apples Never Fall|As I Lay Dying|Atomic Habits: An Easy & Proven Way to Build Good Habits & Break Bad Ones
Atonement|Autumn|Bad Blood: Secrets and Lies in a Silicon Valley Startup|Bad Feminist|Beach Read|Beartown|Beautiful World, Where Are You|Becoming|Before the Coffee Gets Cold|Behind the Beautiful Forevers
Being Mortal: Medicine and What Matters in the End|Beloved|Between the World and Me|Big Little Lies|Bird by Bird: Some Instructions on Writing and Life|Black Swan Green|Bleak House|Blink: The Power of Thinking Without Thinking|Blood Meridian|Book Lovers
Born a Crime: Stories From a South African Childhood|Bossypants|Brave New World|Bread and Wine: A Love Letter to Life Around the Table with Recipes|Breakfast at Tiffany's|Breakfast of Champions|Brideshead Revisited|Bridge to Terabithia|Brooklyn|Butter
Carrie|Cat's Cradle|Cat's Eye|Catch-22|Charlotte's Web|Chicago|Circe|Cloud Atlas|Cloud Cuckoo Land|Cod: A Biography of the Fish that Changed the World
Come as You Are|Commonwealth|Conversations with Friends|Crazy Rich Asians|Crime and Punishment|Crossroads|Crying in H Mart|Cutting for Stone|Daisy Jones & The Six|Dark Matter
David Copperfield|Days Without End|Dead Wake: The Last Crossing of the Lusitania|Dear Life|Death on the Nile|Deep Work: Rules for Focused Success in a Distracted World|Demon Copperhead|Digital Minimalism|Dinner at the Homesick Restaurant|Do Androids Dream of Electric Sheep?
Don Quixote|Dracula|Dream Count|Drive: The Surprising Truth About What Motivates Us|East of Eden|Eat a Peach|Eat, Pray, Love|Educated|Eleanor & Park|Eleanor Oliphant Is Completely Fine
Emma|Empire of Pain|Ender's Game|Essentialism: The Disciplined Pursuit of Less|Everyone in My Family Has Killed Someone|Everything I Know About Love|Everything I Never Told You|Everything Is Illuminated|Exit West|Extremely Loud & Incredibly Close
Fahrenheit 451|Fates and Furies|Fear and Loathing in Las Vegas|First Love|Flow: The Psychology of Optimal Experience|Flowers for Algernon|Foundation|Four Thousand Weeks: Time Management for Mortals|Frankenstein|Freakonomics
Freedom|Friday Black|Friends, Lovers, and the Big Terrible Thing|Funny Story|Get a Life, Chloe Brown|Getting Things Done: The Art of Stress-Free Productivity|Gilead|Girl, Woman, Other|Go Set a Watchman|Go Tell It on the Mountain
Gone Girl|Gone with the Wind|Good Inside|Good Morning, Midnight|Good Omens|Good to Great|Great Expectations|Greenlights|Grit: The Power of Passion and Perseverance|Guns, Germs, and Steel
H is for Hawk|Half of a Yellow Sun|Ham on Rye|Hamlet|Happy Place|Hawaii|Heart of Darkness|Heat|Heartburn|Heaven
High Fidelity|Holes|Home|Home Cooking: A Writer in the Kitchen|Homegoing|Homo Deus|House of Leaves|How to Be Both|How to Cook a Wolf|How to Do Nothing: Resisting the Attention Economy
How to Win Friends & Influence People|Howards End|I Am a Cat|I Capture the Castle|I Know Why the Caged Bird Sings|If Beale Street Could Talk|If on a Winter's Night a Traveler|In Cold Blood|In the Time of the Butterflies|Infinite Jest
Interpreter of Maladies|Into the Wild|Into Thin Air|Intermezzo|Invisible Cities|Invisible Man|It|It Ends with Us|Jane Eyre|Jazz
Jurassic Park|Just Kids|Kafka on the Shore|Killers of the Flower Moon|Kindred|Kitchen|Kitchen Confidential: Adventures in the Culinary Underbelly|Klara and the Sun|Know My Name|Last Night at the Lobster
Le Petit Prince|Lean In|Leaving Time|Lessons in Chemistry|Less|Life After Life|Life of Pi|Lincoln in the Bardo|Little Fires Everywhere|Little Women
Lolita|London|Lonely Planet Mexico|Long Walk to Freedom|Looking for Alaska|Lord of the Flies|Love|Love in the Time of Cholera|Lunch at the Picasso|Man's Search for Meaning
Mansfield Park|Matilda|Maybe in Another Life|Maybe You Should Talk to Someone|Me Before You|Me Talk Pretty One Day|Meditations|Memoirs of a Geisha|Mexican Gothic|Middlemarch
Middlesex|Midnight in the Garden of Good and Evil|Midnight's Children|Milk and Honey|Misery|Moby-Dick or, the Whale|Moneyball|Mrs. Dalloway|My Brilliant Friend|My Family and Other Animals
My Friends|My Sister, the Serial Killer|My Year of Rest and Relaxation|Naked Lunch|Never Let Me Go|New York|Night|Nine Perfect Strangers|No Country for Old Men|Normal People
Norwegian Wood|Nothing to Envy: Ordinary Lives in North Korea|Nudge|Of Mice and Men|Olive Kitteridge|On Beauty|On Earth We're Briefly Gorgeous|On the Beach|On the Road|On Writing: A Memoir of the Craft
One Day|One Hundred Years of Solitude|One Last Stop|Open|Orbital|Orlando|Our Souls at Night|Out|Outline|Outliers: The Story of Success
Pachinko|Parable of the Sower|Paris|People We Meet on Vacation|Persepolis|Persuasion|Pride and Prejudice|Project Hail Mary|Purity|Quiet: The Power of Introverts in a World That Can't Stop Talking
Range: Why Generalists Triumph in a Specialized World|Ready Player One|Real Life|Rebecca|Remarkably Bright Creatures|Room|Salt: A World History|Salt, Fat, Acid, Heat|Sapiens: A Brief History of Humankind|Saturday
Say Nothing|Sea of Tranquility|Sharp Objects|Shoe Dog|Shuggie Bain|Siddhartha|Sister|Slaughterhouse-Five|Small Great Things|Small Things Like These
Snow|Snow Crash|Solar|Something Wicked This Way Comes|Spare|Speak|Station Eleven|Stay|Stoner|Such a Fun Age
Summer|Summer Sisters|Sweetbitter|Swimming Lessons|Swing Time|Talking to Strangers|Taste: My Life Through Food|Tender Is the Night|The Alchemist|The Bean Trees
The Beach|The Bell Jar|The Best We Could Do|The Book of Tea|The Book Thief|The Boys in the Boat|The Call of the Wild|The Castle|The Catcher in the Rye|The Circle
The City We Became|The Client|The Color Purple|The Corrections|The Course of Love|The Couple Next Door|The Da Vinci Code|The Devil in the White City|The Dinner|The Dinner List
The Dispossessed|The Dutch House|The Fall|The Family|The Farm|The Fault in Our Stars|The Firm|The First Bad Man|The Friend|The Gift
The Girl on the Train|The Girls|The Giver|The Glass Castle|The God of Small Things|The Goldfinch|The Good Earth|The Grapes of Wrath|The Great Gatsby|The Great Believers
The Guest|The Guest List|The Handmaid's Tale|The Help|The Hobbit|The Hours|The House in the Cerulean Sea|The House of the Spirits|The Husband's Secret|The Idiot
The Immortal Life of Henrietta Lacks|The Interestings|The Joy Luck Club|The Kite Runner|The Lake|The Last Thing He Told Me|The Last Time I Lied|The Left Hand of Darkness|The Lion, the Witch and the Wardrobe|The Lost City of Z
The Love Songs of W.E.B. Du Bois|The Lovely Bones|The Making of a Chef|The Martian|The Measure|The Midnight Library|The Most Fun We Ever Had|The Namesake|The Nest|The Nightingale
The Night Circus|The Ocean at the End of the Lane|The Office|The Old Man and the Sea|The Omnivore's Dilemma|The Other Black Girl|The Paper Palace|The Paris Apartment|The Party|The Perks of Being a Wallflower
The Picture of Dorian Gray|The Plague|The Power of Habit|The Power of Now|The Remains of the Day|The Restaurant at the End of the Universe|The Right Stuff|The Road|The Secret History|The Seven Husbands of Evelyn Hugo
The Shadow of the Wind|The Shining|The Song of Achilles|The Stand|The Story of a New Name|The Stranger|The Subtle Art of Not Giving a F*ck|The Sun Also Rises|The Sympathizer|The Things They Carried
The Three-Body Problem|The Time Traveler's Wife|The Topeka School|The Trial|The Turn of the Screw|The Two Towers|The Unbearable Lightness of Being|The Underground Railroad|The Vacationers|The Vanishing Half
The View from the Cheap Seats|The Wedding|The Wedding Date|The Wind-Up Bird Chronicle|The Woman in the Window|The Year of Magical Thinking|Their Eyes Were Watching God|There There|These Precious Days|Things Fall Apart
Thinking, Fast and Slow|This Is How It Always Is|This Is How You Lose Her|This Is Your Brain on Food|This Time Tomorrow|Tiny Beautiful Things|To Kill a Mockingbird|To the Lighthouse|Today Will Be Different|Tomorrow, and Tomorrow, and Tomorrow
Tom Lake|Travels with Charley: In Search of America|Trust|Tuesdays with Morrie|Ulysses|Unbroken|Under the Tuscan Sun|Untamed|Water for Elephants|Watership Down
We Were Liars|What Alice Forgot|What I Talk About When I Talk About Running|What We Talk About When We Talk About Love|When Breath Becomes Air|When Things Fall Apart|Where the Crawdads Sing|Where the Wild Things Are|Where'd You Go, Bernadette|White Noise
White Teeth|Who Moved My Cheese?|Wild: From Lost to Found on the Pacific Crest Trail|Winter|Wolf Hall|Wonder|Working|Wuthering Heights|Yellowface|Your House Will Pay
`;

/** Who wrote some of them, for the questions that ask for a writer. */
const WRITERS: Record<string, string[]> = {
  "Marilynne Robinson": ["Gilead", "Home"],
  "Sally Rooney": ["Beautiful World, Where Are You", "Conversations with Friends", "Intermezzo", "Normal People"],
  "Toni Morrison": ["Beloved", "Jazz", "Love"],
  "Ursula K. Le Guin": ["The Dispossessed", "The Left Hand of Darkness"],
  "Zadie Smith": ["On Beauty", "Swing Time", "White Teeth"],
};
const by = (title: string) => Object.entries(WRITERS).flatMap(([writer, titles]) => (titles.includes(title) ? [writer] : []));

/** The short title is a name of its own, the way the importer has it. */
const work = (title: string): NamedInLog => ({ kind: "work", medium: "book", name: title, aliases: title.includes(": ") ? [title.slice(0, title.indexOf(": "))] : [], by: by(title) });

export const TRIAL_LIBRARY: NamedInLog[] = [
  { kind: "person", name: "Emma Clarke", aliases: [] },
  { kind: "place", name: "Home", aliases: [] },
  { kind: "dish", name: "Ham sandwich", aliases: [] },
  ...TITLES.trim().split(/[|\n]/).map(work),
];

/** The lists that come with it, next to the ones there were, in the order the server has them. */
export const LIBRARY_LISTS: KnownList[] = [
  ...TRIAL_LISTS,
  ...[{ name: "Reading now", ticksOff: true }, { name: "Read, date unknown" }, { name: "Did not finish" }, { name: "Favorite books", ranked: true }].map((list) => ({ ticksOff: false, ranked: false, suggests: { kind: "work", medium: "book" } as const, ...list })),
].sort((a, b) => a.name.localeCompare(b.name));

type Its = Omit<TrialQuestion, "question">;
const about = (title: string, more: Partial<Its> = {}): Its => ({ want: ["last"], show: ["entries", "works"], did: ["read", "anything"], names: [`work:${title}`], ...more, any: ["workMedium", ...(more.any ?? [])] });
const last = (did: Its["did"], more: Partial<Its> = {}): Its => ({ want: ["last"], show: ["entries"], did, ...more });

/** Written before the rules were tried on a log like this. The first half is about something else, the second about the books. */
export const LIBRARY_QUESTIONS: TrialQuestion[] = [
  { question: "What did I have for dinner with Priya?", want: ["list", "last"], show: ["dishes"], did: ["had"], names: ["person:Priya"], any: ["words"] },
  { question: "When did I last go home?", ...last(["went"], { names: ["place:Home"] }) },
  { question: "When did I last call Emma?", ...last(["called"], { names: ["person:Emma"] }) },
  { question: "when did i last see emma", ...last(["saw"], { names: ["person:Emma"] }) },
  { question: "When did I last go to the beach?", ...last(["went"], { words: ["beach"] }) },
  { question: "When did I last go to New York?", ...last(["went"], { words: ["new", "york"] }) },
  { question: "who did i meet in paris last summer", want: ["list"], show: ["people"], did: ["saw"], words: ["paris"], span: ["2026-06-01", "2026-08-31"] },
  { question: "What did we do for the wedding?", want: ["list"], show: ["entries"], did: ["anything"], words: ["wedding"] },
  { question: "When did I last talk to my sister?", ...last(["talked"], { words: ["sister"] }) },
  { question: "How many books did I read in one day?", want: ["count"], show: ["works"], did: ["read"], workMedium: "book", any: ["words"] },
  { question: "Who came to the party in October?", want: ["list"], show: ["people"], did: ["saw", "anything"], words: ["party"], span: ["2026-10-01", "2026-10-31"] },
  { question: "What did I drink at the lake last weekend?", want: ["list"], show: ["dishes"], did: ["drank"], words: ["lake"], span: ["2026-12-19", "2026-12-20"] },
  { question: "When was the last time I had a ham sandwich at Joe's?", ...last(["had"], { names: ["dish:ham sandwich", "place:Joe's"] }) },
  { question: "What did I cook at home last week?", want: ["list"], show: ["dishes"], did: ["ate", "had", "anything"], names: ["place:Home"], span: ["2026-12-14", "2026-12-20"], any: ["words"] },
  { question: "Where did we go for the family dinner?", want: ["list", "last"], show: ["places"], did: ["went"], any: ["words"] },
  { question: "When did I last go swimming?", ...last(["went", "anything"], { words: ["swimming"] }) },
  { question: "What did I do on my last night in Chicago?", want: ["list", "last"], show: ["entries"], did: ["anything"], any: ["words"] },
  { question: "When did Sam and I see snow?", ...last(["saw", "anything", "went"], { names: ["person:Sam"], words: ["snow"] }) },
  { question: "Which coffee shop did I go to with Dana?", want: ["list", "last"], show: ["places"], did: ["went"], names: ["person:Dana"], words: ["coffee"] },
  { question: "When did I read Normal People?", ...about("Normal People") },
  { question: "did i finish the road", ...about("Road", { progress: "finished" }) },
  { question: "How did I like The Dinner?", ...about("Dinner") },
  { question: "have i read emma", ...about("Emma") },
  { question: "When did I start Middlemarch?", ...about("Middlemarch", { want: ["last", "first"], progress: "started" }) },
  { question: "Did I like Kitchen Confidential?", ...about("Kitchen Confidential") },
  { question: "When did I finish Sapiens?", ...about("Sapiens", { progress: "finished" }) },
  { question: "when did i read gatsby", ...about("gatsby") },
  { question: "Did I ever read The Beach?", ...about("Beach") },
  { question: "How did I like Home?", ...about("Home") },
  { question: "How many times have I read Persuasion?", want: ["count"], show: ["entries"], did: ["read"], names: ["work:Persuasion"] },
  { question: "What did I think of A Little Life?", ...about("A Little Life", { want: ["last", "list"] }) },
  { question: "Which books by Ursula Le Guin have I read?", want: ["list"], show: ["works"], did: ["read"], workMedium: "book", words: ["ursula", "le", "guin"] },
  { question: "What have I read by Toni Morrison?", want: ["list"], show: ["works"], did: ["read"], words: ["toni", "morrison"], any: ["workMedium"] },
  { question: "when did i last read something by zadie smith", ...last(["read"], { words: ["zadie", "smith"], any: ["workMedium"] }) },
  { question: "How many Sally Rooney books have I read?", want: ["count"], show: ["works"], did: ["read"], workMedium: "book", words: ["sally", "rooney"] },
  { question: "which books did i love in 2019", want: ["list"], show: ["works"], did: ["read"], workMedium: "book", reaction: "loved", span: ["2019-01-01", "2019-12-31"] },
  { question: "What was the first book I read this year?", want: ["first"], show: ["works"], did: ["read"], workMedium: "book", span: ["2026-01-01", null] },
  ofLists("What's on my reading list?", { on: ["To read"] }),
  ofLists("What should I read next?", { on: ["To read"] }),
  ofLists("What am I reading right now?", { on: ["Reading now"] }),
  ofLists("what's on my currently reading list", { on: ["Reading now"] }),
  ofLists("What are my favorite books?", { on: ["Favorite books"] }),
  ofLists("What's my favorite book?", { on: ["Favorite books"], top: 1 }),
  ofLists("Which books do I still want to read?", { on: ["To read"] }),
  ofLists("Is The Road on my reading list?", { on: ["To read"] }, { names: ["work:Road"] }),
  ofLists("What's on my did not finish list?", { on: ["Did not finish"] }),
];

/** Written at the same time and kept apart. */
export const UNSEEN_WITH_LIBRARY: TrialQuestion[] = [
  { question: "When did I last take a day off to go to the lake with Dana?", ...last(["went"], { names: ["person:Dana"], any: ["words"] }) },
  { question: "how long since i last talked to emma", ...last(["talked"], { names: ["person:Emma"] }) },
  { question: "Who did I spend the night with in London?", want: ["list", "last"], show: ["people"], did: ["saw", "anything", "went"], any: ["words"] },
  { question: "What did I eat at the office on Friday?", want: ["list", "last"], show: ["dishes"], did: ["ate"], words: ["office"], span: ["2026-12-18", "2026-12-18"] },
  { question: "When was the last time it rained in Brooklyn?", ...last(["anything", "went"], { any: ["words"] }) },
  { question: "Did I stay home on Sunday?", want: ["last", "list"], show: ["entries"], did: ["went", "anything"], names: ["place:Home"], span: ["2026-12-20", "2026-12-20"], any: ["words"] },
  { question: "What did we give Priya as a gift last year?", want: ["list"], show: ["entries"], did: ["anything"], names: ["person:Priya"], span: ["2025-01-01", "2025-12-31"], any: ["words"] },
  { question: "where did sam and i go on vacation", want: ["list", "last"], show: ["places"], did: ["went"], names: ["person:Sam"], words: ["vacation"] },
  { question: "What did I listen to on the road in August?", want: ["list"], show: ["works"], did: ["listened"], span: ["2026-08-01", "2026-08-31"], any: ["words"] },
  { question: "When did I last work with Dana?", ...last(["saw", "anything"], { names: ["person:Dana"], any: ["words"] }) },
  { question: "What's the best coffee I had this month?", want: ["list", "last"], show: ["dishes"], did: ["had"], words: ["coffee"], span: ["2026-12-01", null], any: ["reaction"] },
  { question: "When did I last read Beloved?", ...last(["read"], { names: ["work:Beloved"] }) },
  { question: "did i ever finish infinite jest", ...about("infinite jest", { progress: "finished" }) },
  { question: "how was circe", ...about("circe") },
  { question: "When did I start reading Pachinko?", want: ["first", "last"], show: ["entries"], did: ["read"], names: ["work:Pachinko"], progress: "started", any: ["workMedium"] },
  { question: "Did I like The Party?", ...about("Party") },
  { question: "When did I read the Hobbit?", ...about("Hobbit") },
  { question: "how many books did i give up on last year", want: ["count"], show: ["works"], did: ["read"], workMedium: "book", progress: "abandoned", span: ["2025-01-01", "2025-12-31"] },
  { question: "Have I read anything in January?", want: ["last", "list"], show: ["entries", "works"], did: ["read"], span: ["2026-01-01", "2026-01-31"], any: ["workMedium"] },
  ofLists("what's left on my reading list", { on: ["To read"] }),
  ofLists("Which books am I currently reading?", { on: ["Reading now"] }),
  ofLists("what book am i in the middle of", { on: ["Reading now"] }),
  ofLists("What are my top three books?", { on: ["Favorite books"], top: 3 }),
  ofLists("Any book I should read?", { on: ["To read"] }),
  ofLists("Did I put Middlemarch on my to read list?", { on: ["To read"] }, { names: ["work:Middlemarch"] }),
  ofLists("what have i still got to read", { on: ["To read"] }),
  { question: "What did I read after Wolf Hall?", want: ["list", "last", "first"], show: ["works"], did: ["read"], names: ["work:Wolf Hall"], any: ["workMedium", "words"] },
];
