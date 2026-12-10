import { getAPCourseFramework } from '../apCourseFrameworks';

const shouldMatch: [string, string][] = [
  ['AP US History', 'AP United States History'],
  ['APUSH', 'AP United States History'],
  ['AP Bio', 'AP Biology'],
  ['AP Calc AB', 'AP Calculus AB'],
  ['AP Gov', 'AP United States Government and Politics'],
  ['AP Lang', 'AP English Language and Composition'],
  ['AP Biology (DE)', 'AP Biology'],
  ['Advanced Placement Chemistry', 'AP Chemistry'],
  ['AP Bio - Smith', 'AP Biology'],
];

for (const [input, expectedCourse] of shouldMatch) {
  const actual = getAPCourseFramework(input);
  if (!actual || actual.course !== expectedCourse) {
    throw new Error(`Expected "${input}" -> "${expectedCourse}", got "${actual?.course ?? 'null'}"`);
  }
}

const shouldBeNull = ['Biology', 'Chemistry', 'World History'];
for (const input of shouldBeNull) {
  const actual = getAPCourseFramework(input);
  if (actual !== null) {
    throw new Error(`Expected "${input}" -> null, got "${actual.course}"`);
  }
}

console.log(`ALL ${shouldMatch.length + shouldBeNull.length} AP COURSE FRAMEWORK TESTS PASSED`);
