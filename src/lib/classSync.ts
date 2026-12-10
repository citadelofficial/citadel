import type { ClassData } from '../types';

export const MAX_TOMBSTONE_IDS = 500;

/** Normalized unit title key used for unit tombstones and peer matching. */
export function normalizeTombstoneUnitTitle(title: string): string {
  return (title || '').toLowerCase().trim();
}

/** Appends tombstone IDs without duplicates, retaining only the newest 500 entries. */
export function appendTombstones<T extends string | number>(
  existing: T[] | undefined,
  toAdd: T[],
): T[] {
  if (toAdd.length === 0) return existing ? existing.slice(-MAX_TOMBSTONE_IDS) : [];
  const addSet = new Set(toAdd);
  const merged = (existing || []).filter((id) => !addSet.has(id));
  for (const id of toAdd) {
    if (!merged.includes(id)) merged.push(id);
  }
  return merged.slice(-MAX_TOMBSTONE_IDS);
}

/** Merges new tombstone IDs into a class's deleted record while capping each list at 500. */
export function withDeletedTombstones(
  cls: ClassData,
  patch: {
    notes?: number[];
    quizzes?: number[];
    files?: (string | number)[];
    apTests?: number[];
    units?: string[];
  },
): NonNullable<ClassData['deleted']> {
  const prev = cls.deleted || {};
  return {
    ...prev,
    ...(patch.notes !== undefined
      ? { notes: appendTombstones(prev.notes, patch.notes) }
      : {}),
    ...(patch.quizzes !== undefined
      ? { quizzes: appendTombstones(prev.quizzes, patch.quizzes) }
      : {}),
    ...(patch.files !== undefined
      ? { files: appendTombstones(prev.files, patch.files) }
      : {}),
    ...(patch.apTests !== undefined
      ? { apTests: appendTombstones(prev.apTests, patch.apTests) }
      : {}),
    ...(patch.units !== undefined
      ? {
          units: appendTombstones(
            (prev.units || []).map(normalizeTombstoneUnitTitle),
            patch.units.map(normalizeTombstoneUnitTitle).filter(Boolean),
          ),
        }
      : {}),
  };
}
