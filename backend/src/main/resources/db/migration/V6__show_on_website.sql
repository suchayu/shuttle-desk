-- Tournaments switched on here appear in the public website's tournament picker.
ALTER TABLE tournaments ADD COLUMN show_on_website BOOLEAN NOT NULL DEFAULT false;

-- Keep showing the tournament that was being published before this change.
UPDATE tournaments SET show_on_website = true
WHERE id::text = (SELECT value FROM settings WHERE key = 'published_tournament');

DELETE FROM settings WHERE key = 'published_tournament';
