-- Raw rows from the last CSV import. Personal data: stays on the laptop, never published.
CREATE TABLE registrations (
    id            BIGSERIAL PRIMARY KEY,
    tournament_id BIGINT  NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    row_no        INTEGER NOT NULL,
    data          JSONB   NOT NULL
);
CREATE INDEX registrations_tournament ON registrations (tournament_id);

-- Summary of the last import of each tournament.
CREATE TABLE imports (
    tournament_id   BIGINT PRIMARY KEY REFERENCES tournaments (id) ON DELETE CASCADE,
    file_name       TEXT        NOT NULL,
    imported_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    registrations   INTEGER     NOT NULL,
    blank_rows      INTEGER     NOT NULL,
    unknown_columns JSONB       NOT NULL DEFAULT '[]',
    bad_rows        JSONB       NOT NULL DEFAULT '[]'
);

-- Admin decisions on import problems, keyed by stable issue keys so they survive re-imports.
CREATE TABLE import_fixes (
    tournament_id BIGINT      NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    issue_key     TEXT        NOT NULL,
    action        TEXT        NOT NULL,
    decided_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tournament_id, issue_key)
);

CREATE TABLE players (
    id            BIGSERIAL PRIMARY KEY,
    tournament_id BIGINT  NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    player_key    TEXT    NOT NULL,
    first_name    TEXT    NOT NULL,
    last_name     TEXT    NOT NULL,
    email         TEXT    NOT NULL DEFAULT '',
    phone         TEXT    NOT NULL DEFAULT '',
    dob           DATE,
    gender        TEXT CHECK (gender IN ('Male', 'Female')),
    club_raw      TEXT    NOT NULL DEFAULT '',
    club_code     TEXT    NOT NULL,
    level_points  INTEGER NOT NULL CHECK (level_points BETWEEN 1 AND 8),
    submitted_at  TIMESTAMP,
    UNIQUE (tournament_id, player_key)
);

CREATE TABLE entries (
    id             BIGSERIAL PRIMARY KEY,
    event_id       BIGINT  NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    entry_key      TEXT    NOT NULL,
    player1_id     BIGINT  NOT NULL REFERENCES players (id),
    player2_id     BIGINT REFERENCES players (id),
    partner_name   TEXT,
    partner_status TEXT    NOT NULL CHECK (partner_status IN ('Singles', 'Registered', 'Unregistered', 'Requested')),
    team_level     INTEGER NOT NULL,
    registered_at  TIMESTAMP,
    reg_order      INTEGER NOT NULL,
    hidden         BOOLEAN NOT NULL DEFAULT false,
    withdrawn      BOOLEAN NOT NULL DEFAULT false,
    seed           INTEGER,
    bye            BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (event_id, entry_key)
);
CREATE INDEX entries_event ON entries (event_id);

-- Draw and round-robin scoring settings per event.
ALTER TABLE events
    ADD COLUMN draw_locked_at TIMESTAMPTZ,
    ADD COLUMN format         TEXT CHECK (format IN ('Flights', 'RoundRobin')),
    ADD COLUMN rr_games       INTEGER NOT NULL DEFAULT 3 CHECK (rr_games IN (1, 3)),
    ADD COLUMN rr_points      INTEGER NOT NULL DEFAULT 21 CHECK (rr_points BETWEEN 5 AND 50),
    ADD COLUMN rr_extension   BOOLEAN NOT NULL DEFAULT true;
