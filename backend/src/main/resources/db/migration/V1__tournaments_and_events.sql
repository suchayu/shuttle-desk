CREATE TABLE tournaments (
    id              BIGSERIAL PRIMARY KEY,
    name            TEXT        NOT NULL CHECK (length(trim(name)) > 0),
    tournament_date DATE        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The 20 events of a tournament are created together with it (see EventCatalog).
CREATE TABLE events (
    id            BIGSERIAL PRIMARY KEY,
    tournament_id BIGINT  NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    code          TEXT    NOT NULL,
    name          TEXT    NOT NULL,
    age_group     TEXT    NOT NULL CHECK (age_group IN ('Open', 'Senior', 'U17', 'U13')),
    discipline    TEXT    NOT NULL CHECK (discipline IN ('Singles', 'Doubles', 'Mixed')),
    gender        TEXT             CHECK (gender IN ('Male', 'Female')),
    max_entries   INTEGER NOT NULL CHECK (max_entries > 0),
    UNIQUE (tournament_id, code),
    -- Mixed doubles has no gender; every other event has one.
    CHECK ((discipline = 'Mixed') = (gender IS NULL))
);
