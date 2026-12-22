import { useEffect, useState } from "react";
import { sessionHeaders } from "./auth";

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
