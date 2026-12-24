import type { ReadLink } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { everybodyOn, mentionParts } from "../src/assist/mentioned.ts";
import { TRIAL_NAMED, wrongInNamed } from "../src/assist/namedTrial.ts";
import type { Assistant, AssistantRequest } from "../src/assist/provider.ts";
import { barely, relationSaid, whoSaid, withoutRelation } from "../src/assist/relations.ts";

const person = (name: string, ...aliases: string[]) => ({ name, aliases });

describe("the names on a list of everybody in a note", () => {
  const all = (text: string, listed: string[], people = [person("Dana Whitfield")]) => everybodyOn(listed, text, people);

  it("leaves out what only says who somebody is", () => {
    expect(all("My cousin Thaddeus called, and our director, Benedikt.", ["my cousin Thaddeus", "our director Benedikt"])).toEqual(["Thaddeus", "Benedikt"]);
    expect(all("Went to see my aunt Noreen and Coach Bill.", ["my aunt Noreen", "Coach Bill"])).toEqual(["Aunt Noreen", "Coach Bill"]);
    expect(all("told mags to call my sister lena", ["mags", "my sister lena"])).toEqual(["Mags", "Lena"]);
  });

  it("takes a name out of what belongs to somebody", () => {
    expect(all("Hugo's mom texted.", ["Hugo's mom"])).toEqual(["Hugo"]);
    expect(all("hugos mom texted", ["hugo's mom"])).toEqual(["Hugo"]);
    expect(all("Dana's boyfriend Rob is nice.", ["Dana's boyfriend Rob"])).toEqual(["Dana", "Rob"]);
    expect(all("Found Grandma Inez's rolling pin and Tobias' skates.", ["Grandma Inez's", "Tobias'"])).toEqual(["Grandma Inez", "Tobias"]);
  });

  it("knows whose something is in a note that leaves out every apostrophe", () => {
    expect(all("went to tamikas recital, she was so good", ["tamikas"])).toEqual(["Tamika"]);
    expect(all("watched the game at tundes, he made suya", ["tundes"])).toEqual(["Tunde"]);
    expect(all("ploys new place is huge. same couch as ploy", ["ploys"])).toEqual(["Ploy"]);
    expect(all("dont forget the thing danas doing", ["danas"], [person("Dana")])).toEqual(["Dana"]);
    // An s of their own stays, and so does one that may be.
    expect(all("chris birthday was at james place", ["chris", "james"])).toEqual(["Chris", "James"]);
    expect(all("texted mags and brooks", ["mags", "brooks"])).toEqual(["Mags", "Brooks"]);
    expect(all("Lunch at Hopkins, by Dana's office.", ["Hopkins"])).toEqual(["Hopkins"]);
  });

  it("has nobody without a name, but family", () => {
    expect(all("My brother and the kids came, Mom too. Santa is next.", ["my brother", "the kids", "Mom", "Santa"])).toEqual(["Mom"]);
    expect(all("She told me that everyone left, and then n came", ["She", "me", "everyone", "n"])).toEqual([]);
    expect(all("mom called", ["mom"])).toEqual(["Mom"]);
    expect(all("Played cards with two brothers from Omaha, a couple of their cousins and 3 students.", ["two brothers", "a couple of their cousins", "3 students"])).toEqual([]);
  });

  it("has everybody once, by the longest name", () => {
    expect(all("Lunch with Sam Okafor. Sam was late.", ["Sam Okafor", "Sam"])).toEqual(["Sam Okafor"]);
    expect(all("Sam Okafor and Sam Rivera both came. Sam paid.", ["Sam Okafor", "Sam Rivera", "Sam"])).toEqual(["Sam Okafor", "Sam Rivera", "Sam"]);
    expect(all("Sam and Dana came.", ["Sam and Dana", "Dana"])).toEqual(["Sam", "Dana"]);
  });

  it("keeps to what stands in the note", () => {
    expect(all("Reading Octavia again.", ["Octavia Butler", "Toni Morrison"])).toEqual(["Octavia"]);
    expect(all("Pastor Jim read it out.", ["Jim"])).toEqual(["Pastor Jim"]);
    expect(all("Walked Pepper round the pond, and then Miso the cat sat on me.", ["Pepper", "Miso"])).toEqual([]);
  });
});

describe("who somebody is to you", () => {
  it.each([
    ["Thaddeus", "My cousin Thaddeus would laugh.", "cousin"],
    ["Magda", "Called my sister Magda and she was at the pool.", "sister"],
    ["Benedikt", "Our director, Benedikt, keeps quoting plays.", "director"],
    ["Lena", "Met my best friend Lena at the pier.", "best friend"],
    ["Gareth", "We complained about Gareth, who is our boss.", "boss"],
    ["Imani", "Imani (my neighbor) had the key.", "neighbor"],
    ["Omar", "omar, my old roommate, was there", "old roommate"],
    ["Ines", "Ines is my mother-in-law now!", "mother-in-law"],
    ["Dana", "Dana, my brother and I went.", null],
    ["Adaeze", "Her sister Adaeze is getting married.", null],
    ["Sam", "Sam and my cousin came.", null],
    ["Sam", "My cousin and Sam came.", null],
  ])("%s in: %s", (name, text, right) => {
    expect(relationSaid(name, text)).toBe(right);
  });

  it("takes what is not part of a name off it", () => {
    expect(withoutRelation("my cousin Thaddeus")).toBe("Thaddeus");
    expect(withoutRelation("Uncle Ben")).toBe("Uncle Ben");
    expect(withoutRelation("a guy named Walt")).toBe("Walt");
    expect(withoutRelation("my brother")).toBe("");
    expect(withoutRelation("dad")).toBe("dad");
    expect(withoutRelation("Dr. Amara Osei")).toBe("Dr. Amara Osei");
  });

  it.each([
    ["Mirela Sands", "Mirela Sands", null],
    ["mirela sands", "mirela sands", null],
    ["my roommate", null, "roommate"],
    ["coworker", null, "coworker"],
    ["a friend from college", null, "friend from college"],
    ["Omar Haddad, my old roommate", "Omar Haddad", "old roommate"],
    ["That's Omar Haddad.", "Omar Haddad", null],
    ["my friend Omar Haddad", "Omar Haddad", "friend"],
    ["Omar from work", "Omar", "from work"],
    ["Omar Haddad (Dana's brother)", "Omar Haddad", "Dana's brother"],
    ["he's my dentist", null, "dentist"],
    // The way a phone writes it, with a capital in front.
    ["Coworker", null, "coworker"],
    ["Friend from college", null, "friend from college"],
    ["Someone from work", null, "from work"],
    ["somebody I know from the gym", null, "from the gym"],
    ["work", null, "from work"],
    ["Church", null, "from church"],
    ["next door", null, "next door"],
    ["The guy from the gym", null, "guy from the gym"],
    ["Met them at a wedding", null, "met them at a wedding"],
    ["we used to live together", null, "we used to live together"],
    ["omar from work", "omar", "from work"],
    ["my cousin theo", "theo", "cousin"],
    ["Theo who lives next door", "Theo", "who lives next door"],
    ["An Nguyen", "An Nguyen", null],
    ["Will Moss", "Will Moss", null],
    ["Dr. Osei", "Dr. Osei", null],
    ["Mary Anne O'Dell", "Mary Anne O'Dell", null],
    // What comes before a name and is none.
    ["Maybe Dana", "Dana", null],
    ["I think it's Dana Whitfield", "Dana Whitfield", null],
    ["Dana?", "Dana", null],
    ["not sure, maybe Dana from work", "Dana", "from work"],
    ["dunno, the guy from the gym", null, "guy from the gym"],
    ["Yes, my neighbor", null, "neighbor"],
    // In a whole sentence.
    ["Kit is Katharina Moll, our landlady", "Katharina Moll", "landlady"],
    ["Kit's a friend from choir", "Kit", "friend from choir"],
    ["Kit is short for Katharina Moll", "Katharina Moll", null],
    ["Katharina Moll is our landlady.", "Katharina Moll", "landlady"],
    ["Kit is a potter in that documentary.", "Kit", "potter in that documentary"],
    ["Katharina Moll, our landlady, a potter and a very good cook", "Katharina Moll", "landlady, a potter and a very good cook"],
    ["Mirela, Mirela Sands", "Mirela Sands", null],
    ["J. Moll", "J. Moll", null],
  ])("reads the answer %s", (answer, name, relationship) => {
    expect(whoSaid(answer)).toEqual({ name, relationship, also: [], more: null });
    expect(barely(answer)).toBe(null);
  });

  it.each<[string, Partial<ReturnType<typeof whoSaid>>]>([
    ["Katharina Moll, our landlady. Whenever I write Kit I mean her.", { name: "Katharina Moll", relationship: "landlady" }],
    ["Katharina Moll. Everybody calls her Kit or Kitty.", { name: "Katharina Moll", also: ["Kit", "Kitty"] }],
    ["Katharina Moll aka Kit", { name: "Katharina Moll", also: ["Kit"] }],
    ['She goes by "kit", but her name is Katharina Moll', { name: "Katharina Moll", also: ["kit"] }],
    ["My landlady. Her name is Katharina Moll.", { name: "Katharina Moll", relationship: "landlady" }],
    ["Katharina Moll. She is our landlady. She has two parrots, and Dr. Osei is her brother.", { name: "Katharina Moll", relationship: "landlady", more: "She has two parrots, and Dr. Osei is her brother." }],
  ])("reads all of %s", (answer, says) => {
    expect(whoSaid(answer)).toEqual({ name: null, relationship: null, also: [], more: null, ...says });
  });

  it.each(["no idea", "No idea!", "idk", "IDK who that is", "dunno", "not sure", "Not sure who that was", "I don't know", "i dont remember", "can’t remember", "no clue, sorry", "I forgot", "who knows", "??", "...", "never mind"])("knows that %s is no answer", (answer) => {
    expect(barely(answer)).toBe("unknown");
  });

  it.each(["yes", "Yep", "no", "nope", "her", "Him.", "them", "someone", "Somebody I know", "that one", "someone else", "a person"])("does not take %s for somebody", (answer) => {
    expect(barely(answer)).toBe("nothing");
  });

  it.each(["me", "That's me", "nobody", "No one"])("knows that %s is nobody to keep", (answer) => {
    expect(barely(answer)).toBe("nobody");
  });
});

/** A model that does as it is told: it finds everybody a trial note has written beside it, and what else it was told to say. */
const perfect = (right: Record<string, "famous" | "someone they know" | "a character" | "an animal" | "no person">): Assistant & { asked: AssistantRequest[] } => {
  const asked: AssistantRequest[] = [];
  return {
    provider: "test",
    model: "test",
    asked,
    async extract(request) {
      asked.push(request);
      if (request.shape === "names") return { value: { names: Object.keys(right) }, model: null, usage: null };
      const names = [...request.text.matchAll(/^(\d+)\. (.+)$/gm)];
      return { value: { people: names.map(([, number, name = ""]) => ({ number: Number(number), words: name, is: Object.entries(right).find(([one]) => one.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(one.toLowerCase()))?.[1] ?? "no person" })) }, model: null, usage: null };
    },
  };
};
const link = (role: ReadLink["role"], name: string): ReadLink => ({ role, kind: "person", name, medium: null, detail: {} });

describe("everybody a note names", () => {
  it.each(TRIAL_NAMED.map((trial) => [trial.text, trial] as const))("%s", async (text, trial) => {
    const names = trial.right.filter((line) => !line.startsWith("?")).map((line) => ({ name: line.replace(/^with /, "").replace(/\s*\*$/, ""), isPublic: line.endsWith("*"), there: line.startsWith("with ") }));
    const part = { words: text, links: names.filter(({ there }) => there).map(({ name }) => link("with", name)) };
    await mentionParts(perfect(Object.fromEntries(names.map(({ name, isPublic }) => [name, isPublic ? "famous" : "someone they know"]))), text, [part], []);
    expect(wrongInNamed(part.links, trial).wrong).toEqual([]);
  });

  it("puts nobody made up, no dog and no shop on an entry", async () => {
    const text = "Watched Fleabag with Pepper asleep on me. Claire is the best one. Then a slice at Sal's.";
    const part = { words: text, links: [] as ReadLink[] };
    await mentionParts(perfect({ Claire: "a character", Pepper: "an animal", "Sal's": "no person" }), text, [part], []);
    expect(part.links).toEqual([]);
  });

  it("does not take a town you were in for somebody", async () => {
    const all = async (text: string, ...towns: string[]) => {
      const part = { words: text, links: towns.map((name): ReadLink => ({ role: "at", kind: "place", name, medium: null, detail: {}, isTown: true })) };
      await mentionParts(perfect({ Madison: "someone they know" }), text, [part], []);
      return part.links.flatMap(({ role, name }) => (role === "mentioned" ? [name] : []));
    };
    expect(await all("Madison to Minneapolis, rain the whole time", "Madison", "Minneapolis")).toEqual([]);
    expect(await all("Madison drove me all the way to Madison", "Madison")).toEqual(["Madison"]);
    expect(await all("Told Madison about Minneapolis", "Minneapolis")).toEqual(["Madison"]);
  });

  it("puts each on the entry whose words name them, and nobody twice", async () => {
    const parts = [
      { words: "Lunch with Farid.", links: [link("with", "Farid Mansour")] },
      { words: "Then I wrote to Yusuf about Farid's idea.", links: [] as ReadLink[] },
    ];
    await mentionParts(perfect({ Farid: "someone they know", Yusuf: "someone they know" }), parts.map(({ words }) => words).join(" "), parts, []);
    expect(parts.map(({ links }) => links.map(({ role, name }) => `${role} ${name}`))).toEqual([["with Farid Mansour"], ["mentioned Farid", "mentioned Yusuf"]]);
  });

  it("takes a name as the note has it where the first reading cut an s off", async () => {
    const all = async (text: string, there: string, ...named: string[]) => {
      const part = { words: text, links: [link("with", there)] };
      await mentionParts(perfect(Object.fromEntries(named.map((name) => [name, "someone they know"]))), text, [part], []);
      return part.links.map(({ role, name }) => `${role} ${name}`);
    };
    expect(await all("told mags about the leak", "Mag", "Mags")).toEqual(["with Mags"]);
    expect(await all("carlo and carlos came", "Carlo", "Carlo", "Carlos")).toEqual(["with Carlo", "mentioned Carlos"]);
    expect(await all("hugos mom came by", "Hugo", "Hugo")).toEqual(["with Hugo"]);
    expect(await all("Coffee with Dana", "Dana Whitfield", "Dana")).toEqual(["with Dana Whitfield"]);
  });

  it("does not say who a shared sentence is about", async () => {
    const parts = [
      { words: "Lunch with Dana, then a film with Omar, and Priya was sick.", links: [link("with", "Dana")] },
      { words: "", links: [link("with", "Omar")] },
    ];
    await mentionParts(perfect({ Dana: "someone they know", Omar: "someone they know", Priya: "someone they know" }), parts[0]!.words, parts, []);
    expect(parts.map(({ links }) => links.map(({ role, name }) => `${role} ${name}`))).toEqual([["with Dana", "mentioned Priya"], ["with Omar"]]);
  });

  it("asks nothing about whom the log knows by their whole name", async () => {
    const text = "Thought of Dana Whitfield and Mom.";
    const part = { words: text, links: [] as ReadLink[] };
    const model = perfect({ "Dana Whitfield": "a character", Mom: "a character" });
    await mentionParts(model, text, [part], [person("Dana Whitfield")]);
    expect(part.links.map(({ name }) => name)).toEqual(["Dana Whitfield", "Mom"]);
    expect(model.asked.map(({ shape }) => shape)).toEqual(["names"]);
  });

  it("knows who is who to you, also of whoever was there", async () => {
    const text = "Called my sister Magda. My cousin Thaddeus was sick.";
    const part = { words: text, links: [link("with", "Magda")] };
    await mentionParts(perfect({ Magda: "someone they know", Thaddeus: "famous" }), text, [part], []);
    expect(part.links).toEqual([{ ...link("with", "Magda"), relationship: "sister" }, { ...link("mentioned", "Thaddeus"), relationship: "cousin" }]);
  });

  it("goes on without them when nothing can be made of the answer", async () => {
    const part = { words: "Lunch with Farid.", links: [] as ReadLink[] };
    await mentionParts({ provider: "test", model: "test", extract: async () => ({ value: { nonsense: true }, model: null, usage: null }) }, "Lunch with Farid.", [part], []);
    expect(part.links).toEqual([]);
  });
});
