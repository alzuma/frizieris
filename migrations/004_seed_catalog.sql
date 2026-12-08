-- DEMO-4: the mock catalog so a fresh database is demonstrable. Rows only -
-- the tables come from 001, and this file creates or changes no schema.
-- The seeded administrator from 003 is left untouched.
--
-- Passwords for the three specialist accounts are stored as salted scrypt
-- hashes (the same format lib/password.ts produces); nobody is expected to
-- sign in as a specialist during the demo. Their role is customer, so they
-- cannot open the administrator area.
--
-- The sample holiday falls on 1 January of the coming year, computed at
-- migration time, so the holiday rule is visible in a demo without depending
-- on a date that has already passed.

-- The six services from the mock: euro values x 100 in price_cents.
INSERT INTO Service (id, name, description, duration_minutes, price_cents, is_active) VALUES
  ('9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01', 'Haircut', 'A classic cut, styled and finished.', 45, 1800, 1),
  ('9a1b2c3d-0002-4a6b-8c7d-0a1b2c3d4e02', 'Beard trim', 'Shape and tidy the beard.', 20, 1000, 1),
  ('9a1b2c3d-0003-4a6b-8c7d-0a1b2c3d4e03', 'Haircut + beard', 'The full refresh.', 65, 2500, 1),
  ('9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04', 'Colour', 'Single-tone colour and gloss.', 90, 5500, 1),
  ('9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05', 'Kids haircut', 'For under-12s.', 30, 1200, 1),
  ('9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06', 'Styling / blow-dry', 'A clean style to finish the week.', 30, 2000, 1);

-- The three specialist accounts (role customer).
INSERT INTO User (id, email, password_hash, full_name, role) VALUES
  ('7c8d9e0f-0011-4b5c-9a6d-1b2c3d4e5f11', 'janis.ozols@frizieris.local',
   'scrypt$e5cd8040de880d0bd412af5b50a270f9$1124e43f037e34cef8deeb97ff706c29792d75161683b20462a5c50d5d9d476d99092f4cd0467871937c25a801e7f1a735f2442da2fd0cb837db2f58b90d9229',
   'Janis Ozols', 'customer'),
  ('7c8d9e0f-0022-4b5c-9a6d-1b2c3d4e5f22', 'maris.kalnins@frizieris.local',
   'scrypt$c94b74f298e0723cc2d0707eac65b5f4$e08c4e461f8e4378745a1e755ba21985414192b056dadd2f09178673774fe34c8bee650acfff26f5068ced607700789ed31c3ac1f105fbd7a6f979f00c0b67e2',
   'Maris Kalnins', 'customer'),
  ('7c8d9e0f-0033-4b5c-9a6d-1b2c3d4e5f33', 'edgars.liepa@frizieris.local',
   'scrypt$c92a4ed627b9a483653a29a0a8cfb37b$1c9648cbcfa9cf621eadffa696c4f7e047535df7202c6acc728a8a72636eabbd853c6a4ee1958c10ef17e0af89db63d19e21fd5f1124c633fa16b537de14f791',
   'Edgars Liepa', 'customer');

-- The three specialists, each linked to one of the accounts above.
INSERT INTO Specialist (id, user_id, full_name, bio, is_active) VALUES
  ('5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11', '7c8d9e0f-0011-4b5c-9a6d-1b2c3d4e5f11',
   'Jānis Ozols', 'Sharp classic scissor work', 1),
  ('5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22', '7c8d9e0f-0022-4b5c-9a6d-1b2c3d4e5f22',
   'Māris Kalniņš', 'Colour specialist and barber', 1),
  ('5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33', '7c8d9e0f-0033-4b5c-9a6d-1b2c3d4e5f33',
   'Edgars Liepa', 'Gentle with little ones', 1);

-- The service-to-specialist associations, exactly as the mock.
INSERT INTO ServiceSpecialist (service_id, specialist_id) VALUES
  -- Jānis Ozols: haircut, beard, combo, styling
  ('9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01', '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11'),
  ('9a1b2c3d-0002-4a6b-8c7d-0a1b2c3d4e02', '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11'),
  ('9a1b2c3d-0003-4a6b-8c7d-0a1b2c3d4e03', '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11'),
  ('9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06', '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11'),
  -- Māris Kalniņš: haircut, beard, colour, styling
  ('9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01', '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22'),
  ('9a1b2c3d-0002-4a6b-8c7d-0a1b2c3d4e02', '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22'),
  ('9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04', '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22'),
  ('9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06', '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22'),
  -- Edgars Liepa: haircut, kids, beard
  ('9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33'),
  ('9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33'),
  ('9a1b2c3d-0002-4a6b-8c7d-0a1b2c3d4e02', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33');

-- Working hours: every specialist works Monday to Friday (day_of_week 1-5,
-- convention 0 = Sunday) from 09:00 to 18:00.
INSERT INTO WorkingHours (id, specialist_id, day_of_week, start_time, end_time) VALUES
  ('wh-janis-1',  '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11', 1, '09:00', '18:00'),
  ('wh-janis-2',  '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11', 2, '09:00', '18:00'),
  ('wh-janis-3',  '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11', 3, '09:00', '18:00'),
  ('wh-janis-4',  '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11', 4, '09:00', '18:00'),
  ('wh-janis-5',  '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11', 5, '09:00', '18:00'),
  ('wh-maris-1',  '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22', 1, '09:00', '18:00'),
  ('wh-maris-2',  '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22', 2, '09:00', '18:00'),
  ('wh-maris-3',  '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22', 3, '09:00', '18:00'),
  ('wh-maris-4',  '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22', 4, '09:00', '18:00'),
  ('wh-maris-5',  '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22', 5, '09:00', '18:00'),
  ('wh-edgars-1', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33', 1, '09:00', '18:00'),
  ('wh-edgars-2', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33', 2, '09:00', '18:00'),
  ('wh-edgars-3', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33', 3, '09:00', '18:00'),
  ('wh-edgars-4', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33', 4, '09:00', '18:00'),
  ('wh-edgars-5', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33', 5, '09:00', '18:00');

-- One sample holiday per specialist: 1 January of the coming year.
INSERT INTO Holiday (id, specialist_id, date, name) VALUES
  ('hol-janis',  '5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11', strftime('%Y', 'now', '+1 year') || '-01-01', 'New Year'),
  ('hol-maris',  '5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22', strftime('%Y', 'now', '+1 year') || '-01-01', 'New Year'),
  ('hol-edgars', '5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33', strftime('%Y', 'now', '+1 year') || '-01-01', 'New Year');
