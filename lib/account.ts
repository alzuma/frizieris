// The customer-account creation core (DEMO-3, shared out in DEMO-6): the
// rules that apply whenever the system creates a customer account - the
// full name, the email's format and uniqueness, the password's length, the
// salted hash and the customer role. The sign-up action and the specialist
// actions both call this; neither keeps a private copy of the rules. Not a
// "use server" file: it is the plain core the server actions share.
import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { hashPassword } from "./password";

export const MIN_PASSWORD_LENGTH = 8;

export const ACCOUNT_ERRORS = {
  noName: "Enter your full name.",
  noEmail: "Enter a valid email address.",
  emailTaken: "This email address is already registered.",
  shortPassword: "Your password must be at least 8 characters.",
} as const;

export type NewCustomerAccount = { userId: string } | { error: string };

export type AccountPayload = {
  fullName: string;
  email: string;
  password: string;
};

/**
 * The account rules in their fixed order - the name, the email's shape,
 * its uniqueness, the password's length - as a pure check that writes
 * nothing, so a caller can refuse one more field (the sign-up's
 * confirmation) before any account exists.
 */
export function checkAccountRules(input: AccountPayload): { error: string } | { ok: true } {
  if (!input.fullName) return { error: ACCOUNT_ERRORS.noName };
  // The address is the sign-in identity, so it must at least look like one:
  // the browser's type="email" check is not the server's.
  if (!input.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    return { error: ACCOUNT_ERRORS.noEmail };
  }
  const taken = getDb().prepare("SELECT id FROM User WHERE email = ?").get(input.email);
  if (taken) return { error: ACCOUNT_ERRORS.emailTaken };
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    return { error: ACCOUNT_ERRORS.shortPassword };
  }
  return { ok: true };
}

/**
 * Validate the account rules and store the customer account, returning the
 * new account's id. A refusal names the rule broken and writes nothing.
 */
export function createCustomerAccount(input: AccountPayload): NewCustomerAccount {
  const check = checkAccountRules(input);
  if ("error" in check) return check;

  const userId = randomUUID();
  try {
    getDb()
      .prepare(
        "INSERT INTO User (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, 'customer')",
      )
      .run(userId, input.email, hashPassword(input.password), input.fullName);
  } catch {
    // The unique email constraint caught a race: answer as a taken address.
    return { error: ACCOUNT_ERRORS.emailTaken };
  }
  return { userId };
}
