-- Rename rider contact fields for the driver upload format while preserving
-- existing records and the email uniqueness/normalization behavior.
DROP TRIGGER IF EXISTS normalize_rider_email_before_write ON public.riders;
DROP FUNCTION IF EXISTS public.normalize_rider_email();
DROP INDEX IF EXISTS public.riders_email_unique_idx;

ALTER TABLE public.riders
  RENAME COLUMN phone TO mobile;

ALTER TABLE public.riders
  RENAME COLUMN email TO driver_email;

ALTER TABLE public.riders
  ADD COLUMN driver_name text NOT NULL DEFAULT '';

UPDATE public.riders
SET driver_name = trim(
  concat_ws(
    ' ',
    nullif(trim(first_name), ''),
    nullif(trim(last_name), '')
  )
);

ALTER TABLE public.riders
  DROP COLUMN first_name,
  DROP COLUMN last_name;

CREATE UNIQUE INDEX riders_driver_email_unique_idx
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

CREATE TRIGGER normalize_rider_driver_email_before_write
BEFORE INSERT OR UPDATE OF driver_email ON public.riders
FOR EACH ROW
EXECUTE FUNCTION public.normalize_rider_driver_email();
