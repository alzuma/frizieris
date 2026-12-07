"use server";

// The account operations for sign-up, sign-in and sign-out (DEMO-3).
// Every check happens here, server-side, on the same session read the guard
// makes its decision from.
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { getDb } from "./db";
import { hashPassword, verifyPassword } from "./password";
import { endSession, startSession } from "./session";

const MIN_PASSWORD_LENGTH = 8;

// The refusals, word for word: one generic error for sign-in, so the site
// never reveals which email addresses exist, and concrete ones for sign-up.
const ERRORS = {
  signIn: "Incorrect email address or password.",
  emailTaken: "This email address is already registered.",
  shortPassword: "Your password must be at least 8 characters.",
  mismatch: "Passwords do not match.",
  noName: "Enter your full name.",
  noEmail: "Enter a valid email address.",
} as const;

export type SignInState = { error: string | null };
export type SignUpState = { error: string | null };

// A hash to check against when the email is unknown, so a wrong account
// takes the same time as a wrong password.
const DUMMY_HASH = hashPassword("timing-equalization");

/**
 * A requested path is safe to send the person back to only while it stays
 * inside the site: one leading slash, no protocol-relative or backslash
 * trick, no control characters.
 */
function safeReturnPath(raw: string): string | null {
  if (raw.length === 0 || !raw.startsWith("/")) return null;
  if (raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (raw.includes("\\") || /[\u0000-\u001f]/.test(raw)) return null;
  return raw;
}

export async function createAccount(
  _prev: SignUpState,
  formData: FormData,
): Promise<SignUpState> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!fullName) return { error: ERRORS.noName };
  // The address is the sign-in identity, so it must at least look like one:
  // the browser's type="email" check is not the server's.
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: ERRORS.noEmail };
  }
  const taken = getDb().prepare("SELECT id FROM User WHERE email = ?").get(email);
  if (taken) return { error: ERRORS.emailTaken };
  if (password.length < MIN_PASSWORD_LENGTH) return { error: ERRORS.shortPassword };
  if (password !== confirm) return { error: ERRORS.mismatch };

  try {
    getDb()
      .prepare(
        "INSERT INTO User (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, 'customer')",
      )
      .run(randomUUID(), email, hashPassword(password), fullName);
  } catch {
    // The unique email constraint caught a race: answer as a taken address.
    return { error: ERRORS.emailTaken };
  }
  redirect("/login?created=1");
}

export async function signIn(
  _prev: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const row = getDb()
    .prepare("SELECT id, password_hash FROM User WHERE email = ?")
    .get(email) as { id: string; password_hash: string } | undefined;

  if (!row) verifyPassword(password, DUMMY_HASH);
  if (!row || !verifyPassword(password, row.password_hash)) {
    return { error: ERRORS.signIn };
  }

  await startSession(row.id);
  const requested = String(formData.get("requestedPath") ?? "");
  redirect(safeReturnPath(requested) ?? "/");
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect("/login");
}
