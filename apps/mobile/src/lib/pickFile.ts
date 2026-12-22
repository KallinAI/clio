import { EXPORT_FILE, textInZip } from "@clio/schema";

/** A file someone picked, read as text. */
export interface PickedFile {
  name: string;
  text: string;
}

/** Files are picked in the browser only. Whoever has one to import has it on a computer. */
export const canPickFile = true;

/** Of a zip file, such as an export, only the records in it. Whatever is wrong with it is said in words for the page. */
async function textOf(file: File): Promise<string> {
  const isZip = file.name.toLowerCase().endsWith(".zip");
  const text = await (isZip ? textInZip(file, EXPORT_FILE) : file.text()).catch(() => {
    throw new Error("That file could not be read. Pick it again.");
  });
  if (text === null) throw new Error("There is no log in this zip file. Pick one that you downloaded from Clio.");
  return text;
}

/** Has the browser download something from the server. The page stays as it is. */
export function download(url: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  document.body.append(link);
  link.click();
  link.remove();
}

/** Opens the browser's own file window. Null when nothing was picked. `accept` is what to offer first, such as ".csv". */
export function pickFile(accept: string): Promise<PickedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    input.addEventListener("cancel", () => {
      input.remove();
      resolve(null);
    });
    input.addEventListener("change", () => {
      input.remove();
      const file = input.files?.[0];
      if (!file) return resolve(null);
      textOf(file).then((text) => resolve({ name: file.name, text }), reject);
    });
    // Some browsers forget about one that is not on the page.
    document.body.append(input);
    input.click();
  });
}
