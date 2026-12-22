/** A file someone picked, read as text. */
export interface PickedFile {
  name: string;
  text: string;
}

/** Files are picked in the browser only. Whoever has one to import has it on a computer. */
export const canPickFile = true;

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
      file.text().then(
        (text) => resolve({ name: file.name, text }),
        () => reject(new Error("That file could not be read. Pick it again.")),
      );
    });
    // Some browsers forget about one that is not on the page.
    document.body.append(input);
    input.click();
  });
}
