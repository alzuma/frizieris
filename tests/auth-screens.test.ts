// @vitest-environment jsdom
// T6, T7, T8 (the visible hand-off) and T10: the sign-in and sign-up screens
// and the navigation's session line, rendered like the existing layout test.
/* eslint-disable react/no-children-prop -- the typed layout props require children in the props object */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { createElement } from "react";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

// The screens are proven with the real forms and the real page markup; the
// account operations are stubbed, their behaviour is proven in
// tests/auth-core.test.ts against a real database.
vi.mock("../lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/auth")>();
  return {
    ...actual,
    signIn: vi.fn(),
    createAccount: vi.fn(),
    signOut: vi.fn(),
  };
});

import { signIn, createAccount } from "../lib/auth";
import { Navigation } from "../components/navigation";
import type { SessionUser } from "../lib/session";

const CUSTOMER: SessionUser = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "anna@example.com",
  fullName: "Anna Ozola",
  role: "customer",
};

function loginPageProps(searchParams: Record<string, string> = {}) {
  return {
    params: Promise.resolve({}),
    searchParams: Promise.resolve(searchParams),
  };
}

async function renderLogin(searchParams: Record<string, string> = {}) {
  const { default: LoginPage } = await import("../app/login/page");
  render(await LoginPage(loginPageProps(searchParams)));
}

async function renderRegister() {
  const { default: RegisterPage } = await import("../app/register/page");
  render(await RegisterPage());
}

function submitPageForm(buttonName: string): void {
  const button = screen.getByRole("button", { name: buttonName });
  fireEvent.submit(button.closest("form")!);
}

describe("sign-in and sign-up screens", () => {
  it("the sign-in page shows an email and password form", async () => {
    await renderLogin();

    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    const email = screen.getByLabelText("Email address") as HTMLInputElement;
    expect(email.type).toBe("email");
    expect(email.required).toBe(true);
    const password = screen.getByLabelText("Password") as HTMLInputElement;
    expect(password.type).toBe("password");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Create an account" })).toBeTruthy();
  });

  it("the sign-up page shows full name, email, password and confirmation", async () => {
    await renderRegister();

    expect(screen.getByRole("heading", { name: "Create your account" })).toBeTruthy();
    const password = screen.getByLabelText("Password") as HTMLInputElement;
    expect(password.type).toBe("password");
    expect(password.minLength).toBe(8);
    expect(screen.getByLabelText("Full name")).toBeTruthy();
    expect(screen.getByLabelText("Email address")).toBeTruthy();
    expect(screen.getByLabelText("Confirm password")).toBeTruthy();
    expect(
      screen.getByText(
        "At least 8 characters. Your password is stored hashed and never in plain text.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });

  it("a failed sign-in shows the one generic error and stays on the page", async () => {
    vi.mocked(signIn).mockResolvedValue({ error: "Incorrect email address or password." });
    await renderLogin();

    const email = screen.getByLabelText("Email address");
    const password = screen.getByLabelText("Password");
    fireEvent.change(email, { target: { value: "anna@example.com" } });
    fireEvent.change(password, { target: { value: "anna1234" } });
    submitPageForm("Sign in");

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Incorrect email address or password.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    // What the person typed stays: React resets uncontrolled inputs when an
    // action completes, so the fields are controlled.
    expect((email as HTMLInputElement).value).toBe("anna@example.com");
    expect((password as HTMLInputElement).value).toBe("anna1234");
  });

  it.each([
    "This email address is already registered.",
    "Your password must be at least 8 characters.",
    "Passwords do not match.",
  ])("a failed sign-up shows the matching refusal and keeps the typed values: %s", async (refusal) => {
    vi.mocked(createAccount).mockResolvedValue({ error: refusal });
    await renderRegister();

    const fullName = screen.getByLabelText("Full name");
    const email = screen.getByLabelText("Email address");
    const password = screen.getByLabelText("Password");
    fireEvent.change(fullName, { target: { value: "Anna Ozola" } });
    fireEvent.change(email, { target: { value: "anna@example.com" } });
    fireEvent.change(password, { target: { value: "anna1234" } });
    submitPageForm("Create account");

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(refusal)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeTruthy();
    expect((fullName as HTMLInputElement).value).toBe("Anna Ozola");
    expect((email as HTMLInputElement).value).toBe("anna@example.com");
    expect((password as HTMLInputElement).value).toBe("anna1234");
  });

  it("the sign-in page tells a new account it is ready", async () => {
    await renderLogin({ created: "1" });

    expect(screen.getByRole("status")).toBeTruthy();
    expect(
      screen.getByText("Account created. You can sign in with your new credentials."),
    ).toBeTruthy();
  });

  it("the navigation shows a session line with the person and a sign-out control when signed in", () => {
    render(
      createElement(Navigation, {
        user: CUSTOMER,
        children: createElement("div", null, "page"),
      }),
    );

    expect(screen.getByText("Anna Ozola · customer")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("the navigation has no session line and offers sign-in links when signed out", () => {
    render(
      createElement(Navigation, {
        user: null,
        children: createElement("div", null, "page"),
      }),
    );

    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Create an account" })).toBeTruthy();
  });

  it("the no-access screen tells a refused customer the area is blocked and offers a way back", async () => {
    const { default: NoAccessPage } = await import("../app/no-access/page");
    render(await NoAccessPage());

    expect(screen.getByRole("heading", { name: "You do not have access to this area" }))
      .toBeTruthy();
    expect(
      screen.getByText(
        "The admin area is only available to barber shop administrators. Your account is a customer account, so this page and its actions are blocked.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to My bookings" })).toBeTruthy();
  });

  it("a signed-in administrator is offered the admin navigation area, a customer is not", () => {
    render(
      createElement(Navigation, {
        user: { ...CUSTOMER, fullName: "Kristaps", role: "administrator" },
        children: createElement("div", null, "page"),
      }),
    );
    expect(screen.getByText("Kristaps · administrator")).toBeTruthy();
    expect(screen.getByText("Dashboard")).toBeTruthy();

    cleanup();
    render(
      createElement(Navigation, {
        user: CUSTOMER,
        children: createElement("div", null, "page"),
      }),
    );
    expect(screen.getByText("Anna Ozola · customer")).toBeTruthy();
    expect(screen.queryByText("Dashboard")).toBeNull();
  });
});
