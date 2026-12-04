-- Tournaments can run over several days.
ALTER TABLE tournaments RENAME COLUMN tournament_date TO start_date;
ALTER TABLE tournaments ADD COLUMN end_date DATE;
UPDATE tournaments SET end_date = start_date;
ALTER TABLE tournaments ALTER COLUMN end_date SET NOT NULL;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_dates
    CHECK (end_date >= start_date AND end_date <= start_date + 14);

-- Each event can be assigned to a day; ages are checked on that day.
-- The age rule is stored per event, so custom events (U11, 50+, ...) work like the standard ones:
--   min_age   = must be at least this old (Senior: 40)
--   under_age = must be younger than this (U13: 13, U17: 17)
ALTER TABLE events
    ADD COLUMN play_date DATE,
    ADD COLUMN custom    BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN min_age   INTEGER CHECK (min_age BETWEEN 1 AND 99),
    ADD COLUMN under_age INTEGER CHECK (under_age BETWEEN 2 AND 100),
    ADD CONSTRAINT events_age_rule CHECK (min_age IS NULL OR under_age IS NULL OR min_age < under_age);

UPDATE events SET min_age = 40 WHERE age_group = 'Senior';
UPDATE events SET under_age = 17 WHERE age_group = 'U17';
UPDATE events SET under_age = 13 WHERE age_group = 'U13';

-- Custom events are grouped under "Other" on the public site.
ALTER TABLE events DROP CONSTRAINT events_age_group_check;
ALTER TABLE events ADD CONSTRAINT events_age_group_check
    CHECK (age_group IN ('Open', 'Senior', 'U17', 'U13', 'Other'));
