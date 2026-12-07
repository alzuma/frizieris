// The server-side session (DEMO-3): a cookie holding the signed-in account's
// id. Every read re-checks that id against the User table, so a stale or
// forged session dies here, not in whatever renders next.
import { cookies } from "next/headers";
import { getDb } from "./db";

export const SESSION_COOKIE = "frizieris_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // seven days

export type Role = "customer" | "administrator";

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
};

/**
 * The one read every guard relies on: resolve a session cookie value to a
 * real row of the User table, or null when the value is missing, unknown or
 * no longer carries a valid role.
 */
export function sessionUserFromId(id: string | null | undefined): SessionUser | null {
  if (!id) return null;
  const row = getDb()
    .prepare("SELECT id, email, full_name, role FROM User WHERE id = ?")
    .get(id) as
    | { id: string; email: string; full_name: string; role: string }
    | undefined;
  if (!row || (row.role !== "customer" && row.role !== "administrator")) return null;
  return { id: row.id, email: row.email, fullName: row.full_name, role: row.role };
}

/**
 * Who is signed in on this request, read from the session cookie.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  return sessionUserFromId(store.get(SESSION_COOKIE)?.value ?? null);
}

/**
 * Start the session: the cookie carries only the account's id.
 */
export async function startSession(id: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, id, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MAX_AGE,
  });
}

/**
 * End the session.
 */
export async function endSession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
