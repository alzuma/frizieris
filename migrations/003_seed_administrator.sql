-- DEMO-10: first administrator account so a fresh database can be signed
-- into. Credentials: kristaps@example.com / kristaps. The password is stored
-- as a salted scrypt hash (scrypt$<salt>$<hash>), never plaintext.
INSERT INTO User (id, email, password_hash, full_name, role)
VALUES (
  'c1f8a2b0-6f4d-4e3a-9b2c-7d5e8f0a1b3c',
  'kristaps@example.com',
  'scrypt$59923c6d18a375ec05aff1bb913832cb$a8e4fea1ca86f372a8f115228de9d3a6c170ff11e3c27b876dcf1e3fb754c7437108878d95249714054fd7fc03f94cc36c9c8a56b7049c627e4013462f61e055',
  'Kristaps',
  'administrator'
);
