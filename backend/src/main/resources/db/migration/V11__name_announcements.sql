-- Spoken court calls on the venue court screen (CLAUDE.md "Announcements").
ALTER TABLE tournaments
    ADD COLUMN speak_calls        BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN speak_clubs        BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN speak_twice        BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN speak_chime        TEXT    NOT NULL DEFAULT 'tring'
        CHECK (speak_chime IN ('tring', 'dingdong', 'airport', 'none')),
    -- Voice recordings stay off until an admin confirms they checked the local rules on recording voices.
    ADD COLUMN recordings_allowed BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN recordings_ack_by  TEXT,
    ADD COLUMN recordings_ack_at  TIMESTAMPTZ;

-- How each player's name is announced. Keyed by the player's stable name key (players.player_key), so it
-- survives re-importing the CSV; deleting the tournament deletes it.
CREATE TABLE name_pronunciations (
    tournament_id BIGINT      NOT NULL REFERENCES tournaments (id) ON DELETE CASCADE,
    player_key    TEXT        NOT NULL,
    mode          TEXT        NOT NULL DEFAULT 'voice' CHECK (mode IN ('voice', 'recording', 'none')),
    -- Sound-alike spelling for the computer voice ("shi-VAWN WIN"); from the desk or the CSV.
    say_as        TEXT        NOT NULL DEFAULT '' CHECK (length(say_as) <= 200),
    -- A short recording of the name (at most 200 KB), with who agreed to it. Deleted after the tournament.
    audio         BYTEA       CHECK (audio IS NULL OR octet_length(audio) <= 204800),
    audio_type    TEXT,
    consent_by    TEXT,
    consent_role  TEXT        CHECK (consent_role IN ('self', 'guardian')),
    recorded_at   TIMESTAMPTZ,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tournament_id, player_key),
    CHECK (audio IS NULL OR (audio_type IS NOT NULL AND consent_by IS NOT NULL AND consent_role IS NOT NULL))
);
