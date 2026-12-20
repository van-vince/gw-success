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
