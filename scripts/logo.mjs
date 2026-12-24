#!/usr/bin/env node
// Draws the forget-me-not and writes every picture of it that the app uses, into apps/mobile/assets/images,
// and one into apps/mobile/public, which the server hands out as /flower.png.
//   node scripts/logo.mjs
// Five round petals, each lying over the next one, a soft white star and a yellow eye. Change it here, never in
// the pictures. What each one is for is at the bottom. The phone's pictures get into an app when it is built.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const sharp = createRequire(new URL("../apps/server/package.json", import.meta.url))("sharp");
const into = new URL("../apps/mobile/assets/images/", import.meta.url);

const PETAL = "#92B7F0";
const SHADE = "#769FE2";
const STAR = "#FFF3DC";
const GOLD = "#F2C257";
const HEART = "#7A4B16";
/** The same as `walnut.base` in the app's theme. */
const WALNUT = "#30211C";

// How far out a petal sits, how big it is, how wide the gap between two is, and how far the shade reaches under the next.
const out = 56.5;
const round = 42;
const gap = 5;
const reach = 11;
const everywhere = `x="-128" y="-128" width="256" height="256"`;

/** So far from the middle in this direction. Straight up is 0. */
const at = (degrees, far) => [far * Math.sin((degrees * Math.PI) / 180), -far * Math.cos((degrees * Math.PI) / 180)].map((n) => n.toFixed(2));
const five = (one) => [0, 1, 2, 3, 4].map(one).join("");

/** The petals. Of each, what the next one covers is cut away, and next to that it lies in shade. */
function petals(color, shade) {
  const [x, y] = at(72, out);
  const next = (r, fill, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${more}/>`;
  return [
    `<defs><mask id="under" maskUnits="userSpaceOnUse" ${everywhere}><rect ${everywhere} fill="#fff"/>${next(round + gap, "#000")}</mask>`,
    `<clipPath id="petal"><circle cy="${-out}" r="${round}"/></clipPath></defs>`,
    five((n) => `<g transform="rotate(${n * 72})"><g mask="url(#under)"><circle cy="${-out}" r="${round}" fill="${color}"/>${shade ? next(round + gap + reach, shade, ` clip-path="url(#petal)"`) : ""}</g></g>`),
  ].join("");
}

/** One line from point to point, bent inwards. Its own width is what makes the points round. */
const star = (color) =>
  `<path d="M${at(0, 36)}${five((n) => `Q${at(n * 72 + 36, 11)} ${at(n * 72 + 72, 36)}`)}Z" fill="${color}" stroke="${color}" stroke-width="8.5" stroke-linejoin="round"/>`;

const flower = `${petals(PETAL, SHADE)}${star(STAR)}<circle r="17.5" fill="${GOLD}"/><circle r="7" fill="${HEART}"/>`;

/** One color and nothing else: the star is a hole, and the eye stands in it. */
const outline = (color) =>
  `<defs><mask id="star" maskUnits="userSpaceOnUse" ${everywhere}><rect ${everywhere} fill="#fff"/>${star("#000")}</mask></defs><g mask="url(#star)">${petals(color)}</g><circle r="14.5" fill="${color}"/>`;

/** One petal points up, so the flower reaches higher than it reaches down, and is moved to the middle. `wide` is how much of the picture it fills. */
const picture = (drawing, { wide, on }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-128 -128 256 256">${on ? `<rect ${everywhere} fill="${on}"/>` : ""}<g transform="scale(${((wide * 256) / 191.5).toFixed(4)}) translate(0,5.4)">${drawing}</g></svg>\n`;

const save = async (name, size, drawing, how) => {
  // Drawn big and then made small, which keeps the gaps between the petals clean.
  const big = await sharp(Buffer.from(picture(drawing, how)), { density: (72 * Math.max(size, 1024)) / 256 }).png().toBuffer();
  await sharp(big).resize(size, size).png({ compressionLevel: 9 }).toFile(new URL(name, into).pathname);
};

// In the app next to its name, on the picture while it starts, and at the top of the README.
writeFileSync(new URL("flower.svg", into), picture(flower, { wide: 0.96 }));
await save("flower.png", 256, flower, { wide: 0.96 });
// The app on a home screen. Android cuts its own shape out of the one in front and may move it, so that one is small.
await save("flower-app.png", 1024, flower, { wide: 0.74, on: WALNUT });
await save("flower-front.png", 1024, flower, { wide: 0.5 });
await save("flower-mono.png", 1024, outline("#fff"), { wide: 0.5 });
// In a browser's tab.
await save("flower-tab.png", 64, flower, { wide: 1 });
// At an address that stays the same, for pages elsewhere that link to the app, like a dashboard at home.
await save("../../public/flower.png", 256, flower, { wide: 0.96 });
// Next to what the phone says by itself. Android makes one color of it.
await save("flower-notice.png", 96, outline("#fff"), { wide: 0.94 });
