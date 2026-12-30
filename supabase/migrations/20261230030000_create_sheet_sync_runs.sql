-- Log of Google Sheet sync runs, shown on the Data feed page.
--
-- Written by the sheet-sync Edge Function (service role) for every sync request,
-- and by the Apps Script when a tab fails before it is sent (for example a
-- missing column). Rows older than 14 days are removed by the function.

CREATE TABLE IF NOT EXISTS public.sheet_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  dataset text NOT NULL CHECK (dataset IN ('riders', 'performance', 'payments', 'incidents')),
  file_name text NOT NULL DEFAULT 'Google Sheet',
  upload_date date,
  status text NOT NULL CHECK (status IN ('success', 'error')),
  message text NOT NULL DEFAULT '',
  rows_received integer NOT NULL DEFAULT 0 CHECK (rows_received >= 0),
  rows_saved integer NOT NULL DEFAULT 0 CHECK (rows_saved >= 0),
  rows_removed integer NOT NULL DEFAULT 0 CHECK (rows_removed >= 0)
);

CREATE INDEX IF NOT EXISTS sheet_sync_runs_created_at_idx
  ON public.sheet_sync_runs (created_at DESC);

ALTER TABLE public.sheet_sync_runs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON public.sheet_sync_runs TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can read sheet sync runs"
  ON public.sheet_sync_runs;
CREATE POLICY "Authenticated users can read sheet sync runs"
  ON public.sheet_sync_runs
  FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS "Authenticated users can delete sheet sync runs"
  ON public.sheet_sync_runs;
CREATE POLICY "Authenticated users can delete sheet sync runs"
  ON public.sheet_sync_runs
  FOR DELETE TO authenticated
  USING (true);

NOTIFY pgrst, 'reload schema';
