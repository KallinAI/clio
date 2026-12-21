import { File } from "expo-file-system";

/** True when there is a readable, non-empty file at this address. */
export function fileExists(uri: string): boolean {
  try {
    const file = new File(uri);
    return file.exists && (file.size ?? 0) > 0;
  } catch {
    return false;
  }
}
