import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Compare a presented bearer token with the expected env value.
 * Both sides are hashed first so the comparison is fixed-length and does not leak the secret's length.
 * A missing expected token never matches.
 */
export function tokenMatches(presented: string | null | undefined, expected: string | null | undefined): boolean {
  if (!presented || !expected) return false;
  if (presented.length > 512 || expected.length > 512) return false;
  const a = createHash("sha256").update(presented, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

/** Same-origin check for cookie-authenticated writes. */
export function originAllowed(origin: string | null | undefined, host: string | null | undefined): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function userKey(identity: { userId: string | null; email: string | null }): string {
  return identity.userId ?? identity.email ?? "demo";
}
