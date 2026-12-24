import { File } from "expo-file-system";

/** How many bytes there are to read at this address. 0 when there is no file. */
export function fileSize(uri: string): number {
  try {
    const file = new File(uri);
    return file.exists ? (file.size ?? 0) : 0;
  } catch {
    return 0;
  }
}
