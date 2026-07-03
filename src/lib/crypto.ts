import crypto from "crypto";
import bcrypt from "bcryptjs";

/**
 * Generates the unguessable token embedded in the share URL: /share/[token].
 * 32 random bytes -> 43-char base64url string. This is what stands in for a
 * "secret" for PUBLIC links (security through an unguessable URL), and is
 * combined with a password for PASSWORD links (defense in depth).
 */
export function generateShareToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

const ACCESS_KEY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L to avoid confusion

/**
 * Generates a short, human-typeable access key (e.g. "8K3P-Q7RT") for
 * password-protected links. This is shown to the note owner ONCE, right
 * after creation - only its bcrypt hash is persisted, exactly like an API key.
 */
export function generateAccessKey(): string {
  const bytes = crypto.randomBytes(8);
  let raw = "";
  for (let i = 0; i < bytes.length; i++) {
    raw += ACCESS_KEY_ALPHABET[bytes[i] % ACCESS_KEY_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export async function hashSecret(secret: string): Promise<string> {
  // 10 salt rounds is a reasonable cost/latency trade-off for this use case.
  return bcrypt.hash(secret, 10);
}

export async function verifySecret(secret: string, hash: string): Promise<boolean> {
  return bcrypt.compare(secret, hash);
}
