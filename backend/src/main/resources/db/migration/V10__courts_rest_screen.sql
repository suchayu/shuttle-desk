-- Rest time between a player's matches (minutes), and how long the venue court screen shows a new call.
ALTER TABLE tournaments
    ADD COLUMN rest_adult_minutes  INTEGER NOT NULL DEFAULT 10 CHECK (rest_adult_minutes BETWEEN 0 AND 120),
    ADD COLUMN rest_junior_minutes INTEGER NOT NULL DEFAULT 20 CHECK (rest_junior_minutes BETWEEN 0 AND 120),
    ADD COLUMN announce_seconds    INTEGER NOT NULL DEFAULT 30 CHECK (announce_seconds BETWEEN 5 AND 300);

-- Courts marked "Not in action" (e.g. a broken net): no match can be called to them.
CREATE TABLE courts_off (
    tournament_id BIGINT  NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    court         INTEGER NOT NULL CHECK (court BETWEEN 1 AND 40),
    PRIMARY KEY (tournament_id, court)
);

-- The admin's adjustment of a player's rest: ready earlier ("Ready now") or later ("+10 min").
-- Only applies while set_at is after the player's last finished match.
CREATE TABLE rest_overrides (
    tournament_id BIGINT      NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    player_id     BIGINT      NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    ready_at      TIMESTAMPTZ NOT NULL,
    set_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tournament_id, player_id)
);
