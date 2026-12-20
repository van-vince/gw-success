CREATE TABLE IF NOT EXISTS public.riders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.riders ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.riders TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can manage riders" ON public.riders;
CREATE POLICY "Authenticated users can manage riders"
  ON public.riders
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

  -- Normalize existing emails and enforce case-insensitive uniqueness for riders.
-- This migration stops with an error if existing rows contain duplicate emails,
-- so those records can be reviewed rather than silently removed.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.riders
    WHERE email IS NOT NULL
    GROUP BY lower(trim(email))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate rider emails exist. Resolve them before applying this migration.';
  END IF;
END;
$$;

UPDATE public.riders
SET email = lower(trim(email))
WHERE email IS NOT NULL
  AND email <> lower(trim(email));

CREATE UNIQUE INDEX IF NOT EXISTS riders_email_unique_idx
  ON public.riders (email);

CREATE OR REPLACE FUNCTION public.normalize_rider_email()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.email IS NOT NULL THEN
    NEW.email := lower(trim(NEW.email));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_rider_email_before_write ON public.riders;

CREATE TRIGGER normalize_rider_email_before_write
BEFORE INSERT OR UPDATE OF email ON public.riders
FOR EACH ROW
EXECUTE FUNCTION public.normalize_rider_email();


  