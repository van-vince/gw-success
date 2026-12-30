-- The sheet's Trips Offered and Trips Accepted can contain decimals, so they
-- are stored as numeric instead of integer.

ALTER TABLE public.performance_records
  ALTER COLUMN trips_offered TYPE numeric,
  ALTER COLUMN trips_accepted TYPE numeric;

NOTIFY pgrst, 'reload schema';
