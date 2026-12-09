// Password hashing for the User table (DEMO-10). Passwords are stored only as
// salted, adaptive scrypt hashes in the form scrypt$<salt hex>$<hash hex> -
// never plaintext. The same format is what the seeded administrator uses.
import { randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT = { N: 16384, r: 8, p: 1 } as const;
const HASH_BYTES = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, HASH_BYTES, SCRYPT);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

// The one-time temporary password an administrator-created customer account
// is given (DEMO-8): exactly 10 printable characters. The ambiguous glyphs
// (i, l, o and the digits 0 and 1) are out of the set, so the password can be
// shared by phone or screen without a wrong character sneaking in.
const PASSWORD_CHARSET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generatePassword(length = 10): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += PASSWORD_CHARSET[randomInt(PASSWORD_CHARSET.length)];
  }
  return out;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || saltHex === undefined || hashHex === undefined) {
    return false;
  }
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  if (salt.length === 0 || expected.length === 0) return false;
  const actual = scryptSync(password, salt, expected.length, SCRYPT);
  return timingSafeEqual(actual, expected);
}
