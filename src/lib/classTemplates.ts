import type { APCourseFramework } from '../data/apCourseFrameworks';
import type { UnitData } from '../types';

/**
 * Subject templates picked automatically from a class name.
 * They only seed starter units and the class description; everything stays
 * editable from Edit Class.
 */
export type ClassTemplateId = 'math' | 'science' | 'history' | 'writing' | 'default';

export const CLASS_TEMPLATES: { id: ClassTemplateId; label: string }[] = [
  { id: 'math', label: 'Math' },
  { id: 'science', label: 'Science' },
  { id: 'history', label: 'History' },
  { id: 'writing', label: 'Writing' },
  { id: 'default', label: 'General' },
];

const TEMPLATE_UNITS: Record<ClassTemplateId, string[]> = {
  math: ['Unit 1: Foundations', 'Unit 2: Equations & Functions', 'Unit 3: Applications'],
  science: ['Unit 1: Foundations', 'Unit 2: Core Concepts', 'Unit 3: Applications'],
  history: ['Unit 1: Origins', 'Unit 2: Key Events', 'Unit 3: Modern Era'],
  writing: ['Unit 1: Foundations', 'Unit 2: Analysis', 'Unit 3: Composition'],
  default: ['Unit 1', 'Unit 2', 'Unit 3'],
};

const MATH_WORDS = /\b(calc|calculus|algebra|precalc|pre-calc|stats|statistics|geometry|trig|trigonometry|math|arithmetic)\b/;
const SCIENCE_WORDS = /\b(chem|chemistry|bio|biology|physics|science|anatomy|astronomy|environmental)\b/;
const HISTORY_WORDS = /\b(history|gov|government|econ|economics|civics|geography|social studies)\b/;
const WRITING_WORDS = /\b(english|lang|language|lit|literature|writing|composition|rhetoric)\b/;

/** Picks a subject template from a class name (case-insensitive). */
export function pickClassTemplate(title: string): ClassTemplateId {
  const clean = title.toLowerCase();
  if (MATH_WORDS.test(clean)) return 'math';
  if (SCIENCE_WORDS.test(clean)) return 'science';
  if (HISTORY_WORDS.test(clean)) return 'history';
  if (WRITING_WORDS.test(clean)) return 'writing';
  return 'default';
}

/** Human-readable label for a subject template. */
export function classTemplateLabel(template: ClassTemplateId): string {
  return CLASS_TEMPLATES.find((item) => item.id === template)?.label || 'General';
}

/** Builds the starter units seeded into a new class. */
export function buildStarterUnits(template: ClassTemplateId): UnitData[] {
  return TEMPLATE_UNITS[template].map((title, idx) => {
    const unitNum = idx + 1;
    return {
      id: unitNum,
      title,
      pages: 0,
      collaborators: 0,
      examDate: 'TBD',
      daysLeft: 0,
      subUnits: [1, 2, 3].map((section) => ({
        id: `${unitNum}.${section}`,
        title: `${unitNum}.${section}`,
        notes: [],
      })),
    };
  });
}

/** Builds official College Board units for an AP course framework. */
export function buildAPUnits(framework: APCourseFramework): UnitData[] {
  return framework.units.map((unit, idx) => {
    const unitNum = idx + 1;
    return {
      id: unitNum,
      title: unit.title,
      pages: 0,
      collaborators: 0,
      examDate: 'TBD',
      daysLeft: 0,
      subUnits: [
        { id: `${unitNum}.1`, title: 'Core Concepts', notes: [] },
        { id: `${unitNum}.2`, title: 'Review Questions', notes: [] },
      ],
    };
  });
}
