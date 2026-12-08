# frizieris
Frizieru rezervācijas sistēma

Booking system for one barbershop: Next.js (App Router) and TypeScript, with a SQLite database, a customer booking flow and an administrator area for services and specialists.

## Start

Node.js 22.13.0 or newer is required (the application uses the built-in `node:sqlite`).

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Customer area

- **Services** (`/services`) shows every active service with its duration and price, and a "Book this service" link that starts the wizard with it preselected.
- **Book an appointment** (`/book`) is a three-step wizard, available to signed-in customers: choose a service, choose one of the active specialists who offer it (a service no active specialist offers shows its empty state instead), and choose a free date and time. The availability engine (`lib/availability.ts`) applies the specialist's working hours, holidays and unavailable windows and the shop's overlap rule; confirming books the slot under the signed-in account, and a slot that was taken in the meantime is refused by the overlap trigger.
- **My bookings** (`/bookings`) lists a signed-in customer's bookings, upcoming first and the rest newest first, with dates formatted in the shop zone so they agree with the times the wizard offered. Cancel is offered only on a confirmed booking that has not started; anything else is refused with its reason ("already cancelled", "has already started").

## Authentication and roles

People sign up and sign in with an email address and a password (at least 8 characters). Passwords are stored only as salted `scrypt` hashes. There are two roles:

- **customer** — everyone who registers; sees the customer area (home, services, booking, my bookings) and signs out from the sidebar;
- **administrator** — the seeded account `kristaps@example.com` / `kristaps`; additionally sees the admin area (dashboard, services, specialists, working hours, bookings).

Sessions are httpOnly cookies; every request re-validates the session against the database, so a deleted or changed account is refused on the next page load. The access decision is server-side, in `proxy.ts`: a signed-out visitor who opens a protected page (booking, my bookings, admin) is sent to the sign-in page and lands back on the requested page after signing in; a customer who opens an admin page is shown a no-access screen at `/no-access`.

The screens live at `/login` and `/register`; the sign-up refusals (taken address, short password, mismatched confirmation) and the sign-in refusal (one generic "incorrect email address or password") are decided by server actions in `lib/auth.ts`.

## Admin area

- **Services** (`/admin/services`) manages the whole catalog, active and inactive: create, edit (name, description, duration, price), deactivate/reactivate, and delete. Deactivation hides a service from customers without touching its history; delete is refused while a booking or a specialist association still references the service, and the refusal points to deactivating or to removing the associations first. The table also shows which specialists offer each service, and a "Manage specialists" dialog edits those associations from the service side: every specialist of the cabinet is listed (inactive ones marked), the checked set replaces the previous one, and an empty set is allowed.
- **Specialists** (`/admin/specialists`) manages the team: create, edit, deactivate/reactivate, and delete. Creating a specialist also creates its linked login account (email and initial password, the same account rules as sign-up), so a specialist can sign in as a customer; deleting keeps that account on purpose. Editing changes details, email and activity, but never the services a specialist offers: those are changed in a "Manage services" dialog that replaces the set with the checked services (an empty set is allowed, and inactive specialists keep theirs until removed). Deactivation hides the specialist from the booking flow while the associations survive the switch back. Delete is refused while a confirmed booking or a service association still references the specialist; a specialist whose only bookings were cancelled is deletable, because those cancelled rows are removed in the same transaction. The specialist's working-hours, holiday and unavailable-window rows go with the specialist.

All writes are server actions in `lib/services.ts` and `lib/specialists.ts` that re-check the administrator role, validate the fields, and revalidate the customer and admin catalog pages (`lib/catalog-revalidation.ts`), so a saved change shows up for customers and in the tables at once. Working hours and the admin booking list are placeholder screens for now.

## Database

SQLite, opened through `lib/db.ts` using Node's built-in `node:sqlite`. The database file is created automatically on first start at `data/frizieris.db`; override its location with the `FRIZIERIS_DB_PATH` environment variable. The database file is not committed to version control.

Pending migrations from `migrations/` (schema, booking overlap trigger, administrator and catalog seeds) run on first open, before any query is served; applied migrations are recorded in a `schema_migrations` table.

## Tests

```bash
npm test
```

Runs the Vitest suite in `tests/`:

- `app-start` boots the application and requests the home page;
- `db-connection`, `wal-mode`, `schema`, `migrate`, `overlap`, `overlap-cancelled`, `admin-seed`, `catalog-seed` cover the database: connection, WAL, schema shape, the migration runner, the booking overlap rule and the seeds;
- `auth-core`, `auth-screens`, `access-guard` cover authentication: sign-up and sign-in rules, the session lifecycle, the sign-in/sign-up/no-access screens and the proxy access decision;
- `availability`, `booking-actions`, `customer-screens` cover the customer booking flow: the availability engine, the create/cancel server actions and the wizard and my-bookings screens;
- `service-actions`, `admin-services` cover the service catalog: the create/edit/toggle/delete server actions and the admin Services screen;
- `specialist-actions`, `admin-specialists`, `admin-services-specialists`, `specialist-booking-visibility` cover the specialists: the server actions, the admin Specialists screen, the service-side column and dialog, and the booking flow following every administrator change;
- `layout` renders the base layout with the customer navigation, the admin navigation for a signed-in administrator and the session line.
