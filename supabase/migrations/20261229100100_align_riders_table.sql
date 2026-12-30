-- Shapes riders for driver uploads and the Google Sheet sync: driver_email is the
-- key used by performance records, driver_name/mobile/driver_uuid are contact
-- details. Works on a fresh database and on one that still has the earlier columns.

DROP TRIGGER IF EXISTS normalize_rider_email_before_write ON public.riders;
DROP FUNCTION IF EXISTS public.normalize_rider_email();
DROP INDEX IF EXISTS public.riders_email_unique_idx;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'riders' AND column_name = 'phone'
  ) THEN
    ALTER TABLE public.riders RENAME COLUMN phone TO mobile;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'riders' AND column_name = 'email'
  ) THEN
    ALTER TABLE public.riders RENAME COLUMN email TO driver_email;
  END IF;
END;
$$;

ALTER TABLE public.riders
  ADD COLUMN IF NOT EXISTS mobile text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS driver_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS driver_uuid text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Fold first/last name into driver_name before dropping them.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'riders' AND column_name = 'first_name'
  ) THEN
    UPDATE public.riders
    SET driver_name = trim(concat_ws(' ', nullif(trim(first_name), ''), nullif(trim(last_name), '')))
    WHERE driver_name = '';
    ALTER TABLE public.riders DROP COLUMN first_name, DROP COLUMN last_name;
  END IF;
END;
$$;

-- Duplicate emails must be resolved by hand, not dropped silently.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.riders
    GROUP BY lower(trim(driver_email))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate rider emails exist. Resolve them before applying this migration.';
  END IF;
END;
$$;

UPDATE public.riders
SET driver_email = lower(trim(driver_email))
WHERE driver_email <> lower(trim(driver_email));

CREATE UNIQUE INDEX IF NOT EXISTS riders_driver_email_unique_idx
  ON public.riders (driver_email);

CREATE OR REPLACE FUNCTION public.normalize_rider_driver_email()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.driver_email IS NOT NULL THEN
    NEW.driver_email := lower(trim(NEW.driver_email));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_rider_driver_email_before_write ON public.riders;
CREATE TRIGGER normalize_rider_driver_email_before_write
BEFORE INSERT OR UPDATE OF driver_email ON public.riders
FOR EACH ROW
EXECUTE FUNCTION public.normalize_rider_driver_email();

NOTIFY pgrst, 'reload schema';
