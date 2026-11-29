import { supabase } from './supabase';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';

/**
 * Upload a profile avatar to Supabase Storage.
 * Returns the public URL on success, or null on failure.
 */
export async function uploadAvatar(
    userId: string,
    localUri: string
): Promise<string | null> {
    try {
        const fileExt = localUri.split('.').pop()?.toLowerCase() || 'jpg';
        const filePath = `${userId}/avatar.${fileExt}`;

        const base64 = await FileSystem.readAsStringAsync(localUri, {
            encoding: 'base64',
        });

        const { error } = await supabase.storage
            .from('avatars')
            .upload(filePath, decode(base64), {
                contentType: `image/${fileExt === 'png' ? 'png' : 'jpeg'}`,
                upsert: true,
            });

        if (error) {
            console.error('Avatar upload error:', error.message);
            return null;
        }

        const { data } = supabase.storage.from('avatars').getPublicUrl(filePath);
        // Append cache-buster so the image refreshes after updates
        return `${data.publicUrl}?t=${Date.now()}`;
    } catch (err) {
        console.error('Avatar upload exception:', err);
        return null;
    }
}

/**
 * Upload a file (scanned note, document, etc.) to Supabase Storage.
 * Returns the storage path on success, or null on failure.
 */
export async function uploadFile(
    userId: string,
    classId: string,
    localUri: string,
    fileName: string
): Promise<string | null> {
    try {
        const fileExt = localUri.split('.').pop()?.toLowerCase() || 'jpg';
        const filePath = `${userId}/${classId}/${fileName}.${fileExt}`;

        const base64 = await FileSystem.readAsStringAsync(localUri, {
            encoding: 'base64',
        });

        const contentType = fileExt === 'pdf'
            ? 'application/pdf'
            : fileExt === 'png'
                ? 'image/png'
                : 'image/jpeg';

        const { error } = await supabase.storage
            .from('user-files')
            .upload(filePath, decode(base64), {
                contentType,
                upsert: true,
            });

        if (error) {
            console.error('File upload error:', error.message);
            return null;
        }

        return filePath;
    } catch (err) {
        console.error('File upload exception:', err);
        return null;
    }
}

/**
 * Get a signed URL for a private file in user-files bucket.
 */
export async function getSignedUrl(
    path: string,
    expiresIn = 3600
): Promise<string | null> {
    const { data, error } = await supabase.storage
        .from('user-files')
        .createSignedUrl(path, expiresIn);

    if (error) {
        console.error('Signed URL error:', error.message);
        return null;
    }

    return data.signedUrl;
}

/**
 * Upload a scanned note image to private 'notes' Supabase Storage bucket.
 * Files are stored at notes/{userId}/{filename} where the first folder is the owner's UUID.
 * Returns the storage path (e.g. "{userId}/note_12345.jpg") on success, or null on failure.
 */
export async function uploadScanImage(
    localUri: string,
    fileName?: string
): Promise<string | null> {
    try {
        const { data: userData } = await supabase.auth.getUser();
        const userId = userData?.user?.id;
        if (!userId) {
            console.error('uploadScanImage: no authenticated user');
            return null;
        }

        const fileExt = localUri.split('.').pop()?.toLowerCase() || 'jpg';
        const name = fileName || `note_${Date.now()}`;
        const filePath = `${userId}/${name}.${fileExt}`;

        const base64 = await FileSystem.readAsStringAsync(localUri, {
            encoding: 'base64',
        });

        const contentType = fileExt === 'png'
            ? 'image/png'
            : fileExt === 'webp'
                ? 'image/webp'
                : fileExt === 'pdf'
                    ? 'application/pdf'
                    : 'image/jpeg';

        const { error } = await supabase.storage
            .from('notes')
            .upload(filePath, decode(base64), {
                contentType,
                upsert: true,
            });

        if (error) {
            console.error('Note upload error:', error.message);
            return null;
        }

        return filePath;
    } catch (err) {
        console.error('Note upload exception:', err);
        return null;
    }
}

/**
 * Extracts the storage path from a raw path or legacy URL.
 * e.g. "userId/note_123.jpg" -> "userId/note_123.jpg"
 * or "https://.../notes/userId/note_123.jpg" -> "userId/note_123.jpg"
 * or "https://.../avatars/userId/scans/note_123.jpg" -> null (legacy avatar)
 */
export function extractNoteStoragePath(pathOrUrl?: string | null): string | null {
    if (!pathOrUrl) return null;
    const clean = pathOrUrl.split('?')[0];

    // If it's already a clean storage path like "uuid/filename.jpg"
    const pathMatch = clean.match(/^([0-9a-fA-F-]+)\/([^/]+)$/);
    if (pathMatch) return clean;

    // If it's a URL pointing to the 'notes' bucket
    const notesUrlMatch = clean.match(/\/notes\/([^?]+)/);
    if (notesUrlMatch) return decodeURIComponent(notesUrlMatch[1]);

    return null;
}

/**
 * Get a signed URL for a private note in the 'notes' bucket.
 * If pathOrUrl is already a direct local file:// URI, Unsplash URL, or legacy URL,
 * returns it as-is.
 */
export async function getNoteSignedUrl(
    pathOrUrl?: string | null,
    expiresIn = 3600
): Promise<string | null> {
    if (!pathOrUrl) return null;

    // Local file URIs or external images
    if (pathOrUrl.startsWith('file://') || pathOrUrl.startsWith('content://')) {
        return pathOrUrl;
    }
    if (pathOrUrl.includes('images.unsplash.com')) {
        return pathOrUrl;
    }
    // Existing active signed URLs
    if (pathOrUrl.includes('token=')) {
        return pathOrUrl;
    }

    const storagePath = extractNoteStoragePath(pathOrUrl);
    if (!storagePath) {
        // Fallback for legacy public avatar URLs during migration
        return pathOrUrl;
    }

    try {
        const { data, error } = await supabase.storage
            .from('notes')
            .createSignedUrl(storagePath, expiresIn);

        if (error) {
            console.warn('Note signed URL error:', error.message);
            return null;
        }
        return data?.signedUrl || null;
    } catch (e) {
        console.warn('Error creating note signed URL:', e);
        return null;
    }
}

/**
 * Batch resolve signed URLs for an array of paths or URLs.
 * Returns a map of original path/URL -> signedUrl.
 */
export async function getNoteSignedUrls(
    pathsOrUrls: string[],
    expiresIn = 3600
): Promise<Record<string, string>> {
    const result: Record<string, string> = {};
    if (!pathsOrUrls || pathsOrUrls.length === 0) return result;

    const pathsToFetch: { original: string; cleanPath: string }[] = [];

    for (const item of pathsOrUrls) {
        if (!item) continue;
        if (item.startsWith('file://') || item.startsWith('content://') || item.includes('images.unsplash.com') || item.includes('token=')) {
            result[item] = item;
            continue;
        }
        const storagePath = extractNoteStoragePath(item);
        if (storagePath) {
            pathsToFetch.push({ original: item, cleanPath: storagePath });
        } else {
            // Legacy URL
            result[item] = item;
        }
    }

    if (pathsToFetch.length === 0) return result;

    try {
        const uniqueCleanPaths = Array.from(new Set(pathsToFetch.map(p => p.cleanPath)));
        const { data, error } = await supabase.storage
            .from('notes')
            .createSignedUrls(uniqueCleanPaths, expiresIn);

        if (!error && data) {
            const cleanToSigned: Record<string, string> = {};
            data.forEach((entry) => {
                if (entry.signedUrl && !entry.error) {
                    cleanToSigned[entry.path || ''] = entry.signedUrl;
                }
            });

            for (const { original, cleanPath } of pathsToFetch) {
                if (cleanToSigned[cleanPath]) {
                    result[original] = cleanToSigned[cleanPath];
                }
            }
        }
    } catch (e) {
        console.warn('Batch signed URL generation failed:', e);
    }

    return result;
}

/**
 * Delete one or more note files from the private 'notes' bucket.
 */
export async function deleteNoteFiles(pathsOrUrls: string[]): Promise<boolean> {
    try {
        const cleanPaths = pathsOrUrls
            .map(extractNoteStoragePath)
            .filter((p): p is string => Boolean(p));

        if (cleanPaths.length === 0) return true;

        const { error } = await supabase.storage
            .from('notes')
            .remove(cleanPaths);

        if (error) {
            console.error('Error deleting note files:', error.message);
            return false;
        }
        return true;
    } catch (e) {
        console.error('Exception deleting note files:', e);
        return false;
    }
}

/**
 * Deletes all note files belonging to a specific user in the 'notes' bucket.
 * Called during account deletion.
 */
export async function deleteUserNotes(userId: string): Promise<boolean> {
    try {
        const { data: files, error: listError } = await supabase.storage
            .from('notes')
            .list(userId);

        if (listError || !files || files.length === 0) return true;

        const filePaths = files.map((f) => `${userId}/${f.name}`);
        const { error: removeError } = await supabase.storage
            .from('notes')
            .remove(filePaths);

        if (removeError) {
            console.error('Error removing user note files:', removeError.message);
            return false;
        }
        return true;
    } catch (e) {
        console.error('Exception deleting user notes:', e);
        return false;
    }
}
