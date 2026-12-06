import { getCourseCoverMeta } from '../classImages';

const cases: [string, string][] = [
  ['AET AP Calculus BC', 'function'],
  ['APUSH', 'flag'],
  ['AP US History', 'flag'],
  ['AP World History', 'globe.americas'],
  ['AP Psychology', 'brain.head.profile'],
  ['AP English Language', 'text.quote'],
  ['AP Lit', 'book'],
  ['AP Physics C', 'atom'],
  ['AP Environmental Science', 'globe.americas.fill'],
  ['Spanish 4', 'character.bubble'],
  ['AET CS I', 'chevron.left.forwardslash.chevron.right'],
  ['Art History', 'photo.artframe'],
  ['Study Hall', 'books.vertical'],
];

for (const [title, expectedSymbol] of cases) {
  const actual = getCourseCoverMeta(title);
  if (actual.symbol !== expectedSymbol) {
    throw new Error(`Expected "${title}" -> "${expectedSymbol}", got "${actual.symbol}"`);
  }
}

console.log(`ALL ${cases.length} CLASS COVER SYMBOL TESTS PASSED`);
