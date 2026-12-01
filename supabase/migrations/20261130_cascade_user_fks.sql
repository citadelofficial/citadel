-- Migration: Switch remaining user foreign keys to ON DELETE CASCADE
-- Keeps repository in sync with production constraints applied in SQL Editor.

ALTER TABLE public.class_invites
  DROP CONSTRAINT IF EXISTS class_invites_from_user_id_fkey,
  ADD CONSTRAINT class_invites_from_user_id_fkey
    FOREIGN KEY (from_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.class_invites
  DROP CONSTRAINT IF EXISTS class_invites_to_user_id_fkey,
  ADD CONSTRAINT class_invites_to_user_id_fkey
    FOREIGN KEY (to_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_sender_id_fkey,
  ADD CONSTRAINT messages_sender_id_fkey
    FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.study_sessions
  DROP CONSTRAINT IF EXISTS study_sessions_user_id_fkey,
  ADD CONSTRAINT study_sessions_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
