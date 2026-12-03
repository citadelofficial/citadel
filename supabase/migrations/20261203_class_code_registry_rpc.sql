-- Migration: Lock down class_code_registry behind RPCs and require keeping at least one school on profiles
-- File: supabase/migrations/20261203_class_code_registry_rpc.sql

-- ============================================================================
-- 1. ENSURE UNIQUE CLASS CODE CONSTRAINT FOR SAFE ON CONFLICT UPSERT
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.class_code_registry'::regclass
      AND contype IN ('u', 'p')
      AND pg_get_constraintdef(oid) LIKE '%(class_code)%'
  ) THEN
    DELETE FROM public.class_code_registry
    WHERE id IN (
      SELECT id FROM (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY class_code ORDER BY created_at ASC) AS rnum
        FROM public.class_code_registry
      ) t
      WHERE t.rnum > 1
    );

    ALTER TABLE public.class_code_registry
      ADD CONSTRAINT class_code_registry_class_code_unique UNIQUE (class_code);
  END IF;
END
$$;


-- ============================================================================
-- 2. CLEAN EXISTING class_code_registry ROWS TO PUBLIC METADATA ONLY
-- ============================================================================

UPDATE public.class_code_registry
SET class_data = jsonb_build_object(
  'title', COALESCE(class_data->>'title', ''),
  'block', COALESCE(class_data->>'block', ''),
  'teacher', COALESCE(class_data->>'teacher', ''),
  'school', COALESCE(class_data->>'school', ''),
  'classCode', COALESCE(NULLIF(class_data->>'classCode', ''), class_code)
);


-- ============================================================================
-- 3. LOCK DOWN DIRECT ACCESS TO class_code_registry
-- ============================================================================

ALTER TABLE public.class_code_registry ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can manage their own class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can select own class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can insert own class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can update own class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can delete own class codes" ON public.class_code_registry;

REVOKE ALL ON TABLE public.class_code_registry FROM anon;
REVOKE ALL ON TABLE public.class_code_registry FROM authenticated;
REVOKE ALL ON TABLE public.class_code_registry FROM public;
GRANT ALL ON TABLE public.class_code_registry TO service_role;


-- ============================================================================
-- 4. RPC: register_class_code & lookup_class_code
-- ============================================================================

CREATE OR REPLACE FUNCTION public.register_class_code(
  p_code text,
  p_title text,
  p_block text,
  p_teacher text,
  p_school text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_trimmed_code text;
  v_normalized text;
  v_class_data jsonb;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_trimmed_code := TRIM(COALESCE(p_code, ''));
  v_normalized := UPPER(REGEXP_REPLACE(v_trimmed_code, '[^A-Za-z0-9]', '', 'g'));
  IF v_normalized = '' THEN
    RETURN;
  END IF;

  v_class_data := jsonb_build_object(
    'title', COALESCE(p_title, ''),
    'block', COALESCE(p_block, ''),
    'teacher', COALESCE(p_teacher, ''),
    'school', COALESCE(p_school, ''),
    'classCode', v_trimmed_code
  );

  INSERT INTO public.class_code_registry (class_code, owner_id, class_data)
  VALUES (v_normalized, v_uid, v_class_data)
  ON CONFLICT (class_code) DO NOTHING;

  IF NOT FOUND THEN
    UPDATE public.class_code_registry
    SET class_data = v_class_data
    WHERE class_code = v_normalized
      AND owner_id = v_uid;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.register_class_code(text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.register_class_code(text, text, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.register_class_code(text, text, text, text, text) TO authenticated;


CREATE OR REPLACE FUNCTION public.lookup_class_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_trimmed text;
  v_normalized text;
  v_raw jsonb;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_trimmed := TRIM(COALESCE(p_code, ''));
  v_normalized := UPPER(REGEXP_REPLACE(v_trimmed, '[^A-Za-z0-9]', '', 'g'));
  IF v_normalized = '' THEN
    RETURN NULL;
  END IF;

  SELECT class_data INTO v_raw
  FROM public.class_code_registry
  WHERE class_code = v_normalized
     OR LOWER(TRIM(class_code)) = LOWER(v_trimmed)
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_raw IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'title', COALESCE(v_raw->>'title', ''),
    'block', COALESCE(v_raw->>'block', ''),
    'teacher', COALESCE(v_raw->>'teacher', ''),
    'school', COALESCE(v_raw->>'school', ''),
    'classCode', COALESCE(NULLIF(v_raw->>'classCode', ''), v_normalized)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_class_code(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lookup_class_code(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.lookup_class_code(text) TO authenticated;


-- ============================================================================
-- 5. PREVENT PROFILES FROM CLEARING THEIR LAST SCHOOL ON UPDATE
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prevent_clearing_last_profile_school()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_had_school boolean;
  v_has_school boolean;
BEGIN
  v_had_school :=
    COALESCE(TRIM(OLD.school), '') <> ''
    OR EXISTS (
      SELECT 1
      FROM unnest(COALESCE(OLD.schools, ARRAY[]::text[])) AS s
      WHERE TRIM(COALESCE(s, '')) <> ''
    );

  v_has_school :=
    COALESCE(TRIM(NEW.school), '') <> ''
    OR EXISTS (
      SELECT 1
      FROM unnest(COALESCE(NEW.schools, ARRAY[]::text[])) AS s
      WHERE TRIM(COALESCE(s, '')) <> ''
    );

  IF v_had_school AND NOT v_has_school THEN
    RAISE EXCEPTION 'At least one school is required';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trig_prevent_clearing_last_profile_school ON public.profiles;
CREATE TRIGGER trig_prevent_clearing_last_profile_school
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.prevent_clearing_last_profile_school();
