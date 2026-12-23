import { type ImmichPhoto, ImmichProblem } from "./immich.ts";

/**
 * Photo libraries read lately, held in memory by whose they are. Reading one
 * takes minutes, and what is in it is looked at again with everything you pick.
 * Nothing is written down, and an hour after the last look it is gone.
 */
export interface Libraries {
  /** Reads one in the background, unless it is being read right now. */
  read(ownerId: string, photos: (onRead: (count: number) => void) => Promise<ImmichPhoto[]>): void;
  /** Null when it has not been read, or a while ago. */
  open(ownerId: string): Library | null;
  /** How far the reading is, without keeping it any longer for that. */
  progress(ownerId: string): Library | null;
  forget(ownerId: string): void;
}

export type Library =
  | { state: "reading"; read: number }
  | { state: "ready"; read: number; photos: ImmichPhoto[] }
  | { state: "problem"; read: number; problem: string };

const KEEP_MS = 3_600_000;

export function createLibraries(): Libraries {
  const libraries = new Map<string, { library: Library; timer: NodeJS.Timeout | undefined }>();

  /** Starts the hour over. */
  function keep(ownerId: string, library: Library) {
    clearTimeout(libraries.get(ownerId)?.timer);
    const timer = library.state === "reading" ? undefined : setTimeout(() => libraries.delete(ownerId), KEEP_MS).unref();
    libraries.set(ownerId, { library, timer });
  }

  return {
    read(ownerId, photos) {
      if (libraries.get(ownerId)?.library.state === "reading") return;
      const library: Library = { state: "reading", read: 0 };
      keep(ownerId, library);
      // Forgotten or begun again in the meantime, what comes of it is not wanted any more.
      const finish = (result: Library) => {
        if (libraries.get(ownerId)?.library === library) keep(ownerId, result);
      };
      photos((count) => {
        library.read = count;
      })
        .then((all) => finish({ state: "ready", read: library.read, photos: all }))
        .catch((error: unknown) => {
          if (!(error instanceof ImmichProblem)) console.error("Reading a photo library failed:", error);
          finish({ state: "problem", read: library.read, problem: error instanceof ImmichProblem ? error.message : "Your photos could not be read. Try again." });
        });
    },
    open(ownerId) {
      const library = libraries.get(ownerId)?.library ?? null;
      if (library) keep(ownerId, library);
      return library;
    },
    progress: (ownerId) => libraries.get(ownerId)?.library ?? null,
    forget(ownerId) {
      clearTimeout(libraries.get(ownerId)?.timer);
      libraries.delete(ownerId);
    },
  };
}
