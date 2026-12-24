import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export type Sealer = ReturnType<typeof createSealer>;

/**
 * AES-256-GCM for what the database keeps about people. The key comes from the site's secret and the purpose, so records of
 * one kind can never be read as another. The context binds a value to its place: moved elsewhere, it does not open.
 */
export function createSealer(secret: string, purpose: string) {
  const key = Buffer.from(hkdfSync("sha256", secret, "", purpose, 32));
  return {
    seal(plain: string, context: string): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(context));
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
    },
    /** Null for anything this site did not seal for this place, or sealed under an earlier secret. */
    open(sealed: string, context: string): string | null {
      try {
        const data = Buffer.from(sealed, "base64");
        const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12), { authTagLength: 16 })
          .setAAD(Buffer.from(context)).setAuthTag(data.subarray(12, 28));
        return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
      } catch { return null; }
    },
  };
}
