"use client";

import { useActionState, useState } from "react";
import { signIn, type SignInState } from "@/lib/auth";

/**
 * The sign-in form: one generic error for a bad account or password, a
 * loading state while the answer is on its way, and the requested path
 * passed through so a sign-in can hand the person back to it.
 *
 * The inputs are uncontrolled with a defaultValue kept in local state:
 * React resets a form's controls when its action completes, but a reset
 * restores the inputs to the latest defaultValue, so what the person typed
 * survives a failed sign-in instead of the form going blank.
 */
export function SignInForm({ requestedPath }: { requestedPath: string | null }) {
  const [state, formAction, pending] = useActionState<SignInState, FormData>(
    signIn,
    { error: null },
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  return (
    <>
      {state.error ? (
        <div className="alert alert-error" role="alert">
          {state.error}
        </div>
      ) : null}
      <form action={formAction}>
        <div className="field">
          <label htmlFor="login-email">Email address</label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="current-username"
            defaultValue={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            defaultValue={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        {requestedPath ? (
          <input type="hidden" name="requestedPath" value={requestedPath} />
        ) : null}
        <button
          type="submit"
          className={`btn-primary${pending ? " loading" : ""}`}
          disabled={pending}
        >
          <span className="btn-label">Sign in</span>
          {pending ? (
            <span className="btn-loading">
              <span className="spinner" aria-hidden="true" />
              Signing in
            </span>
          ) : null}
        </button>
      </form>
    </>
  );
}
