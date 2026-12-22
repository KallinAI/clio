/**
 * Reads a table with commas between its columns, as spreadsheets write it: a
 * value in quotes may hold commas, line breaks and doubled quotes. Every row
 * comes with the line it starts on.
 */
export function readCsv(text: string): { line: number; values: string[] }[] {
  const rows: { line: number; values: string[] }[] = [];
  let line = 1;
  let row = { line, values: [] as string[] };
  let value = "";
  let quoted = false;
  const endRow = () => {
    row.values.push(value);
    value = "";
    // A line with nothing on it is no row.
    if (row.values.length > 1 || row.values[0] !== "") rows.push(row);
  };
  // Some programs put a mark at the front that says how the text is stored.
  const start = text.startsWith("\uFEFF") ? 1 : 0;
  for (let at = start; at < text.length; at++) {
    const letter = text[at];
    if (letter === "\n") line += 1;
    if (quoted) {
      if (letter !== '"') value += letter;
      else if (text[at + 1] === '"') {
        value += '"';
        at += 1;
      } else quoted = false;
    } else if (letter === '"' && value === "") quoted = true;
    else if (letter === ",") {
      row.values.push(value);
      value = "";
    } else if (letter === "\n") {
      endRow();
      row = { line, values: [] };
    } else if (letter !== "\r") value += letter;
  }
  if (value !== "" || row.values.length > 0) endRow();
  return rows;
}
