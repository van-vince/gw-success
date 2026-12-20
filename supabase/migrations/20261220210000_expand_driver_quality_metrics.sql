-- Add the weekly metrics captured by the expanded driver-quality workbook.
-- These remain nullable for existing records, which did not contain these fields;
-- new imports validate and provide every metric in the application.
ALTER TABLE public.driver_quality_records
  ADD COLUMN IF NOT EXISTS trips_completed integer,
  ADD COLUMN IF NOT EXISTS cancellation_rate numeric,
  ADD COLUMN IF NOT EXISTS completion_rate numeric,
  ADD COLUMN IF NOT EXISTS trips_rejected integer,
  ADD COLUMN IF NOT EXISTS trips_cancelled integer,
  ADD COLUMN IF NOT EXISTS trips_cancelled_driver_at_fault integer,
  ADD COLUMN IF NOT EXISTS trips_failed integer,
  ADD COLUMN IF NOT EXISTS total_trips_assignments integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'driver_quality_records_cancellation_rate_range'
      AND conrelid = 'public.driver_quality_records'::regclass
  ) THEN
    ALTER TABLE public.driver_quality_records
      ADD CONSTRAINT driver_quality_records_cancellation_rate_range
      CHECK (cancellation_rate >= 0 AND cancellation_rate <= 100);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'driver_quality_records_completion_rate_range'
      AND conrelid = 'public.driver_quality_records'::regclass
  ) THEN
    ALTER TABLE public.driver_quality_records
      ADD CONSTRAINT driver_quality_records_completion_rate_range
      CHECK (completion_rate >= 0 AND completion_rate <= 100);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'driver_quality_records_trips_completed_nonnegative'
      AND conrelid = 'public.driver_quality_records'::regclass
  ) THEN
    ALTER TABLE public.driver_quality_records
      ADD CONSTRAINT driver_quality_records_trips_completed_nonnegative
      CHECK (trips_completed >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'driver_quality_records_trips_rejected_nonnegative'
      AND conrelid = 'public.driver_quality_records'::regclass
  ) THEN
    ALTER TABLE public.driver_quality_records
      ADD CONSTRAINT driver_quality_records_trips_rejected_nonnegative
      CHECK (trips_rejected >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'driver_quality_records_trips_cancelled_nonnegative'
      AND conrelid = 'public.driver_quality_records'::regclass
  ) THEN
    ALTER TABLE public.driver_quality_records
      ADD CONSTRAINT driver_quality_records_trips_cancelled_nonnegative
      CHECK (trips_cancelled >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'driver_quality_records_driver_fault_cancelled_nonnegative'
      AND conrelid = 'public.driver_quality_records'::regclass
  ) THEN
    ALTER TABLE public.driver_quality_records
      ADD CONSTRAINT driver_quality_records_driver_fault_cancelled_nonnegative
      CHECK (trips_cancelled_driver_at_fault >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'driver_quality_records_trips_failed_nonnegative'
      AND conrelid = 'public.driver_quality_records'::regclass
  ) THEN
    ALTER TABLE public.driver_quality_records
      ADD CONSTRAINT driver_quality_records_trips_failed_nonnegative
      CHECK (trips_failed >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'driver_quality_records_total_assignments_nonnegative'
      AND conrelid = 'public.driver_quality_records'::regclass
  ) THEN
    ALTER TABLE public.driver_quality_records
      ADD CONSTRAINT driver_quality_records_total_assignments_nonnegative
      CHECK (total_trips_assignments >= 0);
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
