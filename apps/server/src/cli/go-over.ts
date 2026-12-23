import { lookAround } from "../assist/around.ts";
import { daysToGoOver, daysToLookAround, goOver } from "../assist/night.ts";
import { createAssistant } from "../assist/provider.ts";
import { createConnect } from "../connect/connections.ts";
import { createDb } from "../db/client.ts";
import { loadEnv } from "../env.ts";
import { findUserByEmail } from "../users.ts";

/** Goes over the days of one account that are over and changed since, right now instead of when their time comes. */
const [email] = process.argv.slice(2);
if (!email) {
  console.error("Usage: days:go-over <email>");
  process.exit(2);
}

const env = loadEnv();
const assistant = createAssistant(env);
const { db, pool } = createDb(env.DATABASE_URL);
const user = await findUserByEmail(db, email);
if (!user || !assistant) {
  console.error(user ? "No model is set up on this server." : "No such account.");
  process.exitCode = 1;
} else {
  const due = await daysToGoOver(db, { quietMs: 0, ownerId: user.id });
  for (const { ownerId, day } of due) {
    const went = await goOver(db, assistant, ownerId, day);
    console.log(`${day}: ${went === "changed" ? "changed meanwhile, left for later" : `${went.joined} put together, ${went.asked} asked about, ${went.named} names settled`}`);
  }
  if (due.length === 0) console.log("No day to go over.");
  const connect = createConnect(env);
  for (const { ownerId, day } of await daysToLookAround(db, { ownerId: user.id, evenNow: true })) {
    const { changed, asked, isAway } = await lookAround(db, connect, ownerId, day);
    console.log(`${day}, photos and calendar: ${changed} entries filled in or changed, ${asked} asked about${isAway ? ", not all of it could be read" : ""}`);
  }
}
await pool.end();
