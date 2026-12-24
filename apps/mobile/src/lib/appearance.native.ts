import Storage from "expo-sqlite/kv-store";

const key = "clio.readingLight";

export async function readAppearance() {
  try {
    const value = await Storage.getItem(key);
    if (value === "dark" || value === "light") return value;
  } catch {}
  return null;
}

export async function writeAppearance(value: string | null) {
  if (value) await Storage.setItem(key, value);
  return null;
}
