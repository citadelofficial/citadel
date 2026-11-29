-- Migration: Fix Supabase data exposure, implement member-only notes sharing and RLS
-- File: supabase/migrations/20261129_fix_data_exposure_and_access_control.sql

-- ============================================================================
-- 1. CLASS CODE REGISTRY PRE-CLEANSE & DEDUPLICATION
-- ============================================================================

-- Backfill existing class notes to a member-only class_notes table BEFORE deduplicating or cleansing registry
CREATE TABLE IF NOT EXISTS public.class_notes (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  class_code text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  class_data jsonb NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  UNIQUE (class_code, user_id)
);

CREATE INDEX IF NOT EXISTS idx_class_notes_code ON public.class_notes(class_code);
CREATE INDEX IF NOT EXISTS idx_class_notes_user ON public.class_notes(user_id);

-- Preserve existing rich class notes from all registry entries before deduplication
INSERT INTO public.class_notes (class_code, user_id, class_data, updated_at)
SELECT ccr.class_code, ccr.owner_id, ccr.class_data, COALESCE(ccr.created_at, now())
FROM public.class_code_registry ccr
WHERE ccr.owner_id IS NOT NULL AND ccr.class_code IS NOT NULL
ON CONFLICT (class_code, user_id) DO UPDATE
SET class_data = EXCLUDED.class_data, updated_at = EXCLUDED.updated_at;

-- Deduplicate class_code_registry: keep the oldest row per class_code
DELETE FROM public.class_code_registry
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY class_code ORDER BY created_at ASC) as rnum
    FROM public.class_code_registry
  ) t
  WHERE t.rnum > 1
);

-- Enforce uniqueness on class_code
ALTER TABLE public.class_code_registry
DROP CONSTRAINT IF EXISTS class_code_registry_class_code_unique;

ALTER TABLE public.class_code_registry
ADD CONSTRAINT class_code_registry_class_code_unique UNIQUE (class_code);

-- Prevent changing class_code on existing rows
CREATE OR REPLACE FUNCTION public.trig_prevent_class_code_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.class_code <> OLD.class_code THEN
    RAISE EXCEPTION 'Cannot change class_code on an existing class';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trig_prevent_class_code_update ON public.class_code_registry;
CREATE TRIGGER trig_prevent_class_code_update
BEFORE UPDATE ON public.class_code_registry
FOR EACH ROW
EXECUTE FUNCTION public.trig_prevent_class_code_change();


-- ============================================================================
-- 2. CLASS MEMBERS TABLE & ACCESS CONTROLS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.class_members (
  class_code text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_at timestamptz DEFAULT now() NOT NULL,
  PRIMARY KEY (class_code, user_id)
);

CREATE INDEX IF NOT EXISTS idx_class_members_user ON public.class_members(user_id);
CREATE INDEX IF NOT EXISTS idx_class_members_code ON public.class_members(class_code);

ALTER TABLE public.class_members ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.class_members FROM anon;
REVOKE ALL ON TABLE public.class_members FROM public;
GRANT SELECT, DELETE ON TABLE public.class_members TO authenticated;

-- Helper: Check if caller is a verified member of the class (SECURITY DEFINER avoids recursion)
CREATE OR REPLACE FUNCTION public.is_class_member(p_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.class_members
    WHERE class_code = UPPER(REGEXP_REPLACE(p_code, '[^A-Za-z0-9]', '', 'g'))
      AND user_id = auth.uid()
  );
$$;

-- RLS: A user can only see member rows for classes they already belong to
DROP POLICY IF EXISTS "Users can only read members of their own classes" ON public.class_members;
CREATE POLICY "Users can only read members of their own classes"
ON public.class_members FOR SELECT TO authenticated
USING (public.is_class_member(class_code));

DROP POLICY IF EXISTS "Users can leave class" ON public.class_members;
CREATE POLICY "Users can leave class"
ON public.class_members FOR DELETE TO authenticated
USING (user_id = auth.uid());

-- Security definer RPC: join_class(code text)
CREATE OR REPLACE FUNCTION public.join_class(code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_normalized text;
  v_exists boolean;
  v_uid uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_normalized := UPPER(REGEXP_REPLACE(code, '[^A-Za-z0-9]', '', 'g'));
  IF v_normalized IS NULL OR v_normalized = '' THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.class_code_registry WHERE class_code = v_normalized
  ) INTO v_exists;

  IF NOT v_exists THEN
    RETURN false;
  END IF;

  INSERT INTO public.class_members (class_code, user_id, joined_at)
  VALUES (v_normalized, v_uid, now())
  ON CONFLICT (class_code, user_id) DO NOTHING;

  RETURN true;
END;
$$;
GRANT EXECUTE ON FUNCTION public.join_class(text) TO authenticated;

-- Trigger: When a class is created in class_code_registry, register owner in class_members
CREATE OR REPLACE FUNCTION public.trig_class_code_registry_member()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.owner_id IS NOT NULL AND NEW.class_code IS NOT NULL AND NEW.class_code <> '' THEN
    INSERT INTO public.class_members (class_code, user_id, joined_at)
    VALUES (NEW.class_code, NEW.owner_id, now())
    ON CONFLICT (class_code, user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trig_class_code_registry_insert ON public.class_code_registry;
CREATE TRIGGER trig_class_code_registry_insert
AFTER INSERT ON public.class_code_registry
FOR EACH ROW
EXECUTE FUNCTION public.trig_class_code_registry_member();

-- Backfill owners from class_code_registry
INSERT INTO public.class_members (class_code, user_id, joined_at)
SELECT DISTINCT ccr.class_code, ccr.owner_id, COALESCE(ccr.created_at, now())
FROM public.class_code_registry ccr
WHERE ccr.owner_id IS NOT NULL AND ccr.class_code IS NOT NULL AND ccr.class_code <> ''
ON CONFLICT (class_code, user_id) DO NOTHING;

-- Backfill members from user_classes ONLY for codes that exist in class_code_registry
INSERT INTO public.class_members (class_code, user_id, joined_at)
SELECT DISTINCT ccr.class_code, uc.user_id, COALESCE(uc.created_at, now())
FROM public.user_classes uc
JOIN public.class_code_registry ccr
  ON UPPER(REGEXP_REPLACE(uc.class_data->>'classCode', '[^A-Za-z0-9]', '', 'g')) = ccr.class_code
WHERE uc.class_data->>'classCode' IS NOT NULL AND uc.user_id IS NOT NULL
ON CONFLICT (class_code, user_id) DO NOTHING;


-- ============================================================================
-- 3. CLASS NOTES SHARING RLS & REALTIME
-- ============================================================================

ALTER TABLE public.class_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.class_notes FROM anon;
REVOKE ALL ON TABLE public.class_notes FROM public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.class_notes TO authenticated;

DROP POLICY IF EXISTS "Class members can read shared notes" ON public.class_notes;
CREATE POLICY "Class members can read shared notes"
ON public.class_notes FOR SELECT TO authenticated
USING (public.is_class_member(class_code));

DROP POLICY IF EXISTS "Class members can insert their shared notes" ON public.class_notes;
CREATE POLICY "Class members can insert their shared notes"
ON public.class_notes FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid() AND public.is_class_member(class_code));

DROP POLICY IF EXISTS "Class members can update their shared notes" ON public.class_notes;
CREATE POLICY "Class members can update their shared notes"
ON public.class_notes FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid() AND public.is_class_member(class_code));

DROP POLICY IF EXISTS "Class members can delete their shared notes" ON public.class_notes;
CREATE POLICY "Class members can delete their shared notes"
ON public.class_notes FOR DELETE TO authenticated
USING (user_id = auth.uid());

-- Enable Supabase Realtime on class_notes
ALTER PUBLICATION supabase_realtime ADD TABLE public.class_notes;


-- ============================================================================
-- 4. CLASS CODE REGISTRY POLICIES & WHITELISTED RPC
-- ============================================================================

REVOKE ALL ON TABLE public.class_code_registry FROM anon;
REVOKE ALL ON TABLE public.class_code_registry FROM public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.class_code_registry TO authenticated;

DROP POLICY IF EXISTS "Anyone can read class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can manage their own class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can select own class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can insert own class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can update own class codes" ON public.class_code_registry;
DROP POLICY IF EXISTS "Users can delete own class codes" ON public.class_code_registry;

CREATE POLICY "Users can select own class codes"
ON public.class_code_registry FOR SELECT TO authenticated
USING (owner_id = auth.uid());

CREATE POLICY "Users can insert own class codes"
ON public.class_code_registry FOR INSERT TO authenticated
WITH CHECK (
  owner_id = auth.uid()
  AND NOT EXISTS (
    SELECT 1 FROM public.class_code_registry ccr WHERE ccr.class_code = class_code_registry.class_code
  )
);

CREATE POLICY "Users can update own class codes"
ON public.class_code_registry FOR UPDATE TO authenticated
USING (owner_id = auth.uid())
WITH CHECK (owner_id = auth.uid());

CREATE POLICY "Users can delete own class codes"
ON public.class_code_registry FOR DELETE TO authenticated
USING (owner_id = auth.uid());

-- Security definer RPC: Lookup single class by exact code (WHITELISTS ONLY PUBLIC FIELDS)
CREATE OR REPLACE FUNCTION public.lookup_class_by_code(code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_normalized text;
  v_raw jsonb;
BEGIN
  v_normalized := UPPER(REGEXP_REPLACE(code, '[^A-Za-z0-9]', '', 'g'));
  IF v_normalized IS NULL OR v_normalized = '' THEN
    RETURN NULL;
  END IF;

  SELECT class_data INTO v_raw
  FROM public.class_code_registry
  WHERE class_code = v_normalized
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_raw IS NULL THEN
    RETURN NULL;
  END IF;

  -- Whitelist ONLY safe public metadata fields
  RETURN jsonb_strip_nulls(jsonb_build_object(
    'title', v_raw->'title',
    'block', v_raw->'block',
    'teacher', v_raw->'teacher',
    'school', v_raw->'school',
    'classCode', COALESCE(v_raw->'classCode', to_jsonb(v_normalized)),
    'color', v_raw->'color',
    'description', v_raw->'description'
  ));
END;
$$;
GRANT EXECUTE ON FUNCTION public.lookup_class_by_code(text) TO authenticated;

-- Cleanse class_code_registry: keep ONLY public metadata
UPDATE public.class_code_registry
SET class_data = jsonb_strip_nulls(jsonb_build_object(
  'title', class_data->'title',
  'block', class_data->'block',
  'teacher', class_data->'teacher',
  'school', class_data->'school',
  'classCode', class_data->'classCode',
  'color', class_data->'color',
  'description', class_data->'description'
));


-- ============================================================================
-- 5. PRIVATE NOTES STORAGE BUCKET RLS
-- ============================================================================

DROP POLICY IF EXISTS "Allow authenticated users to read own notes or shared class notes" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated users to read own notes or shared class not" ON storage.objects;

CREATE POLICY "Allow authenticated users to read own notes or shared class notes"
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'notes'
    AND (
        -- (a) Note owner can read their own files
        (storage.foldername(name))[1] = auth.uid()::text
        OR
        -- (b) Classmate: both the reader and the uploader are members of the same class
        EXISTS (
            SELECT 1
            FROM public.class_members my_cm
            JOIN public.class_members owner_cm
                ON my_cm.class_code = owner_cm.class_code
            WHERE my_cm.user_id = auth.uid()
              AND owner_cm.user_id::text = (storage.foldername(objects.name))[1]
        )
    )
);


-- ============================================================================
-- 6. PROFILES HARDENING
-- ============================================================================

REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE ALL ON TABLE public.profiles FROM public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.get_current_user_schools()
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_schools text[];
  v_school text;
BEGIN
  SELECT schools, school INTO v_schools, v_school
  FROM public.profiles
  WHERE id = auth.uid();

  RETURN (
    SELECT COALESCE(array_agg(DISTINCT LOWER(s)), ARRAY[]::text[])
    FROM (
      SELECT unnest(v_schools) AS s
      UNION ALL
      SELECT v_school AS s WHERE v_school IS NOT NULL AND v_school <> ''
    ) t
    WHERE s IS NOT NULL AND TRIM(s) <> ''
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.shares_school_with_current_user(target_school text, target_schools text[])
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  my_schools text[];
BEGIN
  my_schools := public.get_current_user_schools();
  IF array_length(my_schools, 1) IS NULL THEN
    RETURN false;
  END IF;

  IF target_school IS NOT NULL AND LOWER(TRIM(target_school)) = ANY(my_schools) THEN
    RETURN true;
  END IF;

  IF target_schools IS NOT NULL THEN
    FOR i IN 1..cardinality(target_schools) LOOP
      IF LOWER(TRIM(target_schools[i])) = ANY(my_schools) THEN
        RETURN true;
      END IF;
    END LOOP;
  END IF;

  RETURN false;
END;
$$;

DROP POLICY IF EXISTS "Public profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated users can read allowed profiles" ON public.profiles;

CREATE POLICY "Authenticated users can read allowed profiles"
ON public.profiles
FOR SELECT
TO authenticated
USING (
  id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.friends f
    WHERE (f.user_id = auth.uid() AND f.friend_id = profiles.id)
       OR (f.friend_id = auth.uid() AND f.user_id = profiles.id)
  )
  OR EXISTS (
    SELECT 1 FROM public.friend_requests fr
    WHERE (fr.from_user_id = auth.uid() AND fr.to_user_id = profiles.id)
       OR (fr.to_user_id = auth.uid() AND fr.from_user_id = profiles.id)
  )
  OR public.shares_school_with_current_user(profiles.school, profiles.schools)
);

CREATE OR REPLACE FUNCTION public.username_available(check_username text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF check_username IS NULL OR TRIM(check_username) = '' THEN
    RETURN false;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE LOWER(username) = LOWER(TRIM(check_username))
  );
END;
$$;
GRANT EXECUTE ON FUNCTION public.username_available(text) TO anon, authenticated;


-- ============================================================================
-- 7. STUDY SESSIONS HARDENING
-- ============================================================================

REVOKE ALL ON TABLE public.study_sessions FROM anon;
REVOKE ALL ON TABLE public.study_sessions FROM public;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.study_sessions TO authenticated;

CREATE OR REPLACE FUNCTION public.shares_class_with(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.class_members m1
    JOIN public.class_members m2 ON m1.class_code = m2.class_code
    WHERE m1.user_id = auth.uid()
      AND m2.user_id = target_user_id
  );
$$;

DROP POLICY IF EXISTS "Anyone can read sessions" ON public.study_sessions;
DROP POLICY IF EXISTS "Authenticated users can read relevant sessions" ON public.study_sessions;

CREATE POLICY "Authenticated users can read relevant sessions"
ON public.study_sessions
FOR SELECT
TO authenticated
USING (
  user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.friends f
    WHERE (f.user_id = auth.uid() AND f.friend_id = study_sessions.user_id)
       OR (f.friend_id = auth.uid() AND f.user_id = study_sessions.user_id)
  )
  OR public.shares_class_with(study_sessions.user_id)
);


-- ============================================================================
-- 8. SCHOOLS META HARDENING
-- ============================================================================

REVOKE ALL ON TABLE public.schools_meta FROM anon;
REVOKE ALL ON TABLE public.schools_meta FROM public;
GRANT SELECT ON TABLE public.schools_meta TO authenticated;

DROP POLICY IF EXISTS "Anyone can read schools" ON public.schools_meta;
DROP POLICY IF EXISTS "Authenticated users can manage schools" ON public.schools_meta;
DROP POLICY IF EXISTS "Authenticated users can read schools_meta" ON public.schools_meta;

CREATE POLICY "Authenticated users can read schools_meta"
ON public.schools_meta
FOR SELECT
TO authenticated
USING (true);

CREATE OR REPLACE FUNCTION public.update_school_banner(school_name text, new_image_url text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_is_member boolean;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_uid
      AND (
        (school IS NOT NULL AND LOWER(TRIM(school)) = LOWER(TRIM(school_name)))
        OR (schools IS NOT NULL AND LOWER(TRIM(school_name)) = ANY(
          SELECT LOWER(TRIM(s)) FROM unnest(schools) s
        ))
      )
  ) INTO v_is_member;

  IF NOT v_is_member THEN
    RAISE EXCEPTION 'You must be a student at this school to update its banner';
  END IF;

  INSERT INTO public.schools_meta (school_name, image_url, updated_at)
  VALUES (school_name, new_image_url, now())
  ON CONFLICT (school_name)
  DO UPDATE SET
    image_url = EXCLUDED.image_url,
    updated_at = now();

  RETURN true;
END;
$$;
GRANT EXECUTE ON FUNCTION public.update_school_banner(text, text) TO authenticated;
