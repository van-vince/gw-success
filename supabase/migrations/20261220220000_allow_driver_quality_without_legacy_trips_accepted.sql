-- The expanded importer uses trips_completed and trips_rejected instead of
-- the legacy trips_accepted field. Preserve old values, but allow new rows to
-- omit this deprecated column.
ALTER TABLE public.driver_quality_records
  ALTER COLUMN trips_accepted DROP NOT NULL;

NOTIFY pgrst, 'reload schema';
