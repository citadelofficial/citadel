import { supabase } from './supabase';
import { colors } from '../theme';
import { resolveClassImage } from '../data/classImages';
import type { ClassData } from '../types';

export type ExistingClassMatch = {
  title: string;
  block: string;
  teacher: string;
  school: string;
  class_code: string;
};

/** Generates a human-friendly class code from the course title + random 4-char suffix. */
export function makeClassCode(title: string): string {
  const prefix =
    title
      .replace(/[^A-Za-z0-9 ]/g, '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'CL';
  const suffix = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(2, 6);
  return `${prefix}-${suffix}`;
}

/** Normalizes a class code by stripping punctuation and uppercasing. */
export function normalizeClassCode(code: string): string {
  return code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export type ClaimClassCodeResult = {
  code: string;
  joinedExisting: boolean;
};

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === 'PGRST202' || err.code === '42883') return true;
  return /could not find the function|does not exist/i.test(err.message || '');
}

/**
 * Generates and atomically claims an unused class code via `claim_class_code_v2`
 * (falling back to `claim_class_code` only if v2 has not yet been deployed).
 * If an existing class at the same school/block/teacher already exists on the
 * server, returns `{ code, joinedExisting: true }` so the caller joins it instead.
 */
export async function claimNewClassCode(meta: {
  title: string;
  block: string;
  teacher: string;
  school: string;
}): Promise<ClaimClassCodeResult | null> {
  let useLegacy = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = makeClassCode(meta.title);
    const params = {
      p_code: candidate,
      p_title: meta.title,
      p_block: meta.block,
      p_teacher: meta.teacher,
      p_school: meta.school,
    };
    try {
      if (!useLegacy) {
        const { data, error } = await supabase.rpc('claim_class_code_v2', params);
        if (!error) {
          if (typeof data === 'string' && data.trim()) {
            const returned = data.trim();
            const joinedExisting =
              normalizeClassCode(returned) !== normalizeClassCode(candidate);
            return { code: returned, joinedExisting };
          }
          continue;
        }
        if (!isMissingRpcError(error)) {
          return null;
        }
        useLegacy = true;
      }

      const { data: legacyData, error: legacyError } = await supabase.rpc(
        'claim_class_code',
        params
      );
      if (legacyError) {
        return null;
      }
      if (legacyData === true) {
        return { code: candidate, joinedExisting: false };
      }
    } catch {
      return null;
    }
  }
  return null;
}

/** Looks up matching classes already registered at the same school with the same title and teacher. */
export async function findExistingClasses(
  school: string,
  title: string,
  teacher: string
): Promise<ExistingClassMatch[]> {
  const cleanSchool = school.trim();
  const cleanTitle = title.trim();
  const cleanTeacher = teacher.trim();
  if (!cleanSchool || !cleanTitle || !cleanTeacher) return [];

  try {
    const { data, error } = await supabase.rpc('find_existing_classes', {
      p_school: cleanSchool,
      p_title: cleanTitle,
      p_teacher: cleanTeacher,
    });
    if (error || !Array.isArray(data)) return [];
    return data as ExistingClassMatch[];
  } catch {
    return [];
  }
}

/** Returns the active member count from `class_members` for a class code, or null on failure. */
export async function getClassMemberCount(rawCode: string): Promise<number | null> {
  const normalized = normalizeClassCode(rawCode);
  if (!normalized) return null;
  try {
    const { count, error } = await supabase
      .from('class_members')
      .select('user_id', { count: 'exact', head: true })
      .eq('class_code', normalized);
    if (error || typeof count !== 'number') return null;
    return count;
  } catch {
    return null;
  }
}

/** Looks up a class by code via RPC and registers membership in `class_members`. */
export async function lookupClassByCode(
  rawCode: string,
  userName?: string
): Promise<ClassData | null> {
  const normalized = normalizeClassCode(rawCode);
  if (!normalized) return null;

  const { data: classData, error } = await supabase.rpc('lookup_class_code', {
    p_code: rawCode.trim(),
  });
  if (error || !classData) return null;

  await supabase.rpc('join_class', { code: normalized });
  const memberCount = await getClassMemberCount(normalized);

  const meta = classData as Record<string, any>;
  return {
    id: Date.now().toString(),
    title: String(meta.title || ''),
    description: '',
    block: String(meta.block || ''),
    color: colors.maroon,
    image: resolveClassImage(undefined, String(meta.title || '')),
    classCode: String(meta.classCode || normalized),
    teacher: meta.teacher ? String(meta.teacher) : undefined,
    school: meta.school ? String(meta.school) : undefined,
    units: [],
    files: [],
    documents: 0,
    apPracticeTests: [],
    classmates: memberCount !== null && memberCount > 0 ? memberCount : 1,
    classmateNames: userName ? [userName] : [],
  };
}
