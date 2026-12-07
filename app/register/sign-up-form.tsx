"use client";

import { useActionState, useState } from "react";
import { createAccount, type SignUpState } from "@/lib/auth";

/**
 * The sign-up form: the concrete refusals for a taken address, a short
 * password or a mismatched confirmation, and the loading state while the
 * account is created. The inputs are uncontrolled with a defaultValue kept
 * in local state: React resets a form's controls when its action completes,
 * but a reset restores the inputs to the latest defaultValue, so a refused
 * sign-up keeps what the person typed instead of going blank.
 */
export function SignUpForm() {
  const [state, formAction, pending] = useActionState<SignUpState, FormData>(
    createAccount,
    { error: null },
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  return (
    <>
      {state.error ? (
        <div className="alert alert-error" role="alert">
          {state.error}
        </div>
      ) : null}
      <form action={formAction}>
        <div className="field">
          <label htmlFor="signup-fullname">Full name</label>
          <input
            id="signup-fullname"
            name="fullName"
            type="text"
            autoComplete="name"
            defaultValue={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="signup-email">Email address</label>
          <input
            id="signup-email"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="signup-password">Password</label>
          <input
            id="signup-password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            defaultValue={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <div className="field-note">
            At least 8 characters. Your password is stored hashed and never
            in plain text.
          </div>
        </div>
        <div className="field">
          <label htmlFor="signup-confirm">Confirm password</label>
          <input
            id="signup-confirm"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            defaultValue={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
        </div>
        <button
          type="submit"
          className={`btn-primary${pending ? " loading" : ""}`}
          disabled={pending}
        >
          <span className="btn-label">Create account</span>
          {pending ? (
            <span className="btn-loading">
              <span className="spinner" aria-hidden="true" />
              Creating account
            </span>
          ) : null}
        </button>
      </form>
    </>
  );
}
