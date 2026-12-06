-- How losers move between flights. 'fixed': each place is filled from its source ("Loser of A2-1"), byes
-- leave byes (draws locked before this change). 'real_wins': as in the Excel generic brackets, byes don't
-- count as wins; a loser drops by real wins (A: 0 -> C, 1 -> B; C: 0 -> D) and places nobody comes to stay
-- empty for the admin (no automatic byes). Set when a draw is locked.
ALTER TABLE events
    ADD COLUMN routing TEXT NOT NULL DEFAULT 'fixed' CHECK (routing IN ('fixed', 'real_wins'));

-- The admin moved a player away and left the place empty (no bye): only together with manual_a / manual_b.
ALTER TABLE matches
    ADD COLUMN open_a BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN open_b BOOLEAN NOT NULL DEFAULT false;
