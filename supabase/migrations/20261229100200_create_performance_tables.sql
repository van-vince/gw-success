-- Performance batches and records. Each batch is one upload or one Google Sheet
-- snapshot for a week; deleting a batch removes its records (cascade).
--
-- * performance_imports.source tells uploaded batches apart from batches
--   written by the sheet sync, so the Data feed can show and delete each batch.
-- * performance_records is unique per (week, driver), so a sheet edit updates
--   the existing row instead of adding a duplicate.
-- * At most one sheet batch exists per week; the sync reuses it.

CREATE TABLE IF NOT EXISTS public.performance_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  file_name text NOT NULL CHECK (length(trim(file_name)) > 0),
  row_count integer NOT NULL CHECK (row_count > 0),
  source text NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'google_sheet')),
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.performance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  import_id uuid NOT NULL REFERENCES public.performance_imports(id) ON DELETE CASCADE,
  driver_email text NOT NULL REFERENCES public.riders(driver_email)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  total_earnings numeric NOT NULL,
  earnings_per_hr numeric NOT NULL,
  cash_collected numeric NOT NULL,
  trips_per_hr numeric NOT NULL,
  hours_online numeric NOT NULL,
  hours_on_trip numeric NOT NULL,
  hours_on_job numeric NOT NULL,
  trips_taken integer NOT NULL,
  acceptance_rate numeric NOT NULL,
  cancellation_rate numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT performance_records_week_driver_unique UNIQUE (week_id, driver_email)
);

CREATE INDEX IF NOT EXISTS performance_imports_week_id_idx
  ON public.performance_imports (week_id);
CREATE INDEX IF NOT EXISTS performance_records_import_id_idx
  ON public.performance_records (import_id);

CREATE UNIQUE INDEX IF NOT EXISTS performance_imports_one_sheet_per_week_idx
  ON public.performance_imports (week_id)
  WHERE source = 'google_sheet';

ALTER TABLE public.performance_imports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.performance_imports TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage performance imports"
  ON public.performance_imports;
CREATE POLICY "Authenticated users can manage performance imports"
  ON public.performance_imports
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

ALTER TABLE public.performance_records ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.performance_records TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage performance records"
  ON public.performance_records;
CREATE POLICY "Authenticated users can manage performance records"
  ON public.performance_records
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
