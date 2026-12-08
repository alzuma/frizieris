// The access decision (DEMO-3), in one place: every request to a protected
// path is checked against the session before anything renders. The proxy
// runs on the nodejs runtime, so it reads the session through the same
// database helper the rest of the app uses, and a stale or forged session
// dies here, on every request.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, sessionUserFromId } from "./lib/session";

// The whole protected list, repeated as the matcher below because Next
// parses it statically: the framework never calls the proxy for anything
// else, so the home, the sign-in and sign-up screens and the no-access page
// stay open, and a refusal can never be refused.
export const PROTECTED_MATCHER = [
  "/services",
  "/book",
  "/bookings",
  "/admin",
  "/admin/:path*",
];

export const config = {
  matcher: ["/services", "/book", "/bookings", "/admin", "/admin/:path*"],
};

export function proxy(request: NextRequest): NextResponse {
  const path = request.nextUrl.pathname;
  const user = sessionUserFromId(request.cookies.get(SESSION_COOKIE)?.value ?? null);

  if (!user) {
    const location = new URL("/login", request.url);
    location.searchParams.set("next", path);
    return NextResponse.redirect(location);
  }

  if (isAdminPath(path) && user.role !== "administrator") {
    return NextResponse.redirect(new URL("/no-access", request.url));
  }

  return NextResponse.next();
}

function isAdminPath(path: string): boolean {
  return path === "/admin" || path.startsWith("/admin/");
}
