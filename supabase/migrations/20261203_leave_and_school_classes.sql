-- Migration: Leave class RPC (preserve shared notes, delete only when last member leaves),
-- server-checked school classes RPC, and one-time orphan registry cleanup.
-- File: supabase/migrations/20261203_leave_and_school_classes.sql

-- ============================================================================
-- 1. ONE-TIME CLEANUP: REMOVE ORPHANED class_code_registry ROWS WITH 0 MEMBERS
-- ============================================================================

DELETE FROM public.class_code_registry r
WHERE NOT EXISTS (
  SELECT 1
  FROM public.class_members m
  WHERE m.class_code = r.class_code
);


-- ============================================================================
-- 2. RPC: leave_class(p_code text)
-- ============================================================================
-- Removes ONLY the caller's membership (class_members + user_classes).
-- Preserves class_notes so shared notes remain for remaining classmates.
-- Reassigns owner_id to the longest-standing remaining member if needed.
-- Deletes the class_code_registry row ONLY when 0 members remain.

CREATE OR REPLACE FUNCTION public.leave_class(p_code text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_normalized text;
  v_next_owner uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_normalized := UPPER(REGEXP_REPLACE(COALESCE(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  IF v_normalized = '' THEN
    RETURN;
  END IF;

  -- Remove caller's membership row
  DELETE FROM public.class_members
  WHERE class_code = v_normalized
    AND user_id = v_uid;

  -- Remove caller's user_classes row(s) for this class (do NOT touch class_notes)
  DELETE FROM public.user_classes uc
  WHERE uc.user_id = v_uid
    AND UPPER(REGEXP_REPLACE(COALESCE(uc.class_data->>'classCode', ''), '[^A-Za-z0-9]', '', 'g')) = v_normalized;

  -- Look up longest-standing remaining member
  SELECT cm.user_id INTO v_next_owner
  FROM public.class_members cm
  WHERE cm.class_code = v_normalized
  ORDER BY cm.joined_at ASC
  LIMIT 1;

  IF v_next_owner IS NULL THEN
    -- Last member left: delete registry row
    DELETE FROM public.class_code_registry
    WHERE class_code = v_normalized;
  ELSE
    -- Reassign ownership if caller owned this class
    UPDATE public.class_code_registry
    SET owner_id = v_next_owner
    WHERE class_code = v_normalized
      AND owner_id = v_uid;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.leave_class(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_class(text) TO authenticated;


-- ============================================================================
-- 3. RPC: get_school_classes(p_school text)
-- ============================================================================
-- Verifies server-side that p_school belongs to the caller's own profile.
-- Returns ONLY title, block, teacher, class_code, member_count, is_member
-- (no member names or IDs), and only classes with member_count >= 1.

CREATE OR REPLACE FUNCTION public.get_school_classes(p_school text)
RETURNS TABLE (
  title text,
  block text,
  teacher text,
  class_code text,
  member_count integer,
  is_member boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_school text;
  v_allowed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_clean_school := LOWER(TRIM(COALESCE(p_school, '')));
  IF v_clean_school = '' THEN
    RETURN;
  END IF;

  SELECT (
    LOWER(TRIM(COALESCE(p.school, ''))) = v_clean_school
    OR EXISTS (
      SELECT 1
      FROM unnest(COALESCE(p.schools, '{}'::text[])) AS ps
      WHERE LOWER(TRIM(ps)) = v_clean_school
    )
  )
  INTO v_allowed
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF NOT COALESCE(v_allowed, false) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    COALESCE(r.class_data->>'title', '')::text,
    COALESCE(r.class_data->>'block', '')::text,
    COALESCE(r.class_data->>'teacher', '')::text,
    COALESCE(NULLIF(r.class_data->>'classCode', ''), r.class_code)::text,
    COUNT(m.user_id)::integer,
    BOOL_OR(m.user_id = v_uid)
  FROM public.class_code_registry r
  INNER JOIN public.class_members m
    ON m.class_code = r.class_code
  WHERE LOWER(TRIM(COALESCE(r.class_data->>'school', ''))) = v_clean_school
  GROUP BY r.class_code, r.class_data
  HAVING COUNT(m.user_id) >= 1
  ORDER BY COALESCE(r.class_data->>'title', '') ASC, COALESCE(r.class_data->>'block', '') ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_school_classes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_school_classes(text) TO authenticated;
