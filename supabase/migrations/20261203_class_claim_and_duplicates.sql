-- Citadel: permanent class codes + duplicate class check (Dec 3, 2026)
-- Safe to run now: adds two functions only. Touches no rows or policies.

-- 1. claim_class_code: reserves a brand-new code for this user. Returns true if
--    claimed, false if the code already exists (the app then makes a new one).
--    Registry rows are never deleted, so a code belongs to its class forever.
CREATE OR REPLACE FUNCTION public.claim_class_code(
  p_code text, p_title text, p_block text, p_teacher text, p_school text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trimmed text := TRIM(COALESCE(p_code, ''));
  v_normalized text := UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_code, '')), '[^A-Za-z0-9]', '', 'g'));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF v_normalized = '' THEN RETURN false; END IF;

  INSERT INTO public.class_code_registry (class_code, owner_id, class_data)
  VALUES (
    v_normalized, v_uid,
    jsonb_build_object(
      'title', COALESCE(p_title, ''), 'block', COALESCE(p_block, ''),
      'teacher', COALESCE(p_teacher, ''), 'school', COALESCE(p_school, ''),
      'classCode', v_trimmed
    )
  )
  ON CONFLICT (class_code) DO NOTHING;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_class_code(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_class_code(text, text, text, text, text) TO authenticated;


-- 2. find_existing_classes: same school + same class name + same teacher.
--    Matching ignores case, extra spaces, punctuation, and Mr/Mrs/Ms/Dr.
--    Returns only the 5 public fields, at most 10 rows (one per block).
CREATE OR REPLACE FUNCTION public.citadel_norm(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT TRIM(REGEXP_REPLACE(
    REGEXP_REPLACE(LOWER(COALESCE(p, '')), '^\s*(mr|mrs|ms|miss|mx|dr)\.?\s+', ''),
    '[^a-z0-9]+', ' ', 'g'))
$$;

CREATE OR REPLACE FUNCTION public.find_existing_classes(
  p_school text, p_title text, p_teacher text
)
RETURNS TABLE (title text, block text, teacher text, school text, class_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF citadel_norm(p_school) = '' OR citadel_norm(p_title) = '' THEN RETURN; END IF;

  RETURN QUERY
  SELECT DISTINCT ON (citadel_norm(r.class_data->>'block'))
    r.class_data->>'title', r.class_data->>'block', r.class_data->>'teacher',
    r.class_data->>'school',
    COALESCE(NULLIF(r.class_data->>'classCode', ''), r.class_code)
  FROM public.class_code_registry r
  WHERE citadel_norm(r.class_data->>'school') = citadel_norm(p_school)
    AND citadel_norm(r.class_data->>'title') = citadel_norm(p_title)
    AND citadel_norm(r.class_data->>'teacher') = citadel_norm(p_teacher)
  ORDER BY citadel_norm(r.class_data->>'block'), r.created_at ASC
  LIMIT 10;
END;
$$;

REVOKE ALL ON FUNCTION public.find_existing_classes(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_existing_classes(text, text, text) TO authenticated;