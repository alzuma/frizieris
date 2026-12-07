# frizieris
Frizieru rezervācijas sistēma

Booking system for one barber shop: Next.js (App Router) and TypeScript, with a SQLite database and a responsive base layout for desktop and mobile.

## Start

Node.js 22.13.0 or newer is required (the application uses the built-in `node:sqlite`).

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Authentication and roles

People sign up and sign in with an email address and a password (at least 8 characters). Passwords are stored only as salted `scrypt` hashes. There are two roles:

- **customer** — everyone who registers; sees the customer area (home, services, booking, my bookings) and signs out from the sidebar;
- **administrator** — the seeded account `kristaps@example.com` / `kristaps`; additionally sees the admin area (dashboard, services, specialists, working hours, bookings).

Sessions are httpOnly cookies; every request re-validates the session against the database, so a deleted or changed account is refused on the next page load. The access decision is server-side, in `proxy.ts`: a signed-out visitor who opens a protected page (booking, my bookings, admin) is sent to the sign-in page and lands back on the requested page after signing in; a customer who opens an admin page is shown a no-access screen at `/no-access`.

The screens live at `/login` and `/register`; the sign-up refusals (taken address, short password, mismatched confirmation) and the sign-in refusal (one generic "incorrect email address or password") are decided by server actions in `lib/auth.ts`.

## Database

SQLite, opened through `lib/db.ts` using Node's built-in `node:sqlite`. The database file is created automatically on first start at `data/frizieris.db`; override its location with the `FRIZIERIS_DB_PATH` environment variable. The database file is not committed to version control.

Pending migrations from `migrations/` (schema, booking overlap trigger, administrator seed) run on first open, before any query is served; applied migrations are recorded in a `schema_migrations` table.

## Tests

```bash
npm test
```

Runs the Vitest suite in `tests/`:

- `app-start` boots the application and requests the home page;
- `db-connection`, `wal-mode`, `schema`, `migrate`, `overlap`, `overlap-cancelled`, `admin-seed` cover the database: connection, WAL, schema shape, the migration runner, the booking overlap rule and the seeded administrator;
- `auth-core`, `auth-screens`, `access-guard` cover authentication: sign-up and sign-in rules, the session lifecycle, the sign-in/sign-up/no-access screens and the proxy access decision;
- `layout` renders the base layout with the customer navigation, the admin navigation for a signed-in administrator and the session line.
