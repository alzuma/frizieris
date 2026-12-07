import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = {
  title: "Create your account",
};

export default function RegisterPage() {
  return (
    <div className="centered-screen">
      <div className="auth-card">
        <h1>Create your account</h1>
        <p className="auth-sub">
          Sign up with an email address, your full name and a password. New
          accounts start as customers.
        </p>
        <SignUpForm />
        <p className="auth-switch">
          Already have an account? <Link href="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
