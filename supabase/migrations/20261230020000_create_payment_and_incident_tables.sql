-- Payments and incidents from the Google Sheet, stored per week.
--
-- * sheet_imports holds one batch per week and dataset (payments or incidents),
--   written by the sheet sync. Deleting a batch removes its rows (cascade).
-- * The sheet has no unique key for these rows: a driver can have several
--   payment lines or incidents. Each sync therefore replaces the whole batch
--   for its week, so edits and deletions in the sheet flow through.

CREATE TABLE IF NOT EXISTS public.sheet_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  dataset text NOT NULL CHECK (dataset IN ('payments', 'incidents')),
  file_name text NOT NULL CHECK (length(trim(file_name)) > 0),
  row_count integer NOT NULL CHECK (row_count > 0),
  imported_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sheet_imports_week_dataset_unique UNIQUE (week_id, dataset)
);

CREATE TABLE IF NOT EXISTS public.payment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  import_id uuid NOT NULL REFERENCES public.sheet_imports(id) ON DELETE CASCADE,
  driver_email text NOT NULL REFERENCES public.riders(driver_email)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  weekly_dept numeric NOT NULL,
  total_dept numeric NOT NULL,
  weekly_payment numeric NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.incident_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  import_id uuid NOT NULL REFERENCES public.sheet_imports(id) ON DELETE CASCADE,
  driver_email text NOT NULL REFERENCES public.riders(driver_email)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  incident_category text NOT NULL CHECK (length(trim(incident_category)) > 0),
  detail_account text,
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sheet_imports_week_id_idx
  ON public.sheet_imports (week_id);
CREATE INDEX IF NOT EXISTS payment_records_import_id_idx
  ON public.payment_records (import_id);
CREATE INDEX IF NOT EXISTS payment_records_week_driver_idx
  ON public.payment_records (week_id, driver_email);
CREATE INDEX IF NOT EXISTS incident_records_import_id_idx
  ON public.incident_records (import_id);
CREATE INDEX IF NOT EXISTS incident_records_week_driver_idx
  ON public.incident_records (week_id, driver_email);

ALTER TABLE public.sheet_imports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sheet_imports TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage sheet imports"
  ON public.sheet_imports;
CREATE POLICY "Authenticated users can manage sheet imports"
  ON public.sheet_imports
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_records TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage payment records"
  ON public.payment_records;
CREATE POLICY "Authenticated users can manage payment records"
  ON public.payment_records
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.incident_records ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.incident_records TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage incident records"
  ON public.incident_records;
CREATE POLICY "Authenticated users can manage incident records"
  ON public.incident_records
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
