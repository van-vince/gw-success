-- Replace the date-oriented incidence field with a numeric count for new
-- imports. Keep the legacy date column and historical values, but allow it to
-- be empty on newly inserted records.
ALTER TABLE public.incidence_records
  ALTER COLUMN incidence_recorded DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS number_of_incidence_recorded integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'incidence_records_number_of_incidence_recorded_nonnegative'
      AND conrelid = 'public.incidence_records'::regclass
  ) THEN
    ALTER TABLE public.incidence_records
      ADD CONSTRAINT incidence_records_number_of_incidence_recorded_nonnegative
      CHECK (number_of_incidence_recorded >= 0);
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
