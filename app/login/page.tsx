import type { Metadata } from "next";
import Link from "next/link";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = {
  title: "Sign in",
};

// Reads ?next=, so it renders at request time rather than an instant shell.
export const instant = false;

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  // The address the person asked for before being sent here; the sign-in
  // action re-checks it before redirecting, so it only travels as data.
  const requestedPath =
    typeof params.next === "string" && params.next !== "" ? params.next : null;
  const accountReady = params.created === "1";

  return (
    <div className="centered-screen">
      <div className="auth-card">
        <h1>Sign in</h1>
        <p className="auth-sub">
          Sign in to reach your bookings, or the admin area if you are a
          barber shop administrator.
        </p>
        {accountReady ? (
          <div className="alert alert-success" role="status">
            Account created. You can sign in with your new credentials.
          </div>
        ) : null}
        <SignInForm requestedPath={requestedPath} />
        <p className="auth-switch">
          New here? <Link href="/register">Create an account</Link>
        </p>
      </div>
    </div>
  );
}
