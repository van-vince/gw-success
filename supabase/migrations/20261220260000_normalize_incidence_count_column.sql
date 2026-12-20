-- Align the incidence count column name with the current importer and reports.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'incidence_records'
      AND column_name = 'number_of_incidence_recorded'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'incidence_records'
      AND column_name = 'number_of_incidences'
  ) THEN
    ALTER TABLE public.incidence_records
      RENAME COLUMN number_of_incidence_recorded TO number_of_incidences;
  END IF;
END;
$$;

ALTER TABLE public.incidence_records
  ADD COLUMN IF NOT EXISTS number_of_incidences integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'incidence_records_number_of_incidences_nonnegative'
      AND conrelid = 'public.incidence_records'::regclass
  ) THEN
    ALTER TABLE public.incidence_records
      ADD CONSTRAINT incidence_records_number_of_incidences_nonnegative
      CHECK (number_of_incidences >= 0);
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
