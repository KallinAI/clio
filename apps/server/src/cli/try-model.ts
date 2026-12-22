import type { CheckedReply } from "@clio/schema";
import { AssistantProblem, createAssistant } from "../assist/provider.ts";
import { knownIn, readQuestion } from "../assist/question.ts";
import { TRIAL_LOG, TRIAL_QUESTIONS, TRIAL_TODAY, UNSEEN_QUESTIONS, wrongIn } from "../assist/questionTrial.ts";
import { readDay } from "../assist/read.ts";
import { TRIAL_DAYS as ALL_DAYS, type TrialDay } from "../assist/trial.ts";
import { loadModelSettings } from "../env.ts";

/**
 * Tries a model on made-up days and counts what it got right. It sends what the
 * server would send, cleans the reply up the way the server would, and reads no
 * log and no database, so it is safe to run anywhere. The model comes from the
 * settings the server reads; a setting given as NAME=value replaces that one.
 *
 *   --times 4     every day four times, because a model does not answer the same way twice
 *   --at-once 4   that many at the same time, when the service can take it
 *   --only photos the days with this in their name ("photos|calendar" for either)
 *   --show        the whole of every reply
 *   --questions   questions about the log instead of days ("--unseen" for the ones kept apart)
 */

const args = process.argv.slice(2);
const overrides: Record<string, string> = {};
const numbers = { "--times": 1, "--at-once": 1 };
let show = false;
let questions: typeof TRIAL_QUESTIONS | null = null;
let only = "";
for (let index = 0; index < args.length; index++) {
  const arg = args[index] as string;
  const setting = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(arg);
  if (setting) overrides[setting[1] as string] = setting[2] as string;
  else if (arg === "--show") show = true;
  else if (arg === "--questions") questions = TRIAL_QUESTIONS;
  else if (arg === "--unseen") questions = UNSEEN_QUESTIONS;
  else if (arg === "--only" && args[index + 1]) only = (args[++index] as string).toLowerCase();
  else if ((arg === "--times" || arg === "--at-once") && Number(args[index + 1]) >= 1) numbers[arg] = Math.floor(Number(args[++index]));
  else {
    console.error("Usage: model:try [--times N] [--at-once N] [--only TEXT] [--show] [--questions|--unseen] [MODEL_URL=... MODEL_NAME=...]");
    process.exit(2);
  }
}

const assistant = createAssistant(loadModelSettings({ ...process.env, ...overrides }));
if (!assistant) {
  console.error("No model is set up. Give ANTHROPIC_API_KEY, or MODEL_URL and MODEL_NAME.");
  process.exit(2);
}

if (questions) {
  await tryQuestions(questions);
  process.exit(0);
}

/** Asks every question as often as wanted, and says which readings would have found something else. */
async function tryQuestions(list: typeof TRIAL_QUESTIONS): Promise<void> {
  const asked = list.filter(({ question }) => only.split("|").some((part) => question.toLowerCase().includes(part)));
  const runs = numbers["--times"];
  console.log(`Trying ${assistant!.model} (${assistant!.provider}) on ${asked.length} made-up questions, ${runs === 1 ? "once" : `${runs} times`} each.\n`);
  let right = 0;
  const seconds: number[] = [];
  for (const each of asked) {
    for (let run = 0; run < runs; run++) {
      const started = Date.now();
      try {
        const reading = await readQuestion(assistant!, { question: each.question, today: TRIAL_TODAY, known: knownIn(each.question, TRIAL_LOG) });
        const wrong = wrongIn(reading, each);
        if (wrong.length === 0) right++;
        else console.log(`${each.question}\n    ${wrong.join(", ")}`);
        if (show) console.log(`${each.question}\n    ${JSON.stringify(reading)}`);
      } catch (error) {
        console.log(`${each.question}\n    no usable reply: ${error instanceof AssistantProblem ? `${error.message} (${error.detail})` : String(error)}`);
      }
      seconds.push((Date.now() - started) / 1000);
    }
  }
  seconds.sort((a, b) => a - b);
  const all = asked.length * runs;
  console.log(`\n${assistant!.model}: ${right} of ${all} read right (${Math.round((100 * right) / Math.max(all, 1))}%), usually in ${(seconds[Math.floor(seconds.length / 2)] ?? 0).toFixed(1)} s, the slowest ${(seconds.at(-1) ?? 0).toFixed(1)} s.`);
}

const TRIAL_DAYS = ALL_DAYS.filter((trial) => only.split("|").some((part) => trial.name.toLowerCase().includes(part)));
if (TRIAL_DAYS.length === 0) {
  console.error(`No made-up day has "${only}" in its name.`);
  process.exit(2);
}

interface Outcome {
  seconds: number;
  reply: CheckedReply | null;
  problem: string | null;
}

async function ask(trial: TrialDay): Promise<Outcome> {
  const started = Date.now();
  const seconds = () => (Date.now() - started) / 1000;
  try {
    const { reply } = await readDay(assistant!, trial.material);
    return { seconds: seconds(), reply, problem: null };
  } catch (error) {
    const why = error instanceof AssistantProblem ? `${error.message} (${error.detail ?? "no detail"})` : String(error);
    return { seconds: seconds(), reply: null, problem: why };
  }
}

function describe(reply: CheckedReply): string[] {
  const lines = reply.entries.flatMap((entry) => {
    const links = entry.links.map((link) => {
      const details = [link.medium, link.kind, link.workMedium, link.progress, link.reaction, link.season === null ? null : `season ${link.season}`, link.episodes ? `episodes ${link.episodes}` : null];
      const said = details.filter(Boolean).join(", ");
      return `${link.role} ${link.name}${said ? ` [${said}]` : ""}`;
    });
    const tags = entry.tags.map((tag) => ` #${tag}`).join("");
    const photos = entry.photos.length > 0 ? ` [photos ${entry.photos.join(", ")}]` : "";
    const events = entry.events?.length ? ` [event ${entry.events.join(", ")}]` : "";
    return [`- ${entry.title}${links.length > 0 ? ` (${links.join("; ")})` : ""}${tags}${photos}${events}`, ...(show && entry.body ? [`    ${entry.body.replace(/\s+/g, " ")}`] : [])];
  });
  return [...lines, ...reply.questions.map((question) => `? ${question.text}${question.choices.length > 0 ? ` (${question.choices.join(" / ")})` : ""}`)];
}

const { "--times": times, "--at-once": atOnce } = numbers;
console.log(`Trying ${assistant.model} (${assistant.provider}) on ${TRIAL_DAYS.length} made-up days, ${times === 1 ? "once" : `${times} times`} each.\n`);

const jobs = TRIAL_DAYS.flatMap((trial, day) => Array.from({ length: times }, () => ({ trial, day })));
const outcomes: Outcome[][] = TRIAL_DAYS.map(() => []);
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(atOnce, jobs.length) }, async () => {
    for (let job = jobs[next++]; job; job = jobs[next++]) outcomes[job.day]?.push(await ask(job.trial));
  }),
);

let right = 0;
let total = 0;
let unusable = 0;
TRIAL_DAYS.forEach((trial, day) => {
  const runs = outcomes[day] ?? [];
  const counts = trial.checks.map((check) => runs.filter((run) => run.reply && check.holds(run.reply)).length);
  const got = counts.reduce((sum, count) => sum + count, 0);
  right += got;
  total += trial.checks.length * runs.length;
  unusable += runs.filter((run) => !run.reply).length;
  console.log(`${trial.name}: ${got} of ${trial.checks.length * runs.length}`);
  trial.checks.forEach((check, index) => {
    if ((counts[index] ?? 0) < runs.length) console.log(`  missed${times > 1 ? ` ${runs.length - (counts[index] ?? 0)} of ${runs.length} times` : ""}: ${check.what}`);
  });
  for (const run of runs) if (run.problem) console.log(`  no usable reply after ${run.seconds.toFixed(0)} s: ${run.problem}`);
  // With several runs, one that went wrong says more than all of them.
  const telling = show ? runs : [runs.find((run) => run.reply && trial.checks.some((check) => !check.holds(run.reply as CheckedReply))) ?? runs.find((run) => run.reply)];
  for (const run of telling) if (run?.reply) for (const line of describe(run.reply)) console.log(`    ${line}`);
});

const seconds = outcomes.flat().filter((run) => run.reply).map((run) => run.seconds).sort((a, b) => a - b);
console.log(`\n${assistant.model}: ${right} of ${total} right (${Math.round((100 * right) / Math.max(total, 1))}%), ${unusable} of ${jobs.length} replies not usable.`);
if (seconds.length > 0) console.log(`A day usually took ${(seconds[Math.floor(seconds.length / 2)] ?? 0).toFixed(1)} s, the slowest ${(seconds.at(-1) ?? 0).toFixed(1)} s${atOnce > 1 ? `, with ${atOnce} at once` : ""}.`);
