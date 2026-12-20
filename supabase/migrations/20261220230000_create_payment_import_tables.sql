CREATE TABLE IF NOT EXISTS public.payment_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  file_name text NOT NULL CHECK (length(trim(file_name)) > 0),
  row_count integer NOT NULL CHECK (row_count > 0),
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  import_id uuid NOT NULL REFERENCES public.payment_imports(id) ON DELETE CASCADE,
  driver_uuid text REFERENCES public.riders(driver_uuid)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  email text NOT NULL REFERENCES public.riders(driver_email)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  total_weekly_payment numeric NOT NULL CHECK (total_weekly_payment >= 0),
  payment_made numeric NOT NULL CHECK (payment_made >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_records_week_id_idx
  ON public.payment_records (week_id);
CREATE INDEX IF NOT EXISTS payment_records_import_id_idx
  ON public.payment_records (import_id);
CREATE INDEX IF NOT EXISTS payment_records_driver_uuid_idx
  ON public.payment_records (driver_uuid);
CREATE INDEX IF NOT EXISTS payment_records_email_idx
  ON public.payment_records (email);
CREATE INDEX IF NOT EXISTS payment_imports_week_id_idx
  ON public.payment_imports (week_id);

ALTER TABLE public.payment_imports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_imports TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage payment imports"
  ON public.payment_imports;
CREATE POLICY "Authenticated users can manage payment imports"
  ON public.payment_imports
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

NOTIFY pgrst, 'reload schema';
