-- Custom singles and doubles events may be open to both genders ("Both"): gender is then NULL.
-- Mixed doubles still has no gender. V1 required (discipline = 'Mixed') = (gender IS NULL); relax it.
DO $$
DECLARE c TEXT;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'events'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%gender IS NULL%'
    LOOP
        EXECUTE format('ALTER TABLE events DROP CONSTRAINT %I', c);
    END LOOP;
END $$;

ALTER TABLE events ADD CONSTRAINT events_mixed_has_no_gender CHECK (discipline <> 'Mixed' OR gender IS NULL);
