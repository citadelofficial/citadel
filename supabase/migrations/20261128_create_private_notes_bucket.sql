-- Migration: Create private 'notes' storage bucket with Row Level Security (RLS)
-- Description: Moves scanned study notes from the public 'avatars' bucket to a private 'notes' bucket.
-- Access Rules:
--   1. Users have full control (INSERT, SELECT, UPDATE, DELETE) over files in their own folder (notes/{auth.uid()}/...)
--   2. Classmates who share the same class code (via user_classes or class_code_registry) have read-only (SELECT) access.

-- 1. Create or update private 'notes' bucket (public = false)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'notes',
    'notes',
    false,
    52428800, -- 50 MB per file limit
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
    public = false,
    file_size_limit = 52428800,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

-- 2. Enable RLS on storage.objects
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

-- 3. Clean up any existing policies for the 'notes' bucket
DROP POLICY IF EXISTS "Users can insert their own notes" ON storage.objects;
DROP POLICY IF EXISTS "Users can update their own notes" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete their own notes" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated users to read own notes or shared class notes" ON storage.objects;

-- 4. INSERT: Authenticated users can insert notes only in their own folder (notes/{auth.uid()}/*)
CREATE POLICY "Users can insert their own notes"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
    bucket_id = 'notes'
    AND (storage.foldername(name))[1] = auth.uid()::text
);

-- 5. UPDATE: Authenticated users can update notes only in their own folder
CREATE POLICY "Users can update their own notes"
ON storage.objects FOR UPDATE TO authenticated
USING (
    bucket_id = 'notes'
    AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
    bucket_id = 'notes'
    AND (storage.foldername(name))[1] = auth.uid()::text
);

-- 6. DELETE: Authenticated users can delete notes only in their own folder
CREATE POLICY "Users can delete their own notes"
ON storage.objects FOR DELETE TO authenticated
USING (
    bucket_id = 'notes'
    AND (storage.foldername(name))[1] = auth.uid()::text
);

-- 7. SELECT: Authenticated users can read a note if:
--    a) The note belongs to them (path begins with their user ID), OR
--    b) They are enrolled in the same class as the note owner (matching class code)
CREATE POLICY "Allow authenticated users to read own notes or shared class notes"
ON storage.objects FOR SELECT TO authenticated
USING (
    bucket_id = 'notes'
    AND (
        -- (a) Note owner
        (storage.foldername(name))[1] = auth.uid()::text
        OR
        -- (b) Classmate enrolled in same class via user_classes
        EXISTS (
            SELECT 1 FROM user_classes my_uc
            JOIN user_classes owner_uc
                ON (my_uc.class_data->>'classCode') = (owner_uc.class_data->>'classCode')
            WHERE my_uc.user_id = auth.uid()
                AND owner_uc.user_id::text = (storage.foldername(name))[1]
                AND (my_uc.class_data->>'classCode') IS NOT NULL
                AND (my_uc.class_data->>'classCode') <> ''
        )
        OR
        -- (c) Classmate enrolled in same class via class_code_registry
        EXISTS (
            SELECT 1 FROM user_classes my_uc
            JOIN class_code_registry ccr
                ON (my_uc.class_data->>'classCode') = ccr.class_code
            WHERE my_uc.user_id = auth.uid()
                AND ccr.owner_id::text = (storage.foldername(name))[1]
                AND ccr.class_code IS NOT NULL
                AND ccr.class_code <> ''
        )
    )
);

