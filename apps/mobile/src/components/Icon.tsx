import Svg, { Path } from "react-native-svg";

// Small strokes on a 24 point grid. The surrounding control supplies the label.
const paths = {
  expand: "M4 10V4h6 M14 4h6v6 M20 14v6h-6 M10 20H4v-6",
  collapse: "M4 10h6V4 M14 4v6h6 M20 14h-6v6 M10 20v-6H4",
  moon: "M21 14A9 9 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5 19 19 M5 19l1.5-1.5 M17.5 6.5 19 5",
  check: "m4 12 5 5L20 6",
  note: "M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7 M18 3a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z M16 5l3 3",
  photo: "M2 8a2 2 0 0 1 2-2h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M18.5 9h.1",
  voice: "M9 5a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0Z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v4 M9 22h6",
  search: "M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15.5 15.5 21 21",
  list: "m3 6 1.5 1.5L7.5 4 M11 6h10 M3 13l1.5 1.5 3-3.5 M11 13h10 M4 20h2 M11 20h10",
  book: "M12 6c-2-2-6-2.5-10-1v14c4-1.5 8-1 10 1 2-2 6-2.5 10-1V5c-4-1.5-8-1-10 1v14",
  person: "M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M3 21v-1a6 5 0 0 1 6-5h4a6 5 0 0 1 6 5v1",
  place: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  dish: "M3 3v5a4 4 0 0 0 8 0V3 M7 3v18 M20 3c-3 0-5 6-5 10h5 M20 3v18",
  work: "M3 4v16 M7 4v16 M11 5l5-1 4 15-5 1Z",
  tag: "M3 4v7l10 10 8-8L11 3H4a1 1 0 0 0-1 1Z M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  share: "M12 3v12 M7.5 7.5 12 3l4.5 4.5 M5 11H4v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8h-1",
  connections: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5 M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5",
  transfer: "M3 7h17l-4-4 M21 17H4l4 4",
  question: "M6 19l-3 2 1-5a9.5 9.5 0 1 1 4 4Z M9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1-1.5 2 M12 16h.01",
  right: "m9 5 7 7-7 7",
  close: "M6 6l12 12 M18 6 6 18",
  logout: "M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5 M10 12h11m-4-4 4 4-4 4",
};

export type IconName = keyof typeof paths;

export function Icon({ name, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  return (
    // In a browser a long text beside it would squeeze it otherwise.
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false} aria-hidden style={{ flexShrink: 0 }}>
      <Path d={paths[name]} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
