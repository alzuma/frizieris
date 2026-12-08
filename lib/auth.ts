"use server";

// The account operations for sign-up, sign-in and sign-out (DEMO-3).
// Every check happens here, server-side, on the same session read the guard
// makes its decision from.
import { redirect } from "next/navigation";
import { ACCOUNT_ERRORS, checkAccountRules, createCustomerAccount } from "./account";
import { getDb } from "./db";
import { hashPassword, verifyPassword } from "./password";
import { endSession, startSession } from "./session";

// The refusals, word for word: one generic error for sign-in, so the site
// never reveals which email addresses exist, and concrete ones for sign-up -
// the account rules live in lib/account.ts, shared with the specialist
// actions, and their messages are referenced, not repeated.
const ERRORS = {
  signIn: "Incorrect email address or password.",
  mismatch: "Passwords do not match.",
  noName: ACCOUNT_ERRORS.noName,
  noEmail: ACCOUNT_ERRORS.noEmail,
  emailTaken: ACCOUNT_ERRORS.emailTaken,
  shortPassword: ACCOUNT_ERRORS.shortPassword,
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

  // The rules check first, and the confirmation last, so a refused form
  // never leaves an account behind: only a fully valid one is stored.
  const rules = checkAccountRules({ fullName, email, password });
  if ("error" in rules) return { error: rules.error };
  if (password !== confirm) return { error: ERRORS.mismatch };

  const account = createCustomerAccount({ fullName, email, password });
  if ("error" in account) return { error: account.error };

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
