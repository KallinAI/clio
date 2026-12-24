import { useEffect, useState } from "react";
import { sessionHeaders } from "./auth";

/**
 * Where a picture or recording of yours is loaded from. `headers` are those of useSessionHeaders.
 * A browser sends the login along by itself, so there is nothing to give it, and an empty set does
 * harm: expo-image then loads each picture by hand, again whenever the page is drawn anew, and one
 * that comes in twice while it fades in stays invisible.
 */
export const fromServer = (uri: string, headers: Record<string, string> | null) => ({ uri, headers: headers && Object.keys(headers).length > 0 ? headers : undefined });

/**
 * The headers that let this device fetch your photos and recordings from the
 * server. Null until they are loaded: until then there is nothing to fetch a file with.
 */
export function useSessionHeaders(): Record<string, string> | null {
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let active = true;
    void sessionHeaders().then((loaded) => {
      if (active) setHeaders(loaded);
    });
    return () => {
      active = false;
    };
  }, []);
  return headers;
}
