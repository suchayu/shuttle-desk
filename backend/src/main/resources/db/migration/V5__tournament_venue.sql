-- Shown on the public website next to the date.
ALTER TABLE tournaments ADD COLUMN venue TEXT NOT NULL DEFAULT '';
