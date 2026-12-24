// Writes a made-up Goodreads export, and the same one a while later: npx tsx goodreads.mts <folder>
import { writeFileSync } from "node:fs";
import { goodreadsFile } from "../../../../apps/server/test/goodreads-file.ts";
const [out] = process.argv.slice(2);
const A = ["Silent", "Broken", "Golden", "Hidden", "Winter", "Paper", "Last", "Second", "Glass", "Burning", "Quiet", "Hollow", "Salt", "Northern", "Crooked"];
const B = ["Garden", "River", "Kingdom", "Letters", "House", "Orchard", "Station", "Mountain", "Harbor", "Archive", "Clock", "Bridge", "Lantern", "Forest", "Window", "Table", "Season", "Island", "Mirror", "Road"];
const authors = ["Mara Ellison", "Tomas Ruiz", "Ines Kaufmann", "Peter Oduya", "Lena Fairweather", "Hideo Mori", "Claire Dumont"];
const two = (n: number) => String(n).padStart(2, "0");
const books: any[] = [];
let id = 1000;
for (const [i, a] of A.entries()) for (const [j, b] of B.entries()) {
  if (books.length >= 290) break;
  id++;
  const n = i * B.length + j;
  const shelf = n % 9 === 0 ? "to-read" : n % 97 === 5 ? "currently-reading" : n % 61 === 7 ? "did-not-finish" : "read";
  const dated = shelf === "read" && n % 5 !== 0;
  const year = 2012 + (n % 14);
  const favorite = shelf === "read" && n % 31 === 3;
  const shelves = [...(shelf === "read" ? [] : [shelf]), ...(favorite ? ["favorites"] : []), ...(n % 17 === 2 ? ["book-club"] : [])];
  books.push({
    id, title: n % 11 === 4 ? `The ${a} ${b} (The ${a} Cycle, #${j + 1})` : `The ${a} ${b}`, author: authors[n % authors.length], first: 1960 + (n % 60), published: 2000 + (n % 20),
    rating: shelf === "read" ? (n % 6) : 0, binding: ["Paperback", "Hardcover", "Kindle Edition", "Audiobook"][n % 4],
    read: dated ? `${year}/${two(1 + (n % 12))}/${two(1 + (n % 28))}` : undefined, added: `${year}/${two(1 + (n % 12))}/${two(1 + (n % 27))}`,
    shelf, shelves: shelves.join(", "), places: shelves.map((s, k) => `${s} (#${n + k + 1})`).join(", "),
    review: n % 23 === 1 ? "Slow at first, <b>then</b> impossible to put down.<br/><br/>The ending stays with you." : undefined,
  });
}
books.push(
  { id: 1, title: "Medium Raw: A Bloody Valentine to the World of Food and the People Who Cook", author: "Anthony Bourdain", first: 2010, rating: 4, read: "2016/05/02", binding: "Paperback" },
  { id: 2, title: "Dune (Dune, #1)", author: "Frank Herbert", first: 1965, rating: 5, read: "2018/08/19", binding: "Mass Market Paperback", shelves: "favorites", places: "favorites (#1)" },
  { id: 3, title: "Kitchen", author: "Banana Yoshimoto", first: 1988, rating: 4, read: "2019/02/11", binding: "Paperback" },
);
writeFileSync(`${out}/goodreads_library_export.csv`, goodreadsFile(books));
// The same library a while later: one more book, one rating changed, one read again.
const later = books.map((b) => (b.id === 2 ? { ...b, rating: 4 } : b));
later.push({ id: 4, title: "Piranesi", author: "Susanna Clarke", first: 2020, rating: 5, read: "2026/12/01", binding: "Hardcover" });
writeFileSync(`${out}/later.csv`, goodreadsFile(later));
writeFileSync(`${out}/broken.csv`, goodreadsFile(books.slice(0, 3)).replace(/\n1002,/, "\n,"));
writeFileSync(`${out}/not-goodreads.csv`, "Date,Amount,Shop\n2026/12/01,12.50,Bakery\n");
console.log(`${books.length} books`);
