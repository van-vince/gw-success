-- Add the external driver UUID to rider records.
ALTER TABLE public.riders
  ADD COLUMN IF NOT EXISTS driver_uuid text;
