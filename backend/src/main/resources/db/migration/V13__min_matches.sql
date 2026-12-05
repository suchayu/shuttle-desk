-- Minimum matches promised per entry (flights only; admin hint, never published). NULL = off.
ALTER TABLE tournaments ADD COLUMN min_matches INT CHECK (min_matches BETWEEN 1 AND 10);
