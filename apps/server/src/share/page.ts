import type { SharedPage } from "@forget-me-not/schema";
import { html, raw } from "hono/html";

/**
 * A page to share as the text of its file. It has no script and asks for
 * nothing but the pictures next to it, so it works anywhere and says nothing
 * to anybody about who looks at it. Everything that was typed is escaped by
 * `html`; what is passed through `raw` is written here.
 */

export interface PagePicture {
  /** The names of its two files. */
  small: string;
  large: string;
  /** Of the small one. */
  width: number;
  height: number;
  largeWidth: number;
}

/** What a link says where it is sent, when it is not to say what is behind it. */
const NO_TITLE = "Something was shared with you";

/** The journal's reading lights. The page remains self-contained. */
const STYLE = `
:root { color-scheme: light dark; --paper: #fffcf6; --ink: #322720; --quiet: #88481e; --line: #ded3c3; --mark: #27584a; }
@media (prefers-color-scheme: dark) { :root { --paper: #28211e; --ink: #f6ebd8; --quiet: #edbe80; --line: #55463a; --mark: #a7d5bf; } }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 400 1.125rem/1.65 Charter, "Bitstream Charter", "Iowan Old Style", "Sitka Text", Cambria, Georgia, serif; overflow-wrap: break-word; }
main { max-width: 60rem; margin: 0 auto; padding: clamp(2.5rem, 9vw, 6rem) clamp(1.125rem, 5vw, 2.5rem) 6rem; }
header, h2, .about, .text { max-width: 38rem; }
header::before { content: ""; display: block; width: 3rem; height: 3px; margin-bottom: 1.75rem; background: var(--quiet); }
h1 { font-size: clamp(2.25rem, 8vw, 3.75rem); line-height: 1.06; letter-spacing: -0.02em; font-weight: 600; margin: 0; text-wrap: balance; }
.when { color: var(--quiet); margin: 1rem 0 0; font: 600 0.875rem/1.5 system-ui, sans-serif; letter-spacing: 0.045em; }
.intro { margin: 1.75rem 0 0; white-space: pre-line; font-size: 1.25rem; line-height: 1.6; }
section { margin-top: clamp(3rem, 9vw, 5rem); border-top: 1px solid var(--line); padding-top: 1.25rem; }
h2 { font-size: 1.375rem; line-height: 1.3; font-weight: 600; margin: 0; }
article { margin-top: 1.5rem; }
article + article { margin-top: 2.5rem; }
.about { color: var(--mark); margin: 0; font: 500 1rem/1.55 system-ui, sans-serif; }
.text { margin: 0.375rem 0 0; white-space: pre-line; }
.photos { display: flex; flex-wrap: wrap; gap: 0.25rem 0.5rem; margin-top: 1rem; max-width: calc(var(--least) * 42rem); }
.photos i { flex: 0 0 100%; height: 0; }
.photos a { display: block; flex: calc(var(--wide) * 100) 1 0; min-width: 0; scroll-margin: 4rem; }
@media (max-width: 40rem) { .photos .by-width { display: none; } }
@media not (max-width: 40rem) { .photos .by-phone { display: none; } }
.photos a:focus-visible, .full a:focus-visible { outline: 3px solid var(--mark); outline-offset: 2px; }
.photos picture { display: contents; }
.photos img { display: block; width: 100%; height: 100%; object-fit: cover; aspect-ratio: var(--wide); background: var(--line); border-radius: 3px; }
.full { display: none; position: fixed; inset: 0; background: #0b0b0d; }
.full:target { display: block; }
.full img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.full a { position: absolute; color: #fff; text-decoration: none; font: 400 1.75rem/3rem system-ui, sans-serif; text-align: center; width: 3rem; height: 3rem; border-radius: 50%; background: rgb(0 0 0 / 0.45); }
.close { top: 0.75rem; right: 0.75rem; }
.back { left: 0.5rem; top: calc(50% - 1.5rem); }
.next { right: 0.5rem; top: calc(50% - 1.5rem); }
body:has(.full:target) { overflow: hidden; }
@media print { .full { display: none !important; } section { break-inside: avoid; } }
`;

export async function writePage(page: SharedPage, pictures: ReadonlyMap<string, PagePicture>, { url, inLink, linkPicture }: { url: string; inLink: boolean; linkPicture: string | null }): Promise<string> {
  const all = [...new Set(page.days.flatMap(({ parts }) => parts.flatMap(({ photos }) => photos.flatMap(({ id }) => pictures.get(id) ?? []))))];
  const numberOf = new Map(all.map((picture, at) => [picture, at + 1]));
  const title = inLink ? page.title : NO_TITLE;
  const picture = inLink && linkPicture ? new URL(linkPicture, url).href : null;

  const written = await html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive, noimageindex">
<meta name="referrer" content="no-referrer">
<title>${title}</title>
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:url" content="${url}">
${inLink && page.when ? html`<meta property="og:description" content="${page.when}">` : ""}
${picture ? html`<meta property="og:image" content="${picture}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">` : ""}
<link rel="icon" href="data:,">
<style>${raw(STYLE)}</style>
</head>
<body>
<main>
<header>
<h1>${page.title}</h1>
${page.when ? html`<p class="when">${page.when}</p>` : ""}
${page.intro ? html`<p class="intro">${page.intro}</p>` : ""}
</header>
${page.days.map(
  ({ heading, parts }) => html`<section>
${heading ? html`<h2>${heading}</h2>` : ""}
${parts.map(({ about, text, photos }) => {
  const its = photos.flatMap(({ id }) => pictures.get(id) ?? []);
  return html`<article>
${about ? html`<p class="about">${about}</p>` : ""}
${text ? html`<p class="text">${text}</p>` : ""}
${its.length > 0 ? inRows(its, (picture) => numberOf.get(picture) ?? 0) : ""}
</article>`;
})}
</section>`,
)}
</main>
${all.map((one, at) => full(one, at + 1, all.length))}
</body>
</html>
`;
  return String(written);
}

/** How much wider than high a row of photos is best, on a wide screen and on a phone. */
const WIDE_ROW = 3.2;
const PHONE_ROW = 1.5;
/** How wide the page is on a wide screen, and how high a row of photos may be there, in pixels. The style says the same. */
const PAGE_WIDTH = 880;
const MOST_HIGH = 672;

/** Which photos begin a row, so that every row fills the page from side to side and none is much higher than the others. Takes how much wider than high each photo is. */
export function rowsOf(shapes: readonly number[], best: number): number[] {
  /** For the photos before each one: how far off the best rows are, and where the last of them begins. */
  const upTo = [{ off: 0, from: 0 }];
  for (let end = 1; end <= shapes.length; end++) {
    let [wide, found] = [0, { off: Infinity, from: 0 }];
    for (let from = end - 1; from >= 0; from--) {
      wide += shapes[from] ?? 1;
      const off = (upTo[from]?.off ?? 0) + Math.log(wide / best) ** 2;
      if (off < found.off) found = { off, from };
      // Only longer rows would follow, and they are too long already.
      if (wide > best * 4) break;
    }
    upTo.push(found);
  }
  const starts: number[] = [];
  for (let end = shapes.length; end > 0; end = upTo[end]?.from ?? 0) starts.unshift(upTo[end]?.from ?? 0);
  return starts;
}

function inRows(pictures: readonly PagePicture[], numberOf: (picture: PagePicture) => number) {
  const shapes = pictures.map(({ width, height }) => width / height);
  const [wide, phone] = [rowsOf(shapes, WIDE_ROW), rowsOf(shapes, PHONE_ROW)];
  const across = wide.map((from, at) => shapes.slice(from, wide[at + 1]).reduce((sum, shape) => sum + shape, 0));
  const least = Math.min(...across);
  const all = Math.min(PAGE_WIDTH, least * MOST_HIGH);
  const widthOf = (at: number) => ((shapes[at] ?? 1) / (across[wide.findLastIndex((from) => from <= at)] ?? 1)) * all;
  // An empty line as wide as the page is where a row ends.
  const end = (at: number) => (at === 0 ? "" : wide.includes(at) ? (phone.includes(at) ? raw("<i></i>") : raw('<i class="by-width"></i>')) : phone.includes(at) ? raw('<i class="by-phone"></i>') : "");
  return html`<div class="photos" style="--least:${least.toFixed(4)}">${pictures.map((one, at) => html`${end(at)}${small(one, numberOf(one), widthOf(at))}`)}</div>`;
}

/** Tapping one shows it as large as the screen, with a way to the one before and after it. All of that is links. */
const small = ({ small: file, large, width, height, largeWidth }: PagePicture, number: number, shownAs: number) =>
  // A phone always takes the small one, or a page with many photos would eat somebody's data.
  html`<a href="#photo-${number}" id="from-${number}" style="--wide:${(width / height).toFixed(4)}"><picture><source media="not (max-width: 40rem)" srcset="${file} ${width}w, ${large} ${largeWidth}w" sizes="${Math.round(shownAs)}px"><img src="${file}" width="${width}" height="${height}" alt="Photo ${number}" loading="lazy" decoding="async"></picture></a>`;

const full = ({ large }: PagePicture, number: number, of: number) => html`<div class="full" id="photo-${number}" role="dialog" aria-label="Photo ${number} of ${of}"><img src="${large}" alt="Photo ${number}" loading="lazy" decoding="async">
${number > 1 ? html`<a class="back" href="#photo-${number - 1}" aria-label="The photo before">‹</a>` : ""}
${number < of ? html`<a class="next" href="#photo-${number + 1}" aria-label="The next photo">›</a>` : ""}
<a class="close" href="#from-${number}" aria-label="Close">×</a></div>
`;
