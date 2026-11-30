-- DEMO-10: the eight tables of the booking system, exactly as defined in the
-- approved schema mock. Created in dependency order.
--
-- Conventions (mock): primary keys are UUIDs as TEXT; times are UTC;
-- starts_at / ends_at / created_at / cancelled_at are ISO 8601.

CREATE TABLE User (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('customer', 'administrator')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE Service (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE Specialist (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES User (id),
  full_name TEXT NOT NULL,
  bio TEXT,
  is_active BOOLEAN NOT NULL DEFAULT 1
);

CREATE TABLE ServiceSpecialist (
  service_id TEXT NOT NULL REFERENCES Service (id),
  specialist_id TEXT NOT NULL REFERENCES Specialist (id),
  PRIMARY KEY (service_id, specialist_id)
);

CREATE TABLE WorkingHours (
  id TEXT PRIMARY KEY,
  specialist_id TEXT NOT NULL REFERENCES Specialist (id),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL
);

CREATE TABLE Holiday (
  id TEXT PRIMARY KEY,
  specialist_id TEXT NOT NULL REFERENCES Specialist (id),
  date TEXT NOT NULL,
  name TEXT
);

CREATE TABLE UnavailableTime (
  id TEXT PRIMARY KEY,
  specialist_id TEXT NOT NULL REFERENCES Specialist (id),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  reason TEXT
);

CREATE TABLE Booking (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES User (id),
  service_id TEXT NOT NULL REFERENCES Service (id),
  specialist_id TEXT NOT NULL REFERENCES Specialist (id),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL CHECK (ends_at > starts_at),
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  cancelled_at TEXT
);
