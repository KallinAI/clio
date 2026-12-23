/**
 * Reads one file out of a zip file as text, and only the parts it needs for
 * that: an export can hold years of photos. Null when it is no zip file, or
 * when there is no file of that name in it. A folder around it does not matter,
 * since that is what packing it again by hand adds.
 */
export async function textInZip(zip: Blob, name: string): Promise<string | null> {
  const file = (await filesIn(zip)).find(({ path }) => path === name || path.endsWith(`/${name}`));
  return file ? textOf(zip, file) : null;
}

/** Every file in it that is wanted by its path, as text. None when it is no zip file. */
export async function textsInZip(zip: Blob, isWanted: (path: string) => boolean): Promise<string[]> {
  const texts: string[] = [];
  for (const file of await filesIn(zip)) {
    const text = isWanted(file.path) ? await textOf(zip, file) : null;
    if (text !== null) texts.push(text);
  }
  return texts;
}

interface InZip {
  path: string;
  at: number;
  size: number;
  method: number;
}

async function textOf(zip: Blob, file: InZip): Promise<string | null> {
  // What is said about a file in front of it can be longer than in the listing.
  const front = await read(zip, file.at, 30);
  if (front.byteLength < 30 || front.getUint32(0, true) !== FILE) return null;
  const start = file.at + 30 + front.getUint16(26, true) + front.getUint16(28, true);
  const packed = zip.slice(start, start + file.size);
  if (file.method === STORED) return packed.text();
  return file.method === DEFLATED ? new Response(packed.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text() : null;
}

const FILE = 0x04034b50;
const LISTED = 0x02014b50;
const END = 0x06054b50;
const LARGE_END = 0x06064b50;
const LARGE_END_IS_AT = 0x07064b50;
const STORED = 0;
const DEFLATED = 8;
/** Said in place of a number that is too large for its field and is somewhere else. */
const TOO_LARGE = 0xffffffff;

const read = async (zip: Blob, from: number, length: number) => new DataView(await zip.slice(Math.max(0, from), Math.max(0, from) + length).arrayBuffer());
const large = (view: DataView, at: number) => Number(view.getBigUint64(at, true));

/** The list of all files, which is at the end. */
async function listingOf(zip: Blob): Promise<DataView | null> {
  // A remark of any length up to this can come after the end.
  const tailAt = Math.max(0, zip.size - 22 - 0xffff);
  const tail = await read(zip, tailAt, zip.size - tailAt);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== END) end -= 1;
  if (end < 0) return null;
  let [size, at] = [tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)];
  if (size === TOO_LARGE || at === TOO_LARGE) {
    if (end < 20 || tail.getUint32(end - 20, true) !== LARGE_END_IS_AT) return null;
    const largeEnd = await read(zip, large(tail, end - 12), 56);
    if (largeEnd.byteLength < 56 || largeEnd.getUint32(0, true) !== LARGE_END) return null;
    [size, at] = [large(largeEnd, 40), large(largeEnd, 48)];
  }
  return read(zip, at, size);
}

async function filesIn(zip: Blob): Promise<InZip[]> {
  const listing = await listingOf(zip);
  if (!listing) return [];
  const files: InZip[] = [];
  let from = 0;
  while (from + 46 <= listing.byteLength && listing.getUint32(from, true) === LISTED) {
    const [nameLength, extraLength, remarkLength] = [listing.getUint16(from + 28, true), listing.getUint16(from + 30, true), listing.getUint16(from + 32, true)];
    const path = new TextDecoder().decode(new Uint8Array(listing.buffer, listing.byteOffset + from + 46, nameLength));
    const next = from + 46 + nameLength + extraLength + remarkLength;
    let [size, at] = [listing.getUint32(from + 20, true), listing.getUint32(from + 42, true)];
    // The numbers that did not fit follow each other: the size unpacked, the size packed, the place.
    let extra = from + 46 + nameLength;
    while (extra + 4 <= next && listing.getUint16(extra, true) !== 1) extra += 4 + listing.getUint16(extra + 2, true);
    extra += 4;
    if (listing.getUint32(from + 24, true) === TOO_LARGE) extra += 8;
    if (size === TOO_LARGE) {
      size = large(listing, extra);
      extra += 8;
    }
    if (at === TOO_LARGE) at = large(listing, extra);
    files.push({ path, at, size, method: listing.getUint16(from + 10, true) });
    from = next;
  }
  return files;
}
