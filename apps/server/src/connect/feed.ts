import { lookup } from "node:dns";
import { type IncomingMessage, request as plainRequest } from "node:http";
import { request as secureRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

/**
 * Fetches a calendar from the address someone gave. Two things are special
 * about it. The address is a secret, so it is in no error and no log line. And
 * it could be any address at all, so it is only followed out to the internet:
 * this server sits on a home network with other services on it.
 */

/** Went wrong in a way worth telling. The message is fit to show and never holds the address. */
export class FeedProblem extends Error {
  /** address: it cannot be used. gone: it leads to no calendar any more. away: worth trying again. */
  readonly reason: "address" | "gone" | "away";
  constructor(reason: FeedProblem["reason"], message: string) {
    super(message);
    this.reason = reason;
  }
}

const WITHIN_MS = 15_000;
/** Ten busy years with long descriptions come to about 8 MB. */
const MAX_BYTES = 40_000_000;
const MAX_REDIRECTS = 3;

const AWAY = "Your calendar did not answer. Try again in a moment.";
const PRIVATE = "That address leads into a private network, not to a calendar on the internet.";
const GONE = "There is no calendar at that address. It may have been replaced by a new one.";

const closed = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) closed.addSubnet(network, bits, "ipv4");
// Of the newer kind only this range is the open internet. In it, some hold an older address that could be anything.
const open6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6");
for (const [network, bits] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]] as const) closed.addSubnet(network, bits, "ipv6");

/** Whether an address is out on the internet: not this machine, not the home network, not the tailnet. */
export function isPublicAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return !closed.check(address, "ipv4");
  return kind === 6 && open6.check(address, "ipv6") && !closed.check(address, "ipv6");
}

/**
 * Looks a name up and hands on only the addresses that are out on the internet.
 * The connection is made to what comes out of here, so a name cannot answer
 * with one address while it is checked and with another when it is used.
 */
const publicOnly: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { family: options.family, hints: options.hints, all: true }, (error, found) => {
    if (error) return callback(error, "", 0);
    const usable = found.filter(({ address }) => isPublicAddress(address));
    const first = usable[0];
    if (!first) return callback(Object.assign(new Error("not a public address"), { code: "ENOTPUBLIC" }), "", 0);
    if (options.all) callback(null, usable);
    else callback(null, first.address, first.family);
  });
};

/** `local` are hosts on your own network that may be used all the same, as "host" or "host:port". */
function checked(address: string, local: ReadonlySet<string>): URL {
  let url: URL;
  try {
    // Calendar programs write webcal: for an address that is fetched like any other.
    url = new URL(address.trim().replace(/^webcals?:\/\//i, "https://"));
  } catch {
    throw new FeedProblem("address", "That is not a web address. It should start with https://");
  }
  const known = local.has(url.host.toLowerCase());
  if (url.protocol !== "https:" && !(known && url.protocol === "http:")) {
    throw new FeedProblem("address", "The address has to start with https://, so that nobody can read along.");
  }
  if (url.username || url.password) throw new FeedProblem("address", "Clio cannot use an address with a name and password in it.");
  if (!known && (isIP(url.hostname.replace(/^\[|\]$/g, "")) !== 0 || !url.hostname.includes("."))) throw new FeedProblem("address", PRIVATE);
  url.hash = "";
  return url;
}

function get(url: URL, known: boolean, signal: AbortSignal): Promise<IncomingMessage> {
  const request = url.protocol === "https:" ? secureRequest : plainRequest;
  return new Promise((resolve, reject) => {
    const headers = { accept: "text/calendar, */*;q=0.5", "accept-encoding": "gzip", "user-agent": "calendar-reader/1.0" };
    request(url, { headers, signal, agent: false, ...(known ? {} : { lookup: publicOnly }) }, resolve)
      .on("error", reject)
      .end();
  });
}

async function textOf(response: IncomingMessage, signal: AbortSignal): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  const collect = async (source: AsyncIterable<Buffer>) => {
    for await (const chunk of source) {
      size += chunk.length;
      if (size > MAX_BYTES) return;
      chunks.push(chunk);
    }
  };
  const packed = /gzip/i.test(response.headers["content-encoding"] ?? "");
  try {
    await (packed ? pipeline(response, createGunzip(), collect, { signal }) : pipeline(response, collect, { signal }));
  } catch (error) {
    // Stopping halfway is reported as an error of its own, one that does not say why.
    if (size <= MAX_BYTES) throw error;
  }
  if (size > MAX_BYTES) throw new FeedProblem("address", "That calendar is too large to read.");
  return Buffer.concat(chunks).toString("utf8");
}

export type FeedReader = (address: string) => Promise<string>;

/** `localHosts`: hosts on your own network that addresses may lead to, comma separated. For a calendar you host yourself. */
export function createFeedReader(localHosts = ""): FeedReader {
  const local = new Set(localHosts.split(",").map((host) => host.trim().toLowerCase()).filter(Boolean));

  return async (address) => {
    const signal = AbortSignal.timeout(WITHIN_MS);
    let url = checked(address, local);
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const response = await get(url, local.has(url.host.toLowerCase()), signal);
        const status = response.statusCode ?? 0;
        if (status === 200) return await textOf(response, signal);
        response.destroy();
        if (status >= 300 && status < 400 && response.headers.location) {
          url = checked(new URL(response.headers.location, url).href, local);
          continue;
        }
        throw status >= 500 || status === 429 ? new FeedProblem("away", AWAY) : new FeedProblem("gone", GONE);
      }
      throw new FeedProblem("gone", GONE);
    } catch (error) {
      if (error instanceof FeedProblem) throw error;
      const code = (error as { code?: string }).code;
      if (code === "ENOTPUBLIC") throw new FeedProblem("address", PRIVATE);
      if (code === "ENOTFOUND") throw new FeedProblem("address", "There is no website at that address. Check that you copied all of it.");
      throw new FeedProblem("away", AWAY);
    }
  };
}
