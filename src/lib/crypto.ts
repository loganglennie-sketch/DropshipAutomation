import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Encrypts tokens before they go into the database, with TOKEN_ENCRYPTION_KEY from Vercel's settings.
// Anyone who reads the database without that key only sees scrambled text.

function key() {
  const secret = process.env.TOKEN_ENCRYPTION_KEY ?? "";
  if (secret.length < 32) throw new Error("TOKEN_ENCRYPTION_KEY is missing or shorter than 32 characters.");
  return createHash("sha256").update(secret).digest();
}

export const hasEncryptionKey = () => (process.env.TOKEN_ENCRYPTION_KEY ?? "").length >= 32;

export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "v1:" + Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}

export function decrypt(stored: string) {
  if (!stored.startsWith("v1:")) throw new Error("Unknown token format.");
  const raw = Buffer.from(stored.slice(3), "base64");
  const d = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}
