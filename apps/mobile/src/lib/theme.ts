import { createContext, useContext } from "react";
import { useColorScheme } from "react-native";
import { readAppearance, writeAppearance } from "./appearance";
import { usePhoneSetting } from "./usePhoneSetting";

const light = {
  dark: false,
  background: "#F5F0E8",
  surface: "#FFFCF6",
  paper: "#F9F4EB",
  border: "#DED3C3",
  text: "#322720",
  muted: "#726354",
  accent: "#27584A",
  onAccent: "#FFFCF0",
  tint: "#DFEAE1",
  chip: "#F0EAE0",
  warm: "#88481E",
  warmTint: "#F3E5D2",
  danger: "#A93B27",
};

const dark: typeof light = {
  dark: true,
  background: "#28211E",
  surface: "#362D28",
  paper: "#302823",
  border: "#55463A",
  text: "#F6EBD8",
  muted: "#C6B7A5",
  accent: "#A7D5BF",
  onAccent: "#173D33",
  tint: "#344B40",
  chip: "#473A32",
  warm: "#EDBE80",
  warmTint: "#4F3927",
  danger: "#FFA492",
};

// The case around the pages stays walnut in either reading light.
export const walnut = { base: "#30211C", edge: "#51392B", selected: "#51382A", ink: "#FFF0D9", quiet: "#D2BFA7", brass: "#EAC181" };

export type Theme = typeof light;
export const ReadingLight = createContext({ theme: light, toggle: () => {}, busy: false, problem: null as string | null });

export function useReadingLight() {
  const system = useColorScheme();
  const setting = usePhoneSetting("appearance", readAppearance, writeAppearance);
  const theme = (setting.value ?? system) === "dark" ? dark : light;
  return { theme, toggle: () => setting.change(theme.dark ? "light" : "dark"), busy: setting.busy, problem: setting.problem };
}

export function useTheme(): Theme {
  return useContext(ReadingLight).theme;
}

// Both faces are bundled with the app. Controls keep the device typeface.
export const display = "Fraunces_500Medium";
export const prose = "SourceSerif4_400Regular";
export const heading = { fontFamily: display, fontSize: 23, lineHeight: 30, letterSpacing: -0.65 } as const;
export const caption = { fontSize: 11, lineHeight: 16, fontWeight: "700", letterSpacing: 1.45, textTransform: "uppercase" } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const MAX_WIDTH = 744;
