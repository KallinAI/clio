/** A Goodreads library export of made-up books, written the way Goodreads writes it. */

export interface GoodreadsBook {
  id: number;
  title: string;
  author?: string;
  others?: string;
  isbn13?: string;
  rating?: number;
  binding?: string;
  published?: number;
  first?: number;
  read?: string;
  added?: string;
  shelves?: string;
  places?: string;
  shelf?: string;
  review?: string;
  notes?: string;
  times?: number;
  owned?: number;
}

const COLUMNS =
  "Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies";

const cell = (value: string | number | undefined) => {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function goodreadsFile(books: readonly GoodreadsBook[]): string {
  const rows = books.map((book) =>
    [
      book.id,
      book.title,
      book.author ?? "A. Writer",
      "",
      book.others,
      '=""',
      `="${book.isbn13 ?? ""}"`,
      book.rating ?? 0,
      "4.01",
      "A House",
      book.binding ?? "",
      200,
      book.published,
      book.first,
      book.read,
      book.added ?? "2020/01/01",
      book.shelves,
      book.places,
      book.shelf ?? "read",
      book.review,
      "",
      book.notes,
      book.times ?? 1,
      book.owned ?? 0,
    ]
      .map(cell)
      .join(","),
  );
  return [COLUMNS, ...rows, ""].join("\n");
}
