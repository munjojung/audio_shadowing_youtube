BEGIN;
SELECT pg_advisory_xact_lock(hashtext('shadowing-daily-edit-lock-migration'));
-- The column-existence branch is the one-time migration guard. On a rerun,
-- the column already exists and no newly created editable rows are touched.
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'daily_content_history'
      AND column_name = 'edit_locked_at'
  ) THEN
    ALTER TABLE daily_content_history ADD COLUMN edit_locked_at TIMESTAMPTZ NULL DEFAULT CURRENT_TIMESTAMP;
    UPDATE daily_content_history SET edit_locked_at = now();
  END IF;
END
$migration$;
COMMIT;
