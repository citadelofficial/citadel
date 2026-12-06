-- Migration: Server-authorized class preview before joining (metadata + unit note/file counts only).
-- File: supabase/migrations/20261205_class_preview.sql

-- ============================================================================
-- RPC: get_class_preview(p_code text)
-- ============================================================================
-- Requires auth.uid(). Normalizes p_code like leave_class.
-- Allowed only when the registry row's school matches one of the caller's
-- schools via public.citadel_school_key(profiles.school / profiles.schools),
-- OR the caller is already in class_members for that class.
-- Returns ONLY: title, teacher, block, school, member_count, and
-- units: [{ title, note_count, file_count }] from the most recently updated
-- class_notes row. Never returns note text, file URLs, member names, or user ids.

CREATE OR REPLACE FUNCTION public.get_class_preview(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_normalized text;
  v_class_data jsonb;
  v_row_school_key text;
  v_allowed boolean := false;
  v_member_count integer := 0;
  v_notes_data jsonb;
  v_units jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_normalized := UPPER(REGEXP_REPLACE(COALESCE(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  IF v_normalized = '' THEN
    RETURN NULL;
  END IF;

  SELECT r.class_data
  INTO v_class_data
  FROM public.class_code_registry r
  WHERE r.class_code = v_normalized
  LIMIT 1;

  IF v_class_data IS NULL THEN
    RETURN NULL;
  END IF;

  v_row_school_key := public.citadel_school_key(v_class_data->>'school');

  SELECT (
    EXISTS (
      SELECT 1
      FROM public.class_members cm
      WHERE cm.class_code = v_normalized
        AND cm.user_id = v_uid
    )
    OR (
      COALESCE(v_row_school_key, '') <> ''
      AND EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = v_uid
          AND (
            public.citadel_school_key(p.school) = v_row_school_key
            OR EXISTS (
              SELECT 1
              FROM unnest(COALESCE(p.schools, '{}'::text[])) AS ps
              WHERE public.citadel_school_key(ps) = v_row_school_key
            )
          )
      )
    )
  )
  INTO v_allowed;

  IF NOT COALESCE(v_allowed, false) THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_member_count
  FROM public.class_members cm
  WHERE cm.class_code = v_normalized;

  SELECT cn.class_data
  INTO v_notes_data
  FROM public.class_notes cn
  WHERE cn.class_code = v_normalized
  ORDER BY cn.updated_at DESC
  LIMIT 1;

  IF v_notes_data IS NOT NULL AND jsonb_typeof(v_notes_data->'units') = 'array' THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'title', COALESCE(u.unit->>'title', ''),
          'note_count', (
            (CASE WHEN jsonb_typeof(u.unit->'notes') = 'array' THEN jsonb_array_length(u.unit->'notes') ELSE 0 END)
            + COALESCE((
              SELECT SUM(
                CASE WHEN jsonb_typeof(su->'notes') = 'array' THEN jsonb_array_length(su->'notes') ELSE 0 END
              )::integer
              FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(u.unit->'subUnits') = 'array' THEN u.unit->'subUnits' ELSE '[]'::jsonb END
              ) AS su
            ), 0)
          ),
          'file_count', (
            (CASE WHEN jsonb_typeof(u.unit->'files') = 'array' THEN jsonb_array_length(u.unit->'files') ELSE 0 END)
            + COALESCE((
              SELECT SUM(
                CASE WHEN jsonb_typeof(su->'files') = 'array' THEN jsonb_array_length(su->'files') ELSE 0 END
              )::integer
              FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(u.unit->'subUnits') = 'array' THEN u.unit->'subUnits' ELSE '[]'::jsonb END
              ) AS su
            ), 0)
          )
        )
        ORDER BY u.ord
      ),
      '[]'::jsonb
    )
    INTO v_units
    FROM jsonb_array_elements(v_notes_data->'units') WITH ORDINALITY AS u(unit, ord);
  END IF;

  RETURN jsonb_build_object(
    'title', COALESCE(v_class_data->>'title', ''),
    'teacher', COALESCE(v_class_data->>'teacher', ''),
    'block', COALESCE(v_class_data->>'block', ''),
    'school', COALESCE(v_class_data->>'school', ''),
    'member_count', COALESCE(v_member_count, 0),
    'units', COALESCE(v_units, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_class_preview(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_class_preview(text) TO authenticated;
