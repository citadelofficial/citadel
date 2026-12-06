import type { SFSymbol } from 'expo-symbols';
import type { Ionicons } from '@expo/vector-icons';
import type { ClassData } from '../types';

export type ClassCoverFamily =
  | 'science'
  | 'math'
  | 'english'
  | 'history'
  | 'languages'
  | 'tech'
  | 'arts'
  | 'pe'
  | 'other';

export interface ClassCoverMeta {
  family: ClassCoverFamily;
  color: string;
  symbol: SFSymbol;
  fallbackIcon: keyof typeof Ionicons.glyphMap;
}

export interface CourseSymbolRule {
  match: RegExp;
  symbol: SFSymbol;
  family: ClassCoverFamily;
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
}

export const CLASS_COVER_META: Record<ClassCoverFamily, ClassCoverMeta> = {
  science: {
    family: 'science',
    color: '#3F5E4B',
    symbol: 'flask',
    fallbackIcon: 'flask-outline',
  },
  math: {
    family: 'math',
    color: '#2E4258',
    symbol: 'function',
    fallbackIcon: 'calculator-outline',
  },
  english: {
    family: 'english',
    color: '#730A0A',
    symbol: 'book',
    fallbackIcon: 'book-outline',
  },
  history: {
    family: 'history',
    color: '#8A6326',
    symbol: 'building.columns',
    fallbackIcon: 'library-outline',
  },
  languages: {
    family: 'languages',
    color: '#5A2C4C',
    symbol: 'character.bubble',
    fallbackIcon: 'chatbubble-ellipses-outline',
  },
  tech: {
    family: 'tech',
    color: '#1F1D1D',
    symbol: 'chevron.left.forwardslash.chevron.right',
    fallbackIcon: 'code-slash-outline',
  },
  arts: {
    family: 'arts',
    color: '#A0533A',
    symbol: 'paintpalette',
    fallbackIcon: 'color-palette-outline',
  },
  pe: {
    family: 'pe',
    color: '#55606B',
    symbol: 'figure.run',
    fallbackIcon: 'walk-outline',
  },
  other: {
    family: 'other',
    color: '#55606B',
    symbol: 'books.vertical',
    fallbackIcon: 'library-outline',
  },
};

/**
 * Ordered list of course-specific SF Symbols (first match wins).
 * Evaluated against lowercase title after stripping leading program prefixes.
 */
export const COURSE_SYMBOLS: CourseSymbolRule[] = [
  // ── History / social studies (#8A6326) ───────────────────────────
  {
    match: /art hist/,
    symbol: 'photo.artframe',
    family: 'history',
    fallbackIcon: 'images-outline',
  },
  {
    match: /u\.?\s*s\.?\s*hist|apush|united states hist|american hist/,
    symbol: 'flag',
    family: 'history',
    fallbackIcon: 'flag-outline',
  },
  {
    match: /world hist|ap world|world civ/,
    symbol: 'globe.americas',
    family: 'history',
    fallbackIcon: 'globe-outline',
  },
  {
    match: /euro/,
    symbol: 'globe.europe.africa',
    family: 'history',
    fallbackIcon: 'globe-outline',
  },
  {
    match: /gov|politic|civics/,
    symbol: 'building.columns',
    family: 'history',
    fallbackIcon: 'library-outline',
  },
  {
    match: /(?:^|[^a-z])macro|micro(?!bio)|econ/,
    symbol: 'chart.line.uptrend.xyaxis',
    family: 'history',
    fallbackIcon: 'trending-up-outline',
  },
  {
    match: /psych/,
    symbol: 'brain.head.profile',
    family: 'history',
    fallbackIcon: 'bulb-outline',
  },
  {
    match: /human geo|geograph/,
    symbol: 'map',
    family: 'history',
    fallbackIcon: 'map-outline',
  },
  {
    match: /sociol/,
    symbol: 'person.3',
    family: 'history',
    fallbackIcon: 'people-outline',
  },

  // ── Science (#3F5E4B) ────────────────────────────────────────────
  {
    match: /environ|apes|earth|geolog/,
    symbol: 'globe.americas.fill',
    family: 'science',
    fallbackIcon: 'earth-outline',
  },
  {
    match: /physics/,
    symbol: 'atom',
    family: 'science',
    fallbackIcon: 'planet-outline',
  },
  {
    match: /chem/,
    symbol: 'flask',
    family: 'science',
    fallbackIcon: 'flask-outline',
  },
  {
    match: /bio|anatomy|physiol/,
    symbol: 'leaf',
    family: 'science',
    fallbackIcon: 'leaf-outline',
  },
  {
    match: /astro/,
    symbol: 'moon.stars',
    family: 'science',
    fallbackIcon: 'moon-outline',
  },

  // ── Math (#2E4258) ───────────────────────────────────────────────
  {
    match: /trig|pre-?calc/,
    symbol: 'waveform.path',
    family: 'math',
    fallbackIcon: 'pulse-outline',
  },
  {
    match: /calc/,
    symbol: 'function',
    family: 'math',
    fallbackIcon: 'calculator-outline',
  },
  {
    match: /stat|probab/,
    symbol: 'chart.bar',
    family: 'math',
    fallbackIcon: 'bar-chart-outline',
  },
  {
    match: /geometry/,
    symbol: 'triangle',
    family: 'math',
    fallbackIcon: 'shapes-outline',
  },
  {
    match: /algebra|math/,
    symbol: 'x.squareroot',
    family: 'math',
    fallbackIcon: 'calculator-outline',
  },

  // ── English (#730A0A) ── before World Languages ──────────────────
  {
    match: /lang(uage)? (and|&) comp|eng(lish)? lang|ap lang/,
    symbol: 'text.quote',
    family: 'english',
    fallbackIcon: 'chatbox-ellipses-outline',
  },
  {
    match: /\blit\b|literature/,
    symbol: 'book',
    family: 'english',
    fallbackIcon: 'book-outline',
  },
  {
    match: /writing|journal/,
    symbol: 'pencil.and.outline',
    family: 'english',
    fallbackIcon: 'create-outline',
  },
  {
    match: /english|\beng\b/,
    symbol: 'book.closed',
    family: 'english',
    fallbackIcon: 'book-outline',
  },

  // ── World languages (#5A2C4C) ────────────────────────────────────
  {
    match: /spanish|french|german|latin|chinese|japanese|arabic|italian|korean|russian|\basl\b/,
    symbol: 'character.bubble',
    family: 'languages',
    fallbackIcon: 'chatbubble-ellipses-outline',
  },

  // ── CS / engineering / tech (#1F1D1D) ────────────────────────────
  {
    match: /cyber/,
    symbol: 'lock.shield',
    family: 'tech',
    fallbackIcon: 'shield-checkmark-outline',
  },
  {
    match: /engineer|robot/,
    symbol: 'gearshape.2',
    family: 'tech',
    fallbackIcon: 'cog-outline',
  },
  {
    match: /\bai\b|machine learn|data sci/,
    symbol: 'cpu',
    family: 'tech',
    fallbackIcon: 'hardware-chip-outline',
  },
  {
    match: /\bcs\b|comput|program|software|coding/,
    symbol: 'chevron.left.forwardslash.chevron.right',
    family: 'tech',
    fallbackIcon: 'code-slash-outline',
  },

  // ── Arts / music / theater (#A0533A) ─────────────────────────────
  {
    match: /music|band|orchestra|choir|chorus/,
    symbol: 'music.note',
    family: 'arts',
    fallbackIcon: 'musical-notes-outline',
  },
  {
    match: /theat|drama/,
    symbol: 'theatermasks',
    family: 'arts',
    fallbackIcon: 'happy-outline',
  },
  {
    match: /photo/,
    symbol: 'camera',
    family: 'arts',
    fallbackIcon: 'camera-outline',
  },
  {
    match: /\bart\b|arts|draw|paint|design/,
    symbol: 'paintpalette',
    family: 'arts',
    fallbackIcon: 'color-palette-outline',
  },

  // ── PE / health (#55606B) ────────────────────────────────────────
  {
    match: /\bpe\b|physical ed|gym|fitness|weight/,
    symbol: 'figure.run',
    family: 'pe',
    fallbackIcon: 'walk-outline',
  },
  {
    match: /health/,
    symbol: 'heart.text.square',
    family: 'pe',
    fallbackIcon: 'heart-outline',
  },

  // ── Other (#55606B) ──────────────────────────────────────────────
  {
    match: /debate|speech/,
    symbol: 'megaphone',
    family: 'other',
    fallbackIcon: 'megaphone-outline',
  },
  {
    match: /research|seminar|capstone/,
    symbol: 'magnifyingglass',
    family: 'other',
    fallbackIcon: 'search-outline',
  },
];

const FALLBACK_FAMILY_KEYWORDS: { family: ClassCoverFamily; keywords: string[] }[] = [
  {
    family: 'science',
    keywords: ['science', 'anatomy', 'life science', 'zoology', 'botany', 'ecology', 'biochem'],
  },
  {
    family: 'history',
    keywords: ['history', 'social studies', 'philosophy', 'ethics', 'logic', 'religion', 'theology'],
  },
  {
    family: 'languages',
    keywords: ['language', 'foreign language', 'linguistics', 'español', 'français', 'deutsch', '中文', '日本語'],
  },
];

/** Legacy default stock Unsplash URLs & photo IDs that should auto-migrate to SF Symbol covers. */
const LEGACY_DEFAULT_UNSPLASH_URLS = new Set<string>([
  'https://images.unsplash.com/photo-1530026405186-ed1f139313f8?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1603126857599-f6e157fa2fe6?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1462331940025-496dfbfc7564?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1635372722656-389f87a941b7?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1509228468518-180dd4864904?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1461749280684-dccba630e2f6?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1455390582262-044cdead277a?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1524578271613-d550eacf6090?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1457369804613-52c61a468e7d?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1569974507005-6dc61f97fb5c?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1524492412937-b28074a5d7da?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1467269204594-9661b134dd2b?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1461360370896-922624d12a74?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1541872703-74c5e44368f9?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1507413245164-6160d8298b31?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1526778548025-fa2f459cd5c1?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1543783207-ec64e4d95325?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1515542622106-78bda8ba0e5b?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1547981609-4b6bfe67ca0b?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1528360983277-13d401cdc186?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1543109740-4bdb38fda756?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1541367777708-7905fe3296c0?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1507838153414-b4b713384a76?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1503095396549-807759245b35?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1507679799987-c73779587ccf?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1481627834876-b7833e8f5570?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1504052434569-70ad5836ab65?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=600&h=500&fit=crop',
  'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1488190211105-8b0e65b80b4e?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=800&h=600&fit=crop',
  'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?w=800&h=600&fit=crop',
]);

const LEGACY_DEFAULT_UNSPLASH_IDS = new Set<string>(
  Array.from(LEGACY_DEFAULT_UNSPLASH_URLS)
    .map((url) => url.match(/photo-[a-zA-Z0-9-]+/)?.[0] || '')
    .filter(Boolean)
);

/**
 * Strips leading program prefixes (AET, AOS, ACL, DE, Honors, H, IB) while
 * preserving AP for course-specific symbol matching.
 */
export function normalizeCourseTitleForCover(title: string): string {
  return (title || '')
    .trim()
    .replace(/^(?:(?:aet|aos|acl|de|honors|h|ib)\b[\s:.-]*)+/i, '')
    .toLowerCase()
    .trim();
}

/** Resolves the course-specific symbol and subject family metadata for a class title. */
export function getCourseCoverMeta(
  title: string,
  overrideFamily?: ClassCoverFamily | null
): ClassCoverMeta {
  const cleaned = normalizeCourseTitleForCover(title);
  if (cleaned) {
    for (const rule of COURSE_SYMBOLS) {
      if (rule.match.test(cleaned)) {
        const family = overrideFamily ?? rule.family;
        const familyMeta = CLASS_COVER_META[family];
        return {
          family,
          color: familyMeta.color,
          symbol: rule.symbol,
          fallbackIcon: rule.fallbackIcon ?? familyMeta.fallbackIcon,
        };
      }
    }

    for (const group of FALLBACK_FAMILY_KEYWORDS) {
      if (group.keywords.some((kw) => cleaned.includes(kw))) {
        const family = overrideFamily ?? group.family;
        const familyMeta = CLASS_COVER_META[family];
        return familyMeta;
      }
    }
  }

  return CLASS_COVER_META[overrideFamily ?? 'other'];
}

/** Resolves the subject cover family for a class title. */
export function getClassCoverFamily(title: string): ClassCoverFamily {
  return getCourseCoverMeta(title).family;
}

/** Returns `cover:<family>` for a given class title. */
export function getClassCoverKey(title: string): string {
  return `cover:${getClassCoverFamily(title)}`;
}

/** Parses `cover:<family>` if valid, otherwise returns null. */
export function parseClassCoverFamily(image: string | undefined | null): ClassCoverFamily | null {
  if (!image || typeof image !== 'string') return null;
  const trimmed = image.trim();
  if (!trimmed.startsWith('cover:')) return null;
  const family = trimmed.slice(6) as ClassCoverFamily;
  return family in CLASS_COVER_META ? family : null;
}

/** Returns true if `image` is one of the legacy default stock Unsplash URLs. */
export function isDefaultStockImage(image: string | undefined | null): boolean {
  if (!image || typeof image !== 'string') return false;
  const trimmed = image.trim();
  if (LEGACY_DEFAULT_UNSPLASH_URLS.has(trimmed)) return true;
  if (!trimmed.includes('images.unsplash.com/photo-')) return false;
  const photoId = trimmed.match(/photo-[a-zA-Z0-9-]+/)?.[0];
  return Boolean(photoId && LEGACY_DEFAULT_UNSPLASH_IDS.has(photoId));
}

/** Returns true when `image` is a real custom user photo (non-stock http(s) URL or storage URI). */
export function isCustomClassPhoto(image: string | undefined | null): boolean {
  if (!image || typeof image !== 'string') return false;
  const trimmed = image.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('cover:')) return false;
  if (trimmed.startsWith('file://') || trimmed.startsWith('content://')) return false;
  if (isDefaultStockImage(trimmed)) return false;
  return true;
}

/** Returns the default cover key for a class title. */
export function getClassImage(title: string): string {
  return getClassCoverKey(title);
}

const WORD_NUMBERS: Record<string, number> = {
  first: 1, '1st': 1,
  second: 2, '2nd': 2,
  third: 3, '3rd': 3,
  fourth: 4, '4th': 4,
  fifth: 5, '5th': 5,
  sixth: 6, '6th': 6,
  seventh: 7, '7th': 7,
  eighth: 8, '8th': 8,
  ninth: 9, '9th': 9,
  tenth: 10, '10th': 10,
};

/**
 * Extract block/period number from strings like "Block 1", "7th Block", "Period 3", "First Block"
 */
export function parseBlockNumber(block: string | undefined | null): number | null {
  if (!block) return null;
  const str = block.toLowerCase().trim();

  // Check digits first: e.g. "Block 1", "7th Block", "Period 3", "1"
  const digitMatch = str.match(/\d+/);
  if (digitMatch) {
    return parseInt(digitMatch[0], 10);
  }

  // Check word numbers: e.g. "first block", "seventh block"
  for (const [word, val] of Object.entries(WORD_NUMBERS)) {
    if (str.includes(word)) {
      return val;
    }
  }

  return null;
}

/**
 * Sort classes chronologically by their block/period (Block 1 -> Block 2 -> ... -> Block 8).
 */
export function sortClassesByBlock(classes: ClassData[]): ClassData[] {
  return [...classes].sort((a, b) => {
    const numA = parseBlockNumber(a.block);
    const numB = parseBlockNumber(b.block);

    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA - numB;
    } else if (numA !== null) {
      return -1; // Classes with parsed block numbers come first
    } else if (numB !== null) {
      return 1;
    }

    // Secondary sort: alphabetical by block string, then by title
    const blockCompare = (a.block || '').localeCompare(b.block || '');
    if (blockCompare !== 0) return blockCompare;
    return (a.title || '').localeCompare(b.title || '');
  });
}

/**
 * Ensures a class always has either a real custom photo URL or a subject cover key (`cover:<family>`).
 * Automatically converts empty, file:// URIs, and legacy default Unsplash URLs to `cover:<family>`.
 */
export function resolveClassImage(image: string | undefined | null, title: string): string {
  if (isCustomClassPhoto(image)) {
    return image!.trim();
  }
  const existingCover = parseClassCoverFamily(image);
  if (existingCover) {
    return `cover:${existingCover}`;
  }
  return getClassCoverKey(title);
}
