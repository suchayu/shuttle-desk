-- Every event has a scoring format for flights (8+ entries) and one for a round robin (fewer than 8);
-- the one used depends on how many entries the event has when the draw is locked.

-- Flights: best of 3 to 21 (win by 2, max 30); U13 and U17 events to 15 (win by 2, max 21).
ALTER TABLE events
    ADD COLUMN fl_games     INTEGER NOT NULL DEFAULT 3 CHECK (fl_games IN (1, 3)),
    ADD COLUMN fl_points    INTEGER NOT NULL DEFAULT 21 CHECK (fl_points BETWEEN 5 AND 50),
    ADD COLUMN fl_extension BOOLEAN NOT NULL DEFAULT true;

-- Junior events (under 17 or younger) default to 15 points, unless their flights are already being played.
UPDATE events SET fl_points = 15
WHERE under_age IS NOT NULL AND under_age <= 17
  AND NOT (draw_locked_at IS NOT NULL AND format = 'Flights');

-- Round robins: 1 game to 30, no extension (first to 30 wins).
ALTER TABLE events
    ALTER COLUMN rr_games SET DEFAULT 1,
    ALTER COLUMN rr_points SET DEFAULT 30,
    ALTER COLUMN rr_extension SET DEFAULT false;

-- Events whose round robin has not started keep the old default only if the admin changed nothing.
UPDATE events SET rr_games = 1, rr_points = 30, rr_extension = false
WHERE rr_games = 3 AND rr_points = 21 AND rr_extension = true
  AND NOT (draw_locked_at IS NOT NULL AND format = 'RoundRobin');
