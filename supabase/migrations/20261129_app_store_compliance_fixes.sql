-- Migration: App Store Compliance Fixes (Apple 1.2, 5.1.1(v), 5.1.2(i), 5.1.4)
-- File: supabase/migrations/20261129_app_store_compliance_fixes.sql

-- ============================================================================
-- 1. REPORTS TABLE & RLS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.reports (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reported_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text NOT NULL,
  content_type text NOT NULL, -- 'profile', 'message', 'note', 'merged_note', 'school_banner'
  content_id text,
  content_text text,
  created_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reports FROM anon, public;
GRANT SELECT, INSERT ON TABLE public.reports TO authenticated;

DROP POLICY IF EXISTS "Users can insert own reports" ON public.reports;
CREATE POLICY "Users can insert own reports"
ON public.reports FOR INSERT TO authenticated
WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS "Users can view own reports" ON public.reports;
CREATE POLICY "Users can view own reports"
ON public.reports FOR SELECT TO authenticated
USING (reporter_id = auth.uid());


-- ============================================================================
-- 2. BLOCKED USERS TABLE & RLS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.blocked_users (
  blocker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now() NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_blocked_users_blocked ON public.blocked_users(blocked_id);

ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.blocked_users FROM anon, public;
GRANT SELECT, INSERT, DELETE ON TABLE public.blocked_users TO authenticated;

DROP POLICY IF EXISTS "Users can view own blocks" ON public.blocked_users;
CREATE POLICY "Users can view own blocks"
ON public.blocked_users FOR SELECT TO authenticated
USING (blocker_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert own blocks" ON public.blocked_users;
CREATE POLICY "Users can insert own blocks"
ON public.blocked_users FOR INSERT TO authenticated
WITH CHECK (blocker_id = auth.uid() AND blocked_id <> auth.uid());

DROP POLICY IF EXISTS "Users can delete own blocks" ON public.blocked_users;
CREATE POLICY "Users can delete own blocks"
ON public.blocked_users FOR DELETE TO authenticated
USING (blocker_id = auth.uid());

-- Helper: Bidirectional block check
CREATE OR REPLACE FUNCTION public.is_blocked_bidirectional(user_a uuid, user_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.blocked_users
    WHERE (blocker_id = user_a AND blocked_id = user_b)
       OR (blocker_id = user_b AND blocked_id = user_a)
  );
$$;


-- ============================================================================
-- 3. MESSAGE REPORTS RLS
-- ============================================================================
ALTER TABLE public.message_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.message_reports FROM anon, public;
GRANT SELECT, INSERT ON TABLE public.message_reports TO authenticated;

DROP POLICY IF EXISTS "Users can insert own message reports" ON public.message_reports;
CREATE POLICY "Users can insert own message reports"
ON public.message_reports FOR INSERT TO authenticated
WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS "Users can view own message reports" ON public.message_reports;
CREATE POLICY "Users can view own message reports"
ON public.message_reports FOR SELECT TO authenticated
USING (reporter_id = auth.uid());


-- ============================================================================
-- 4. NUDGES TABLE & RLS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.nudges (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  from_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  to_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  from_display_name text,
  request_id uuid,
  created_at timestamptz DEFAULT now() NOT NULL
);

ALTER TABLE public.nudges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.nudges FROM anon, public;
GRANT SELECT, INSERT, DELETE ON TABLE public.nudges TO authenticated;

DROP POLICY IF EXISTS "Users can insert nudges" ON public.nudges;
CREATE POLICY "Users can insert nudges"
ON public.nudges FOR INSERT TO authenticated
WITH CHECK (
  from_user_id = auth.uid()
  AND from_user_id <> to_user_id
  AND NOT public.is_blocked_bidirectional(auth.uid(), to_user_id)
);

DROP POLICY IF EXISTS "Users can view received or sent nudges" ON public.nudges;
CREATE POLICY "Users can view received or sent nudges"
ON public.nudges FOR SELECT TO authenticated
USING (from_user_id = auth.uid() OR to_user_id = auth.uid());

DROP POLICY IF EXISTS "Users can delete own nudges" ON public.nudges;
CREATE POLICY "Users can delete own nudges"
ON public.nudges FOR DELETE TO authenticated
USING (from_user_id = auth.uid() OR to_user_id = auth.uid());


-- ============================================================================
-- 5. AI CONSENT & AGE VERIFICATION COLUMNS IN PROFILES
-- ============================================================================
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS ai_consent_at timestamptz DEFAULT NULL;

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS age_verified_at timestamptz DEFAULT NULL;


-- ============================================================================
-- 6. TIGHTEN MESSAGING, INVITES, AND PROFILES AGAINST BLOCKED USERS
-- ============================================================================

-- Messages: Sender can insert only if friends OR classmates, AND not blocked
DROP POLICY IF EXISTS "Users can insert own messages" ON public.messages;
CREATE POLICY "Users can insert own messages"
ON public.messages FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = sender_id
  AND (
    EXISTS (
      SELECT 1 FROM public.friends f
      WHERE (f.user_id = auth.uid() AND f.friend_id = messages.receiver_id::uuid)
         OR (f.friend_id = auth.uid() AND f.user_id = messages.receiver_id::uuid)
    )
    OR public.shares_class_with(messages.receiver_id::uuid)
  )
  AND NOT public.is_blocked_bidirectional(auth.uid(), messages.receiver_id::uuid)
);

-- Friend requests: Cannot send if blocked
DROP POLICY IF EXISTS "Users see own requests" ON public.friend_requests;
DROP POLICY IF EXISTS "Users can send friend requests" ON public.friend_requests;
DROP POLICY IF EXISTS "Users can update own friend requests" ON public.friend_requests;
DROP POLICY IF EXISTS "Users can delete own friend requests" ON public.friend_requests;

CREATE POLICY "Users see own requests"
ON public.friend_requests FOR SELECT TO authenticated
USING (
  (auth.uid() = from_user_id OR auth.uid() = to_user_id)
  AND NOT public.is_blocked_bidirectional(auth.uid(), CASE WHEN auth.uid() = from_user_id THEN to_user_id ELSE from_user_id END)
);

CREATE POLICY "Users can send friend requests"
ON public.friend_requests FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = from_user_id
  AND from_user_id <> to_user_id
  AND NOT public.is_blocked_bidirectional(auth.uid(), to_user_id)
);

CREATE POLICY "Users can update own friend requests"
ON public.friend_requests FOR UPDATE TO authenticated
USING (auth.uid() = to_user_id OR auth.uid() = from_user_id);

CREATE POLICY "Users can delete own friend requests"
ON public.friend_requests FOR DELETE TO authenticated
USING (auth.uid() = to_user_id OR auth.uid() = from_user_id);

-- Class invites: Cannot invite if blocked
DROP POLICY IF EXISTS "Users can send invites" ON public.class_invites;
CREATE POLICY "Users can send invites"
ON public.class_invites FOR INSERT TO authenticated
WITH CHECK (
  from_user_id = auth.uid()
  AND from_user_id <> to_user_id
  AND NOT public.is_blocked_bidirectional(auth.uid(), to_user_id)
);

-- Profiles: Blocked users cannot see each other's profiles
DROP POLICY IF EXISTS "Authenticated users can read allowed profiles" ON public.profiles;
CREATE POLICY "Authenticated users can read allowed profiles"
ON public.profiles FOR SELECT TO authenticated
USING (
  id = auth.uid()
  OR (
    NOT public.is_blocked_bidirectional(auth.uid(), profiles.id)
    AND (
      EXISTS (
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
    )
  )
);


-- ============================================================================
-- 7. PROFANITY & SLUR FILTER TRIGGER (SERVER LEVEL)
--    Note: uses exact 'retard' and 'retards' (no prefix wildcard so 'retardant' is permitted)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.check_objectionable_content()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_text text;
  v_pattern text := '\y(nigg[a-z]*|fag[a-z]*|kike|chink|spic|retard|retards|cunt|bitch|whore|slut)\y';
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    v_text := NEW.text;
  ELSIF TG_TABLE_NAME = 'profiles' THEN
    v_text := COALESCE(NEW.display_name, '') || ' ' || COALESCE(NEW.username, '');
  END IF;

  IF v_text ~* v_pattern THEN
    RAISE EXCEPTION 'Content contains prohibited or offensive language.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trig_filter_messages ON public.messages;
CREATE TRIGGER trig_filter_messages
BEFORE INSERT OR UPDATE ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.check_objectionable_content();

DROP TRIGGER IF EXISTS trig_filter_profiles ON public.profiles;
CREATE TRIGGER trig_filter_profiles
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.check_objectionable_content();


-- ============================================================================
-- 8. CLASS OWNERSHIP REASSIGNMENT RPC (FOR DELETE-ACCOUNT)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.reassign_or_delete_user_classes(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  v_next_owner uuid;
BEGIN
  FOR r IN
    SELECT class_code FROM public.class_code_registry WHERE owner_id = p_user_id
  LOOP
    -- Find oldest other member in class_members
    SELECT user_id INTO v_next_owner
    FROM public.class_members
    WHERE class_code = r.class_code AND user_id <> p_user_id
    ORDER BY joined_at ASC
    LIMIT 1;

    IF v_next_owner IS NOT NULL THEN
      -- Reassign class ownership to the oldest member
      UPDATE public.class_code_registry
      SET owner_id = v_next_owner
      WHERE class_code = r.class_code;

      -- Reassign leaving owner's class notes to new owner if new owner has no row yet
      UPDATE public.class_notes
      SET user_id = v_next_owner
      WHERE class_code = r.class_code AND user_id = p_user_id
        AND NOT EXISTS (
          SELECT 1 FROM public.class_notes cn2
          WHERE cn2.class_code = r.class_code AND cn2.user_id = v_next_owner
        );
    ELSE
      -- Nobody else is in the class, delete the class
      DELETE FROM public.class_code_registry WHERE class_code = r.class_code;
      DELETE FROM public.class_notes WHERE class_code = r.class_code;
    END IF;
  END LOOP;
END;
$$;
GRANT EXECUTE ON FUNCTION public.reassign_or_delete_user_classes(uuid) TO service_role;
