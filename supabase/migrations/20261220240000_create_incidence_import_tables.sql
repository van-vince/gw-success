CREATE TABLE IF NOT EXISTS public.incidence_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  file_name text NOT NULL CHECK (length(trim(file_name)) > 0),
  row_count integer NOT NULL CHECK (row_count > 0),
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.incidence_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  import_id uuid NOT NULL REFERENCES public.incidence_imports(id) ON DELETE CASCADE,
  driver_uuid text REFERENCES public.riders(driver_uuid)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  email text REFERENCES public.riders(driver_email)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  incidence_recorded date NOT NULL,
  type_of_incidence text NOT NULL
    CHECK (length(trim(type_of_incidence)) > 0),
  issue_description text NOT NULL
    CHECK (length(trim(issue_description)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incidence_records_rider_identity_required
    CHECK (driver_uuid IS NOT NULL OR email IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS incidence_records_week_id_idx
  ON public.incidence_records (week_id);
CREATE INDEX IF NOT EXISTS incidence_records_import_id_idx
  ON public.incidence_records (import_id);
CREATE INDEX IF NOT EXISTS incidence_records_driver_uuid_idx
  ON public.incidence_records (driver_uuid);
CREATE INDEX IF NOT EXISTS incidence_records_email_idx
  ON public.incidence_records (email);
CREATE INDEX IF NOT EXISTS incidence_imports_week_id_idx
  ON public.incidence_imports (week_id);

ALTER TABLE public.incidence_imports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.incidence_imports TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage incidence imports"
  ON public.incidence_imports;
CREATE POLICY "Authenticated users can manage incidence imports"
  ON public.incidence_imports
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.incidence_records ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.incidence_records TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage incidence records"
  ON public.incidence_records;
CREATE POLICY "Authenticated users can manage incidence records"
  ON public.incidence_records
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
