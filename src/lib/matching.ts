const TEACHER_HONORIFICS = new Set([
  'mr',
  'mrs',
  'ms',
  'miss',
  'mx',
  'dr',
  'prof',
  'coach',
  'sr',
  'sra',
  'srta',
  'mme',
  'mlle',
  'herr',
  'frau',
]);

export interface NormalizedTeacher {
  last: string;
  firstInitial: string;
}

function cleanTeacherSegment(segment: string): string[] {
  return segment
    .toLowerCase()
    // Keep letters and whitespace; join hyphenated names like Smith-Lee -> smithlee
    .replace(/[-'’]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && !TEACHER_HONORIFICS.has(token));
}

/**
 * Normalizes a teacher's name into `{ last, firstInitial }` by stripping
 * honorifics/punctuation and handling both "First Last" and "Last, First" formats.
 */
export function normalizeTeacher(name: string): NormalizedTeacher {
  const raw = (name || '').trim();
  if (!raw) return { last: '', firstInitial: '' };

  if (raw.includes(',')) {
    const commaIdx = raw.indexOf(',');
    const lastTokens = cleanTeacherSegment(raw.slice(0, commaIdx));
    const firstTokens = cleanTeacherSegment(raw.slice(commaIdx + 1));
    const last = lastTokens[lastTokens.length - 1] || '';
    const firstInitial = firstTokens[0]?.[0] || '';
    if (last) {
      return { last, firstInitial };
    }
  }

  const tokens = cleanTeacherSegment(raw);
  if (tokens.length === 0) return { last: '', firstInitial: '' };
  if (tokens.length === 1) return { last: tokens[0], firstInitial: '' };

  return {
    last: tokens[tokens.length - 1],
    firstInitial: tokens[0][0] || '',
  };
}

/**
 * Returns true when two teacher names share the same normalized last name and
 * do not have conflicting first initials (missing initial on either side is ok).
 */
export function teachersMatch(a: string, b: string): boolean {
  const normA = normalizeTeacher(a);
  const normB = normalizeTeacher(b);
  if (!normA.last || !normB.last) return false;
  if (normA.last !== normB.last) return false;
  if (normA.firstInitial && normB.firstInitial && normA.firstInitial !== normB.firstInitial) {
    return false;
  }
  return true;
}

const TITLE_SYNONYMS: Record<string, string> = {
  calc: 'calculus',
  chem: 'chemistry',
  bio: 'biology',
  gov: 'government',
  govt: 'government',
  lang: 'language',
  lit: 'literature',
  hist: 'history',
  eng: 'english',
  stats: 'statistics',
  stat: 'statistics',
  precalc: 'precalculus',
  precalculus: 'precalculus',
  hon: 'honors',
  h: 'honors',
  honors: 'honors',
};

const MODIFIER_TOKENS = new Set(['ap', 'ib', 'honors', 'cp', 'de', 'regular', 'standard']);
const VARIANT_TOKENS = new Set(['1', '2', '3', '4', 'i', 'ii', 'iii', 'iv', 'ab', 'bc', 'a', 'b', 'c']);
const FILLER_TOKENS = new Set(['of', 'and', 'the', 'to', 'in', 'for']);

/** Lowercase, punctuation-free, collapsed key for class-name matching. */
export function titleKey(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeTitleTokens(title: string): Set<string> {
  const prepped = (title || '')
    .toLowerCase()
    .replace(/\bpre[\s-]*calc(?:ulus)?\b/g, 'precalculus')
    .replace(/\bu\.?\s*s\.?\b/g, 'us')
    .replace(/\bapush\b/g, 'ap us history')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!prepped) return new Set();

  const out = new Set<string>();
  for (const rawToken of prepped.split(/\s+/)) {
    if (!rawToken || FILLER_TOKENS.has(rawToken)) continue;
    out.add(TITLE_SYNONYMS[rawToken] || rawToken);
  }
  return out;
}

/**
 * Compares two course titles by normalized token overlap, treating common subject
 * and level abbreviations identically while keeping distinct levels (e.g. AB vs BC) separate.
 */
export function titlesSimilar(a: string, b: string): boolean {
  const keyA = titleKey(a);
  const keyB = titleKey(b);
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;

  const tokensA = normalizeTitleTokens(a);
  const tokensB = normalizeTitleTokens(b);
  if (tokensA.size === 0 || tokensB.size === 0) return false;

  const variantsA = Array.from(tokensA).filter((t) => VARIANT_TOKENS.has(t));
  const variantsB = Array.from(tokensB).filter((t) => VARIANT_TOKENS.has(t));
  if (variantsA.length > 0 && variantsB.length > 0) {
    const sharesVariant = variantsA.some((v) => tokensB.has(v));
    if (!sharesVariant) return false;
  }

  let sharedCount = 0;
  let sharedCoreCount = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      sharedCount += 1;
      if (!MODIFIER_TOKENS.has(token)) {
        sharedCoreCount += 1;
      }
    }
  }

  if (sharedCoreCount === 0) return false;
  const minSize = Math.min(tokensA.size, tokensB.size);
  return sharedCount / minSize >= 0.5;
}

/** Normalizes a school name ignoring casing, punctuation, and "High School"/"HS"/"Academy" suffixes. */
export function normalizeSchoolKey(name: string): string {
  const cleaned = (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const stripped = cleaned.replace(/(?:\s+(?:high\s+school|hs|academy))+\s*$/i, '').trim();
  return stripped || cleaned;
}

/** Finds the matching school in the user's saved schools list, if any. */
export function findMatchingUserSchool(
  detectedSchool: string | null | undefined,
  userSchools: string[]
): string | null {
  const targetKey = normalizeSchoolKey(detectedSchool || '');
  if (!targetKey) return null;

  for (const school of userSchools) {
    const key = normalizeSchoolKey(school);
    if (key && key === targetKey) {
      return school;
    }
  }
  return null;
}

/**
 * Resolves a single parsed class's school in priority order:
 * class.school ?? top-level school ?? (user's sole school when they have 1).
 * Returns the matched user school, or null if unknown / not on the user's profile.
 */
export function resolveScheduleClassSchool(
  classSchool: string | null | undefined,
  topLevelSchool: string | null | undefined,
  userSchools: string[]
): { resolvedSchool: string | null; rawCandidate: string | null } {
  const cleanClass = (classSchool || '').trim() || null;
  const cleanTop = (topLevelSchool || '').trim() || null;
  const candidate = cleanClass ?? cleanTop ?? (userSchools.length === 1 ? userSchools[0] : null);
  if (!candidate) {
    return { resolvedSchool: null, rawCandidate: null };
  }
  const matched = findMatchingUserSchool(candidate, userSchools);
  return {
    resolvedSchool: matched,
    rawCandidate: matched || candidate,
  };
}

/** Extracts the integer period/block number from "Block 3", "3", 3, or null. */
export function blockNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  const match = String(value).match(/\d+/);
  return match ? Number(match[0]) : null;
}

export type MatchableClassFields = {
  title: string;
  teacher?: string | null;
  block?: string | number | null;
};

/**
 * Matches a candidate class against a stored class at the same school using 4 tiers:
 * a) Teacher & block known on both sides: same teacher + same block (title ignored).
 *    Same teacher + different block is never a match.
 * b) Block known on both sides, teacher missing on either side: same block + titlesSimilar.
 * c) Block unknown on either side with teacher known on both: teachersMatch + titlesSimilar.
 * d) Neither block nor paired teacher: exact titleKey match.
 */
export function classesMatchTiered(
  candidate: MatchableClassFields,
  stored: MatchableClassFields
): boolean {
  const blockA = blockNumber(candidate.block);
  const blockB = blockNumber(stored.block);
  const teacherA = candidate.teacher || '';
  const teacherB = stored.teacher || '';
  const hasTeacherA = Boolean(normalizeTeacher(teacherA).last);
  const hasTeacherB = Boolean(normalizeTeacher(teacherB).last);

  if (blockA !== null && blockB !== null) {
    if (blockA !== blockB) return false;
    if (hasTeacherA && hasTeacherB) {
      return teachersMatch(teacherA, teacherB);
    }
    return titlesSimilar(candidate.title, stored.title);
  }

  if (hasTeacherA && hasTeacherB) {
    return teachersMatch(teacherA, teacherB) && titlesSimilar(candidate.title, stored.title);
  }

  const keyA = titleKey(candidate.title);
  const keyB = titleKey(stored.title);
  return Boolean(keyA) && keyA === keyB;
}
