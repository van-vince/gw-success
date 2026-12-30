-- Weeks are created by hand from the Data feed page. A sheet upload finds its
-- week by date, so weeks must never overlap: each date belongs to one week.
CREATE TABLE IF NOT EXISTS public.weeks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_number text NOT NULL UNIQUE CHECK (length(trim(week_number)) > 0),
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT weeks_date_range_valid CHECK (end_date >= start_date)
);

ALTER TABLE public.weeks ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.weeks TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can manage weeks" ON public.weeks;
CREATE POLICY "Authenticated users can manage weeks"
  ON public.weeks
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.set_weeks_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_weeks_updated_at_before_update ON public.weeks;
CREATE TRIGGER set_weeks_updated_at_before_update
BEFORE UPDATE ON public.weeks
FOR EACH ROW
EXECUTE FUNCTION public.set_weeks_updated_at();

CREATE OR REPLACE FUNCTION public.prevent_overlapping_weeks()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.weeks
    WHERE id <> NEW.id
      AND start_date <= NEW.end_date
      AND end_date >= NEW.start_date
  ) THEN
    RAISE EXCEPTION 'Week % overlaps an existing week.', NEW.week_number
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_overlapping_weeks_before_write ON public.weeks;
CREATE TRIGGER prevent_overlapping_weeks_before_write
BEFORE INSERT OR UPDATE OF start_date, end_date ON public.weeks
FOR EACH ROW
EXECUTE FUNCTION public.prevent_overlapping_weeks();

NOTIFY pgrst, 'reload schema';
