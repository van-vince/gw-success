-- Application profiles mirror Supabase Auth users. Newly invited users receive
-- the least-privilege role by default; existing accounts are backfilled likewise.
CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_role_allowed'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_role_allowed CHECK (role IN ('admin', 'user'));
  END IF;
END;
$$;

INSERT INTO public.users (id, email, role)
SELECT id, email, 'user'
FROM auth.users
ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;

CREATE OR REPLACE FUNCTION public.is_app_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;
REVOKE ALL ON FUNCTION public.is_app_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_app_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_auth_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.users (id, email)
  VALUES (NEW.id, NEW.email)
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_auth_user_profile_after_write ON auth.users;
CREATE TRIGGER sync_auth_user_profile_after_write
AFTER INSERT OR UPDATE OF email ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.sync_auth_user_profile();

CREATE OR REPLACE FUNCTION public.set_app_user_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS set_app_user_updated_at_before_update ON public.users;
CREATE TRIGGER set_app_user_updated_at_before_update
BEFORE UPDATE ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.set_app_user_updated_at();

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.users TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.users FROM anon, authenticated;
DROP POLICY IF EXISTS "Users can view own profile or admins can view all"
  ON public.users;
CREATE POLICY "Users can view own profile or admins can view all"
  ON public.users
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_app_admin());

-- Bootstrap the first administrator manually in the Supabase SQL editor after
-- applying this migration, replacing the email with the intended admin account:
-- UPDATE public.users SET role = 'admin' WHERE lower(email) = lower('admin@example.com');

NOTIFY pgrst, 'reload schema';
