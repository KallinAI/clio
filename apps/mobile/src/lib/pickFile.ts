import { EXPORT_FILE, isTimelineFile, textInZip, textsInZip } from "@forget-me-not/schema";

/** A file someone picked, read as text. */
export interface PickedFile {
  name: string;
  text: string;
}

/** Files are picked in the browser only. Whoever has one to import has it on a computer, or opens this page in the phone's own browser. */
export const canPickFile = true;

const NOT_READ = "That file could not be read. Pick it again.";
const isZip = ({ name }: File) => name.toLowerCase().endsWith(".zip");

/** Of a zip file, such as an export, only the records in it. Whatever is wrong with it is said in words for the page. */
async function textOf(file: File): Promise<string> {
  const text = await (isZip(file) ? textInZip(file, EXPORT_FILE) : file.text()).catch(() => {
    throw new Error(NOT_READ);
  });
  if (text === null) throw new Error("There is no log in this zip file. Pick one that you downloaded from Forget Me Not.");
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

/** Opens the browser's own file window. Empty when nothing was picked. `accept` is what to offer first, such as ".csv". */
function chooseFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = "none";
    input.addEventListener("cancel", () => {
      input.remove();
      resolve([]);
    });
    input.addEventListener("change", () => {
      input.remove();
      resolve([...(input.files ?? [])]);
    });
    // Some browsers forget about one that is not on the page.
    document.body.append(input);
    input.click();
  });
}

/** Null when nothing was picked. */
export async function pickFile(accept: string): Promise<PickedFile | null> {
  const [file] = await chooseFiles(accept, false);
  return file ? { name: file.name, text: await textOf(file) } : null;
}

/** A Timeline can be one file, or many: one for each month, in one or more zip files. `onPicked` is called before they are read, which can take a while. */
export async function pickTimeline(onPicked: () => void): Promise<{ name: string; texts: string[] } | null> {
  const files = await chooseFiles(".json,.zip,application/json,application/zip", true);
  const [first] = files;
  if (!first) return null;
  onPicked();
  const texts: string[] = [];
  for (const file of files) {
    texts.push(
      ...(await (isZip(file) ? textsInZip(file, isTimelineFile) : file.text().then((text) => [text])).catch(() => {
        throw new Error(NOT_READ);
      })),
    );
  }
  if (texts.length === 0) throw new Error("There is no Timeline in this zip file. In a download from Google it is in the folder “Semantic Location History”.");
  return { name: files.length > 1 ? `${first.name} and ${files.length - 1} more` : first.name, texts };
}
