-- The single fictional campus became two real ones. Old zone names no longer exist, so those
-- characters start again at the campus plaza. The previous release treats the new names the same
-- way, which keeps a rollback safe.
ALTER TABLE characters ALTER COLUMN zone SET DEFAULT 'kennesaw';
UPDATE characters SET zone = 'kennesaw', x = NULL, y = NULL, z = NULL, facing = 0
WHERE zone NOT LIKE 'kennesaw%' AND zone NOT LIKE 'marietta%';
