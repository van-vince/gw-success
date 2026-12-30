-- Stores the remaining Google Sheet columns on performance_records.
-- Nullable because a sheet cell can be blank; the sync sends null for those.

ALTER TABLE public.performance_records
  ADD COLUMN IF NOT EXISTS trips_offered integer,
  ADD COLUMN IF NOT EXISTS trips_accepted integer,
  ADD COLUMN IF NOT EXISTS completion_rate numeric,
  ADD COLUMN IF NOT EXISTS co numeric;

NOTIFY pgrst, 'reload schema';
