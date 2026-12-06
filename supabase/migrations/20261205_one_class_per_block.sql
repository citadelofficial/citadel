-- Migration: One class code per (school, teacher_last, block) via claim_class_code_v2.
-- Leaves existing claim_class_code, register_class_code, and citadel_norm intact for 1.0.2.
-- File: supabase/migrations/20261205_one_class_per_block.sql

-- Normalized teacher last name:
-- lowercase, honorifics and punctuation stripped, last token ("Last, First" -> Last).
CREATE OR REPLACE FUNCTION public.citadel_teacher_last(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  WITH src AS (
    SELECT LOWER(
      CASE
        WHEN POSITION(',' IN COALESCE(p, '')) > 0 THEN SPLIT_PART(COALESCE(p, ''), ',', 1)
        ELSE COALESCE(p, '')
      END
    ) AS seg
  ),
  cleaned AS (
    SELECT TRIM(REGEXP_REPLACE(REGEXP_REPLACE(seg, '[''’-]', '', 'g'), '[^a-z]+', ' ', 'g')) AS txt
    FROM src
  ),
  tokens AS (
    SELECT t AS tok, ord
    FROM cleaned,
    LATERAL UNNEST(REGEXP_SPLIT_TO_ARRAY(txt, '\s+')) WITH ORDINALITY AS u(t, ord)
    WHERE t <> ''
      AND t NOT IN (
        'mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'coach',
        'sr', 'sra', 'srta', 'mme', 'mlle', 'herr', 'frau'
      )
  )
  SELECT COALESCE((SELECT tok FROM tokens ORDER BY ord DESC LIMIT 1), '');
$$;


-- ============================================================================
-- RPC: claim_class_code_v2(p_code, p_title, p_block, p_teacher, p_school)
-- ============================================================================
-- Before inserting, checks for an existing registry row at the same school
-- (case-insensitive) with the same block digits and same normalized teacher
-- last name (or, if either teacher is blank, same block digits and same
-- citadel_norm title). Returns the existing class_code if found, the claimed
-- code if newly inserted, or NULL if p_code collided on primary key.

CREATE OR REPLACE FUNCTION public.claim_class_code_v2(
  p_code text,
  p_title text,
  p_block text,
  p_teacher text,
  p_school text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trimmed_code text := TRIM(COALESCE(p_code, ''));
  v_normalized text := UPPER(REGEXP_REPLACE(v_trimmed_code, '[^A-Za-z0-9]', '', 'g'));
  v_school text := LOWER(TRIM(COALESCE(p_school, '')));
  v_block text := NULLIF(REGEXP_REPLACE(COALESCE(p_block, ''), '[^0-9]', '', 'g'), '');
  v_teacher_last text := public.citadel_teacher_last(p_teacher);
  v_title_norm text := public.citadel_norm(p_title);
  v_existing_code text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF v_normalized = '' THEN
    RETURN NULL;
  END IF;

  IF v_school <> '' AND v_block IS NOT NULL THEN
    SELECT COALESCE(NULLIF(r.class_data->>'classCode', ''), r.class_code)
    INTO v_existing_code
    FROM public.class_code_registry r
    WHERE LOWER(TRIM(COALESCE(r.class_data->>'school', ''))) = v_school
      AND NULLIF(REGEXP_REPLACE(COALESCE(r.class_data->>'block', ''), '[^0-9]', '', 'g'), '') = v_block
      AND (
        (
          v_teacher_last <> ''
          AND public.citadel_teacher_last(r.class_data->>'teacher') = v_teacher_last
        )
        OR (
          (v_teacher_last = '' OR public.citadel_teacher_last(r.class_data->>'teacher') = '')
          AND v_title_norm <> ''
          AND public.citadel_norm(r.class_data->>'title') = v_title_norm
        )
      )
    ORDER BY r.created_at ASC
    LIMIT 1;

    IF v_existing_code IS NOT NULL THEN
      RETURN v_existing_code;
    END IF;
  END IF;

  INSERT INTO public.class_code_registry (class_code, owner_id, class_data)
  VALUES (
    v_normalized,
    v_uid,
    jsonb_build_object(
      'title', COALESCE(p_title, ''),
      'block', COALESCE(p_block, ''),
      'teacher', COALESCE(p_teacher, ''),
      'school', COALESCE(p_school, ''),
      'classCode', v_trimmed_code
    )
  )
  ON CONFLICT (class_code) DO NOTHING;

  IF FOUND THEN
    RETURN v_trimmed_code;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_class_code_v2(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_class_code_v2(text, text, text, text, text) TO authenticated;


-- ============================================================================
-- Optional duplicate review query (run separately before adding any unique index):
-- ============================================================================
-- SELECT
--   LOWER(TRIM(COALESCE(r.class_data->>'school', ''))) AS school_key,
--   NULLIF(REGEXP_REPLACE(COALESCE(r.class_data->>'block', ''), '[^0-9]', '', 'g'), '') AS block_digits,
--   public.citadel_teacher_last(r.class_data->>'teacher') AS teacher_last,
--   ARRAY_AGG(r.class_code ORDER BY r.created_at ASC) AS class_codes,
--   ARRAY_AGG(r.class_data->>'title' ORDER BY r.created_at ASC) AS titles,
--   COUNT(*) AS row_count
-- FROM public.class_code_registry r
-- WHERE TRIM(COALESCE(r.class_data->>'school', '')) <> ''
--   AND NULLIF(REGEXP_REPLACE(COALESCE(r.class_data->>'block', ''), '[^0-9]', '', 'g'), '') IS NOT NULL
--   AND public.citadel_teacher_last(r.class_data->>'teacher') <> ''
-- GROUP BY 1, 2, 3
-- HAVING COUNT(*) > 1
-- ORDER BY row_count DESC, school_key, block_digits;
