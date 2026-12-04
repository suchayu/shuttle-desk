-- Who was in a place before the admin replaced them from the wait list, so the replacement can be undone
-- ("Put the original player back") while the match has not been played.
ALTER TABLE matches
    ADD COLUMN replaced_a BIGINT REFERENCES entries (id) ON DELETE SET NULL,
    ADD COLUMN replaced_b BIGINT REFERENCES entries (id) ON DELETE SET NULL;
