-- Migration: Atomic class code claiming and duplicate class lookup RPCs (already applied in prod)
-- File: supabase/migrations/20261203_class_claim_and_duplicates.sql

CREATE OR REPLACE FUNCTION public.claim_class_code(
  p_code text,
  p_title text,
  p_block text,
  p_teacher text,
  p_school text
)
RETURNS boolean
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
    RETURN false;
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

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_class_code(text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_class_code(text, text, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.claim_class_code(text, text, text, text, text) TO authenticated;


CREATE OR REPLACE FUNCTION public.find_existing_classes(
  p_school text,
  p_title text,
  p_teacher text
)
RETURNS TABLE (
  title text,
  block text,
  teacher text,
  school text,
  class_code text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_school text;
  v_title text;
  v_teacher text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_school := LOWER(TRIM(COALESCE(p_school, '')));
  v_title := LOWER(TRIM(COALESCE(p_title, '')));
  v_teacher := LOWER(TRIM(COALESCE(p_teacher, '')));

  IF v_school = '' OR v_title = '' OR v_teacher = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    COALESCE(ccr.class_data->>'title', '') AS title,
    COALESCE(ccr.class_data->>'block', '') AS block,
    COALESCE(ccr.class_data->>'teacher', '') AS teacher,
    COALESCE(ccr.class_data->>'school', '') AS school,
    COALESCE(NULLIF(ccr.class_data->>'classCode', ''), ccr.class_code) AS class_code
  FROM public.class_code_registry ccr
  WHERE LOWER(TRIM(COALESCE(ccr.class_data->>'school', ''))) = v_school
    AND LOWER(TRIM(COALESCE(ccr.class_data->>'title', ''))) = v_title
    AND LOWER(TRIM(COALESCE(ccr.class_data->>'teacher', ''))) = v_teacher
  ORDER BY ccr.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.find_existing_classes(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.find_existing_classes(text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.find_existing_classes(text, text, text) TO authenticated;
