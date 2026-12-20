CREATE TABLE IF NOT EXISTS public.performance_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id uuid NOT NULL REFERENCES public.weeks(id) ON DELETE RESTRICT,
  file_name text NOT NULL CHECK (length(trim(file_name)) > 0),
  row_count integer NOT NULL CHECK (row_count > 0),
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
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.performance_records
  ADD COLUMN IF NOT EXISTS week_id uuid,
  ADD COLUMN IF NOT EXISTS import_id uuid;

DO $$
DECLARE
  legacy_week record;
  legacy_import_id uuid;
BEGIN
  -- Preserve existing import groups if the earlier uploads table is still present.
  IF to_regclass('public.performance_uploads') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'performance_uploads'
         AND column_name = 'week_id'
     ) THEN
    INSERT INTO public.performance_imports
      (id, week_id, file_name, row_count, imported_at)
    SELECT id, week_id, file_name, GREATEST(row_count, 1), uploaded_at
    FROM public.performance_uploads
    ON CONFLICT (id) DO NOTHING;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'performance_records'
        AND column_name = 'upload_id'
    ) THEN
      UPDATE public.performance_records AS performance
      SET week_id = COALESCE(performance.week_id, upload.week_id),
          import_id = COALESCE(performance.import_id, upload.id)
      FROM public.performance_uploads AS upload
      WHERE upload.id = performance.upload_id;
    END IF;
  END IF;

  -- Group any existing week-linked rows without import metadata into one
  -- clearly named legacy import per week, so they remain removable later.
  FOR legacy_week IN
    SELECT week_id, count(*)::integer AS row_count, min(created_at) AS imported_at
    FROM public.performance_records
    WHERE import_id IS NULL AND week_id IS NOT NULL
    GROUP BY week_id
  LOOP
    legacy_import_id := gen_random_uuid();
    INSERT INTO public.performance_imports
      (id, week_id, file_name, row_count, imported_at)
    VALUES (
      legacy_import_id,
      legacy_week.week_id,
      'Previously imported performance data',
      legacy_week.row_count,
      COALESCE(legacy_week.imported_at, now())
    );

    UPDATE public.performance_records
    SET import_id = legacy_import_id
    WHERE import_id IS NULL AND week_id = legacy_week.week_id;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM public.performance_records
    WHERE week_id IS NULL OR import_id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Performance records could not be linked to a week and import. Resolve legacy rows before applying this migration.';
  END IF;
END;
$$;

ALTER TABLE public.performance_records
  ALTER COLUMN week_id SET NOT NULL,
  ALTER COLUMN import_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'performance_records_week_id_fkey'
      AND conrelid = 'public.performance_records'::regclass
  ) THEN
    ALTER TABLE public.performance_records
      ADD CONSTRAINT performance_records_week_id_fkey
      FOREIGN KEY (week_id) REFERENCES public.weeks(id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'performance_records_import_id_fkey'
      AND conrelid = 'public.performance_records'::regclass
  ) THEN
    ALTER TABLE public.performance_records
      ADD CONSTRAINT performance_records_import_id_fkey
      FOREIGN KEY (import_id) REFERENCES public.performance_imports(id)
      ON DELETE CASCADE;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS performance_records_week_id_idx
  ON public.performance_records (week_id);
CREATE INDEX IF NOT EXISTS performance_records_import_id_idx
  ON public.performance_records (import_id);
CREATE INDEX IF NOT EXISTS performance_imports_week_id_idx
  ON public.performance_imports (week_id);

-- Remove the earlier upload linkage and its unused Storage policies/table.
DROP INDEX IF EXISTS public.performance_records_upload_id_idx;
DROP INDEX IF EXISTS public.performance_records_upload_driver_email_unique_idx;
ALTER TABLE public.performance_records
  DROP COLUMN IF EXISTS upload_id;
DROP TABLE IF EXISTS public.performance_uploads CASCADE;

DROP POLICY IF EXISTS "Authenticated users can view performance files"
  ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload performance files"
  ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete performance files"
  ON storage.objects;

ALTER TABLE public.performance_imports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.performance_imports TO authenticated;
DROP POLICY IF EXISTS "Authenticated users can manage performance imports"
  ON public.performance_imports;
CREATE POLICY "Authenticated users can manage performance imports"
  ON public.performance_imports
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

-- Keep records writable for the authenticated import and cleanup actions.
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
