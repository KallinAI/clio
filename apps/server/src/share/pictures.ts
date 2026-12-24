import type { SharePhoto } from "@forget-me-not/schema";
import sharp from "sharp";
import type { Connect } from "../connect/connections.ts";
import { photoImage } from "../connect/photos.ts";
import type { Db } from "../db/client.ts";
import { findMedia } from "../notes.ts";

/**
 * The copies of photos that go on a page. Each is drawn anew from its pixels, so
 * nothing else that was in the file comes along: not where it was taken, not
 * when, not with which phone, and not the clip some phones hide behind a photo.
 */

/** The one on the page is as sharp as a phone can show it from side to side. The other is what you see when you tap it. */
const SMALL = { width: 1000, height: 1400 };
const LARGE = { width: 2048, height: 2048 };
/** What the places a link is sent to ask for. */
const IN_LINK = { width: 1200, height: 630 };

export interface Picture {
  small: { data: Buffer; width: number; height: number };
  large: { data: Buffer; width: number };
}

/** A photo as it is kept, or null when it is not there any more. */
export async function openPhoto({ db, connect, uploadsDir }: { db: Db; connect: Connect; uploadsDir: string }, ownerId: string, { id, from }: SharePhoto): Promise<string | Buffer | null> {
  if (from === "note") return (await findMedia(db, uploadsDir, ownerId, id))?.file ?? null;
  const image = await photoImage(db, connect, ownerId, id, "large");
  return image && Buffer.from(await new Response(image.body).arrayBuffer());
}

/** Null when it is no picture that can be read. */
export async function copyPhoto(photo: string | Buffer): Promise<Picture | null> {
  try {
    const whole = sharp(photo).autoOrient();
    const sized = (size: typeof SMALL, quality: number) =>
      whole.clone().resize({ ...size, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality, progressive: true }).toBuffer({ resolveWithObject: true });
    const [small, large] = await Promise.all([sized(SMALL, 78), sized(LARGE, 82)]);
    return { small: { data: small.data, width: small.info.width, height: small.info.height }, large: { data: large.data, width: large.info.width } };
  } catch {
    return null;
  }
}

/** The part of a photo that is shown next to the link to a page. */
export const forLink = (large: Buffer | string): Promise<Buffer> => sharp(large).resize({ ...IN_LINK, fit: "cover", position: "attention" }).jpeg({ quality: 80 }).toBuffer();
