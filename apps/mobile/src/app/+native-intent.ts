/**
 * Runs before the router sees a link that opened the app.
 *
 * Something shared into the app from another app arrives as "<scheme>://expo-sharing/...".
 * That is sent to the share screen. Every other link, such as the widget's
 * capture links, is passed through untouched.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return /^[a-z][a-z0-9+.-]*:\/\/expo-sharing(?:[/?#]|$)/i.test(path) ? "/share" : path;
}
