import { type SeenSpot, WEEKDAY_NAMES } from "@forget-me-not/schema";
import { formatClock } from "./format";

/** Putting the places of a Timeline into words, so that you know them again. */

/** Still there at this hour, and you slept there. */
const DAY_ENDS_MIN = 4 * 60;
const DAY_MIN = 24 * 60;

function howLong(from: string, minutes: number): string {
  const [hour = 0, minute = 0] = from.split(":").map(Number);
  const came = hour * 60 + minute;
  if ((came < DAY_ENDS_MIN ? came + DAY_MIN : came) + minutes > DAY_MIN + DAY_ENDS_MIN) return "over night";
  if (minutes < 50) return `for about ${Math.max(10, Math.round(minutes / 5) * 5)} minutes`;
  const hours = Math.round(minutes / 60);
  return hours <= 1 ? "for about an hour" : `for about ${hours} hours`;
}

/** "Mostly on Sundays, from about 12:00 PM, for about 4 hours". */
export const usuallyThere = ({ weekday, from, minutes }: SeenSpot["usually"]): string =>
  `Mostly ${weekday === null ? "" : `on ${WEEKDAY_NAMES[weekday]}s, `}from about ${formatClock(`2000-01-01T${from}:00`)}, ${howLong(from, minutes)}`;

/** Its page on Google Maps, which is who it comes from. */
export function mapLink({ latitude, longitude, placeId }: SeenSpot): string {
  const spot = `https://www.google.com/maps/search/?api=1&query=${latitude}%2C${longitude}`;
  return placeId ? `${spot}&query_place_id=${encodeURIComponent(placeId)}` : spot;
}
