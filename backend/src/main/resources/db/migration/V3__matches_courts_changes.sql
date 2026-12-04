ALTER TABLE tournaments ADD COLUMN court_count INTEGER NOT NULL DEFAULT 6 CHECK (court_count BETWEEN 1 AND 40);

CREATE TABLE matches (
    id           BIGSERIAL PRIMARY KEY,
    event_id     BIGINT  NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    code         TEXT    NOT NULL,
    stage        TEXT    NOT NULL CHECK (stage IN ('R1', 'A', 'B', 'C', 'D', 'RR')),
    round        INTEGER NOT NULL,
    position     INTEGER NOT NULL,
    side_a       BIGINT REFERENCES entries (id),
    side_b       BIGINT REFERENCES entries (id),
    source_a     TEXT,
    source_b     TEXT,
    manual_a     BOOLEAN NOT NULL DEFAULT false,
    manual_b     BOOLEAN NOT NULL DEFAULT false,
    games        JSONB,
    winner       TEXT CHECK (winner IN ('A', 'B')),
    walkover     BOOLEAN NOT NULL DEFAULT false,
    court        INTEGER,
    called_at    TIMESTAMPTZ,
    finished_at  TIMESTAMPTZ,
    needs_replay BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (event_id, code)
);
CREATE INDEX matches_event ON matches (event_id);

-- Every change the admin makes after a draw is locked (and corrections), with the reason.
CREATE TABLE change_log (
    id            BIGSERIAL PRIMARY KEY,
    tournament_id BIGINT      NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    what          TEXT        NOT NULL,
    why           TEXT        NOT NULL
);
CREATE INDEX change_log_tournament ON change_log (tournament_id, at DESC);
