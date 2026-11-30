-- DEMO-10: two confirmed bookings for the same specialist must not overlap
-- in time. SQLite has no exclusion constraint, so this is a BEFORE INSERT
-- trigger. A booking ending exactly when another starts is not an overlap;
-- only confirmed bookings block a slot, so cancelling one releases it.
CREATE TRIGGER booking_no_overlapping_confirmed
BEFORE INSERT ON Booking
FOR EACH ROW
WHEN NEW.status = 'confirmed'
  AND EXISTS (
    SELECT 1
    FROM Booking AS existing
    WHERE existing.specialist_id = NEW.specialist_id
      AND existing.status = 'confirmed'
      AND existing.starts_at < NEW.ends_at
      AND existing.ends_at > NEW.starts_at
  )
BEGIN
  SELECT RAISE(ABORT, 'Overlapping confirmed booking for this specialist');
END;

-- The same rule on UPDATE: rescheduling a confirmed booking into an
-- occupied slot, or confirming a booking over an occupied slot, is rejected.
-- The row being updated is excluded, so re-confirming a cancelled booking
-- in its own (now free) slot stays allowed.
CREATE TRIGGER booking_no_overlapping_confirmed_update
BEFORE UPDATE ON Booking
FOR EACH ROW
WHEN NEW.status = 'confirmed'
  AND EXISTS (
    SELECT 1
    FROM Booking AS existing
    WHERE existing.specialist_id = NEW.specialist_id
      AND existing.status = 'confirmed'
      AND existing.id <> NEW.id
      AND existing.starts_at < NEW.ends_at
      AND existing.ends_at > NEW.starts_at
  )
BEGIN
  SELECT RAISE(ABORT, 'Overlapping confirmed booking for this specialist');
END;
