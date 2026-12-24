const key = "clio.readingLight";

export async function readAppearance() {
  try {
    const value = localStorage.getItem(key);
    if (value === "dark" || value === "light") return value;
  } catch {}
  return null;
}

export async function writeAppearance(value: string | null) {
  if (value) localStorage.setItem(key, value);
  return null;
}
