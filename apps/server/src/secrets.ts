import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Keeps the keys and secret addresses of connections locked away. They can only
 * be read back with this server's AUTH_SECRET, so a copy of the database alone
 * gives nothing away. `context` says whose it is and what for: a value moved to
 * another account's row does not open there.
 */
export interface Vault {
  seal(plain: string, context: string): string;
  /** Null when it cannot be opened: it was tampered with, or AUTH_SECRET has changed since. */
  open(sealed: string, context: string): string | null;
}

const VERSION = "v1";

export function createVault(secret: string): Vault {
  // The words in here are part of the key. With others, nothing that was locked before could be opened again.
  const key = Buffer.from(hkdfSync("sha256", secret, "", "clio connector secrets", 32));
  return {
    seal(plain, context) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(context, "utf8"));
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return [VERSION, ...[iv, cipher.getAuthTag(), body].map((part) => part.toString("base64url"))].join(".");
    },
    open(sealed, context) {
      const [version, iv, tag, body] = sealed.split(".");
      if (version !== VERSION || !iv || !tag || body === undefined) return null;
      try {
        const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: 16 });
        decipher.setAAD(Buffer.from(context, "utf8"));
        decipher.setAuthTag(Buffer.from(tag, "base64url"));
        return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
      } catch {
        return null;
      }
    },
  };
}
