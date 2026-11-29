/**
 * Content Filtering for App Store 1.2 Compliance.
 * Matches client-side filtering with server-side database triggers:
 * \y(nigg[a-z]*|fag[a-z]*|kike|chink|spic|retard|retards|cunt|bitch|whore|slut)\y
 * 
 * Note: Uses exact 'retard' and 'retards' (no trailing wildcard)
 * so legitimate chemistry words like 'retardant' are not blocked.
 */

export const OBJECTIONABLE_CONTENT_PATTERN =
  /\b(nigg[a-z]*|fag[a-z]*|kike|chink|spic|retard|retards|cunt|bitch|whore|slut)\b/i;

export const FILTER_ERROR_MESSAGE =
  'Content contains prohibited or offensive language. Citadel maintains zero tolerance for objectionable content.';

/**
 * Returns true if the text contains prohibited slurs or severe profanity.
 */
export function containsObjectionableContent(text?: string | null): boolean {
  if (!text) return false;
  return OBJECTIONABLE_CONTENT_PATTERN.test(text);
}
