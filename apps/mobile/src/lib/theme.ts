import { useColorScheme } from "react-native";

const light = {
  background: "#F6F4EF",
  surface: "#FFFFFF",
  border: "#E3DED3",
  text: "#1D1B16",
  muted: "#6F6A5F",
  accent: "#2F5D50",
  onAccent: "#FFFFFF",
  chip: "#ECE8DE",
  danger: "#A8321F",
};

const dark: typeof light = {
  background: "#14151A",
  surface: "#1D1F26",
  border: "#2C2F3A",
  text: "#F1EEE6",
  muted: "#A29D91",
  accent: "#7FC4AE",
  onAccent: "#10231D",
  chip: "#2A2D37",
  danger: "#F08A76",
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const MAX_WIDTH = 720;
