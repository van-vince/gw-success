-- Driver UUIDs are used as the stable link between quality records and riders.
-- Normalize existing values and refuse ambiguous UUIDs rather than linking data
-- to an arbitrary rider.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.riders
    WHERE driver_uuid IS NOT NULL AND length(trim(driver_uuid)) > 0
    GROUP BY lower(trim(driver_uuid))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Duplicate rider Driver UUIDs exist. Resolve them before applying this migration.';
  END IF;
END;
$$;

UPDATE public.riders
SET driver_uuid = NULLIF(lower(trim(driver_uuid)), '')
WHERE driver_uuid IS NOT NULL
  AND driver_uuid IS DISTINCT FROM NULLIF(lower(trim(driver_uuid)), '');

CREATE UNIQUE INDEX IF NOT EXISTS riders_driver_uuid_unique_idx
  ON public.riders (driver_uuid);

CREATE OR REPLACE FUNCTION public.normalize_rider_driver_uuid()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.driver_uuid := NULLIF(lower(trim(NEW.driver_uuid)), '');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_rider_driver_uuid_before_write ON public.riders;
CREATE TRIGGER normalize_rider_driver_uuid_before_write
BEFORE INSERT OR UPDATE OF driver_uuid ON public.riders
FOR EACH ROW
EXECUTE FUNCTION public.normalize_rider_driver_uuid();

CREATE TABLE IF NOT EXISTS public.driver_quality_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  file_name text NOT NULL CHECK (length(trim(file_name)) > 0),
  row_count integer NOT NULL CHECK (row_count > 0),
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.driver_quality_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  import_id uuid NOT NULL REFERENCES public.driver_quality_imports(id)
    ON DELETE CASCADE,
  driver_uuid text NOT NULL REFERENCES public.riders(driver_uuid)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  acceptance_rate numeric NOT NULL
    CHECK (acceptance_rate >= 0 AND acceptance_rate <= 100),
  trips_accepted integer NOT NULL CHECK (trips_accepted >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT driver_quality_records_import_driver_unique
    UNIQUE (import_id, driver_uuid)
);

CREATE INDEX IF NOT EXISTS driver_quality_records_week_id_idx
  ON public.driver_quality_records (week_id);
CREATE INDEX IF NOT EXISTS driver_quality_records_import_id_idx
  ON public.driver_quality_records (import_id);
CREATE INDEX IF NOT EXISTS driver_quality_records_driver_uuid_idx
  ON public.driver_quality_records (driver_uuid);
CREATE INDEX IF NOT EXISTS driver_quality_imports_week_id_idx
  ON public.driver_quality_imports (week_id);

ALTER TABLE public.driver_quality_imports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.driver_quality_imports TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage driver quality imports"
  ON public.driver_quality_imports;
CREATE POLICY "Authenticated users can manage driver quality imports"
  ON public.driver_quality_imports
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.driver_quality_records ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.driver_quality_records TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage driver quality records"
  ON public.driver_quality_records;
CREATE POLICY "Authenticated users can manage driver quality records"
  ON public.driver_quality_records
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
