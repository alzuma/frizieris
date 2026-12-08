import type { Metadata } from "next";
import { checkDatabase } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { Navigation } from "@/components/navigation";
import "./globals.css";
import "./auth.css";
import "./booking.css";

export const metadata: Metadata = {
  title: "Frizieris",
  description: "Barber shop booking",
};

// The layout reads the session on every request, so nothing it renders can
// be served from a prerender: every route renders per request.
export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Every request touches the database through the same helper (DEMO-2); a
  // missing file is a hard error, never an empty page.
  checkDatabase();
  // The session is read once per request, on the same database read the
  // proxy's access decision uses (DEMO-3).
  const user = await getSessionUser();

  return (
    <html lang="en">
      <body>
        <Navigation user={user}>{children}</Navigation>
      </body>
    </html>
  );
}
