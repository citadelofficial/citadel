import { BUNDLED_KATEX_CSS, BUNDLED_SPACE_GROTESK_CSS } from './noteRendererAssets';
import { colors } from '../theme';

// Use CJS require so katex and katex/contrib/mhchem share a single module instance under Metro/Hermes.
const MarkdownIt = require('markdown-it');
const texmath = require('markdown-it-texmath');
const katex = require('katex');
require('katex/contrib/mhchem');

export interface BuildNoteHtmlOptions {
  content: string;
  title?: string;
  author?: string;
  date?: string;
  sectionTitle?: string;
  accentColor?: string;
  isDark?: boolean;
  forPrint?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function findClosingBrace(str: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < str.length; i++) {
    if (str[i] === '{' && str[i - 1] !== '\\') depth += 1;
    else if (str[i] === '}' && str[i - 1] !== '\\') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Wraps standalone `\ce{...}` / `\pu{...}` outside already-delimited math
 * into inline `$...$` so both `$\ce{H2O}$` and `\ce{2H2 + O2 -> 2H2O}` render.
 */
function wrapBareChemistryInSegment(segment: string): string {
  let result = '';
  let i = 0;

  while (i < segment.length) {
    // Skip existing $$...$$
    if (segment.startsWith('$$', i) && segment[i - 1] !== '\\') {
      const close = segment.indexOf('$$', i + 2);
      if (close !== -1) {
        result += segment.slice(i, close + 2);
        i = close + 2;
        continue;
      }
    }

    // Skip existing $...$ math
    if (segment[i] === '$' && segment[i - 1] !== '\\') {
      const next = segment[i + 1];
      if (next && !/\s/.test(next)) {
        let j = i + 1;
        let closed = -1;
        while (j < segment.length) {
          if (segment[j] === '$' && segment[j - 1] !== '\\') {
            const prev = segment[j - 1];
            const after = segment[j + 1];
            if (!/\s/.test(prev) && (!after || !/[0-9]/.test(after))) {
              closed = j;
              break;
            }
          }
          if (segment[j] === '\n' && segment[j + 1] === '\n') break;
          j += 1;
        }
        if (closed !== -1) {
          result += segment.slice(i, closed + 1);
          i = closed + 1;
          continue;
        }
      }
    }

    // Detect bare \ce{...} or \pu{...}
    if (
      (segment.startsWith('\\ce{', i) || segment.startsWith('\\pu{', i)) &&
      segment[i - 1] !== '\\'
    ) {
      const braceStart = i + 3;
      const braceEnd = findClosingBrace(segment, braceStart);
      if (braceEnd !== -1) {
        result += `$${segment.slice(i, braceEnd + 1)}$`;
        i = braceEnd + 1;
        continue;
      }
    }

    result += segment[i];
    i += 1;
  }

  return result;
}

function normalizeTextSegment(segment: string): string {
  // 1. Convert \[...\] -> display $$...$$ and \(...\) -> inline $...$
  let out = segment
    .replace(/(^|[^\\])\\\[([\s\S]*?)\\\]/g, (_m, lead, body) => {
      const inner = String(body || '').trim();
      if (!inner) return _m;
      return `${lead}\n$$\n${inner}\n$$\n`;
    })
    .replace(/(^|[^\\])\\\(([\s\S]*?)\\\)/g, (_m, lead, body) => {
      const inner = String(body || '').trim();
      if (!inner) return _m;
      return `${lead}$${inner}$`;
    });

  // 2. Wrap bare \ce{...} / \pu{...} outside $...$
  out = wrapBareChemistryInSegment(out);

  // 3. Normalize Unicode bullet lines & ensure blank line before GFM tables
  const lines = out.split(/\r?\n/);
  const normalizedLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/^(\s*)•\s+/, '$1- ');
    const trimmed = line.trim();
    const isTablePipeRow = /^\|.+\|$/.test(trimmed) || (trimmed.includes('|') && /^\|?[^|]+\|/.test(trimmed));
    const nextTrimmed = i + 1 < lines.length ? lines[i + 1].trim() : '';
    const nextIsTableSep = /^\|?(?:\s*:?-{2,}:?\s*\|)+\s*(?::?-{2,}:?\s*)?\|?$/.test(nextTrimmed);

    if (
      isTablePipeRow &&
      nextIsTableSep &&
      normalizedLines.length > 0 &&
      normalizedLines[normalizedLines.length - 1].trim() !== ''
    ) {
      normalizedLines.push('');
    }
    normalizedLines.push(line);
  }

  return normalizedLines.join('\n');
}

/**
 * Normalizes note markdown before markdown-it rendering:
 * preserves code fences/spans untouched while converting `\[...\]` / `\(...\)`,
 * wrapping bare `\ce{...}`, normalizing `• ` bullets, and spacing GFM tables.
 */
export function normalizeNoteMarkdownForRender(markdown: string): string {
  if (!markdown) return '';
  const parts = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : normalizeTextSegment(part)))
    .join('');
}

let cachedMd: any = null;

function getMarkdownRenderer() {
  if (cachedMd) return cachedMd;

  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false,
    breaks: true,
  });

  // Strict money-safe $...$ rule + $$...$$ block/inline rules
  md.use(texmath, {
    engine: katex,
    delimiters: 'dollars',
    outerSpace: false,
    katexOptions: {
      throwOnError: false,
      strict: false,
      output: 'htmlAndMathml',
      errorColor: '#dc2626',
    },
  });

  // Wrap every GFM table in a horizontally scrolling wrapper
  const defaultTableOpen =
    md.renderer.rules.table_open ||
    ((tokens: any[], idx: number, options: any, _env: any, self: any) =>
      self.renderToken(tokens, idx, options));
  const defaultTableClose =
    md.renderer.rules.table_close ||
    ((tokens: any[], idx: number, options: any, _env: any, self: any) =>
      self.renderToken(tokens, idx, options));

  md.renderer.rules.table_open = (tokens: any[], idx: number, options: any, env: any, self: any) =>
    `<div class="table-wrap">${defaultTableOpen(tokens, idx, options, env, self)}`;
  md.renderer.rules.table_close = (tokens: any[], idx: number, options: any, env: any, self: any) =>
    `${defaultTableClose(tokens, idx, options, env, self)}</div>`;

  cachedMd = md;
  return md;
}

export function renderNoteBodyHtmlFragment(rawMarkdown: string): string {
  const normalized = normalizeNoteMarkdownForRender(rawMarkdown || '');
  const md = getMarkdownRenderer();
  return md.render(normalized);
}

/**
 * Builds a complete, 100% offline HTML document (with bundled KaTeX CSS/fonts
 * and bundled Space Grotesk `@font-face` rules) for both NoteBodyWebView and
 * expo-print PDF export.
 */
export function buildNoteDocumentHtml({
  content,
  title,
  author,
  date,
  sectionTitle,
  accentColor = colors.maroon,
  isDark = false,
  forPrint = false,
}: BuildNoteHtmlOptions): string {
  const bodyHtml = renderNoteBodyHtmlFragment(content);

  const bg = forPrint ? '#ffffff' : isDark ? '#161212' : '#fffaf5';
  const text = forPrint ? '#111111' : isDark ? '#fffaf5' : colors.textPrimary;
  const textSecondary = forPrint ? '#555555' : isDark ? '#c7bdb4' : colors.textSecondary;
  const divider = forPrint ? '#e5ddd4' : isDark ? 'rgba(255, 250, 245, 0.16)' : colors.warmBorder;
  const surface = forPrint ? '#faf5ef' : isDark ? '#241e1e' : colors.inputBg;
  const codeBg = isDark && !forPrint ? 'rgba(255, 250, 245, 0.1)' : `${accentColor}12`;
  const errorBg = isDark && !forPrint ? 'rgba(248, 113, 113, 0.14)' : 'rgba(220, 38, 38, 0.08)';
  const errorColor = isDark && !forPrint ? '#f87171' : '#dc2626';

  const metaParts = [author, sectionTitle, date].filter(Boolean).map((p) => escapeHtml(String(p)));
  const printHeader =
    forPrint && title
      ? `<header class="print-header">
          <h1 class="print-title">${escapeHtml(title)}</h1>
          ${metaParts.length > 0 ? `<div class="print-meta">${metaParts.join(' &bull; ')}</div>` : ''}
        </header>`
      : '';

  const resizeScript = forPrint
    ? ''
    : `<script>
(function () {
  var lastHeight = 0;
  function postHeight() {
    if (!window.ReactNativeWebView || !document.body) return;
    var h = Math.ceil(Math.max(document.body.scrollHeight, document.documentElement.scrollHeight));
    if (h > 0 && Math.abs(h - lastHeight) >= 1) {
      lastHeight = h;
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'height', height: h }));
    }
  }
  if (typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(function () { postHeight(); });
    ro.observe(document.body);
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(postHeight).catch(function () {});
  }
  window.addEventListener('load', postHeight);
  setTimeout(postHeight, 30);
  setTimeout(postHeight, 180);
})();
</script>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<style>
${BUNDLED_SPACE_GROTESK_CSS}
${BUNDLED_KATEX_CSS}

:root {
  --bg: ${bg};
  --text: ${text};
  --text-secondary: ${textSecondary};
  --divider: ${divider};
  --surface: ${surface};
  --accent: ${accentColor};
  --code-bg: ${codeBg};
  --error-bg: ${errorBg};
  --error-color: ${errorColor};
}

* {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  padding: 0;
  background-color: var(--bg);
  color: var(--text);
  font-family: 'SpaceGrotesk', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif;
  font-size: 13.5px;
  line-height: 21px;
  -webkit-text-size-adjust: 100%;
  -webkit-user-select: text;
  user-select: text;
  overflow-x: hidden;
  word-wrap: break-word;
}

body {
  padding: ${forPrint ? '0' : '2px 0 8px 0'};
}

.print-header {
  padding-bottom: 14px;
  margin-bottom: 16px;
  border-bottom: 1.5px solid var(--divider);
}

.print-title {
  margin: 0 0 6px 0;
  font-size: 22px;
  line-height: 28px;
  font-weight: 700;
  color: var(--text);
  letter-spacing: -0.3px;
}

.print-meta {
  font-size: 12px;
  line-height: 17px;
  font-weight: 500;
  color: var(--text-secondary);
}

.note-body > :first-child {
  margin-top: 0;
}

.note-body > :last-child {
  margin-bottom: 0;
}

p {
  margin: 0 0 8px 0;
}

h1 {
  font-size: 18px;
  font-weight: 700;
  line-height: 24px;
  color: var(--accent);
  margin: 14px 0 4px 0;
}

h2 {
  font-size: 15px;
  font-weight: 700;
  line-height: 21px;
  color: var(--accent);
  margin: 12px 0 3px 0;
}

h3, h4, h5, h6 {
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  color: var(--text);
  margin: 10px 0 2px 0;
}

strong, b {
  font-weight: 700;
}

em, i {
  font-style: italic;
}

ul, ol {
  margin: 4px 0 10px 0;
  padding-left: 20px;
}

li {
  margin: 3px 0;
}

li > p {
  margin: 0 0 4px 0;
}

li > p:last-child {
  margin-bottom: 0;
}

ul > li::marker,
ol > li::marker {
  color: var(--accent);
  font-weight: 700;
}

ul ul, ol ul, ul ol, ol ol {
  margin-top: 2px;
  margin-bottom: 4px;
}

code {
  font-family: ui-monospace, 'SF Mono', Menlo, Monaco, Consolas, monospace;
  font-size: 12.5px;
  background: var(--code-bg);
  color: var(--accent);
  padding: 1px 5px;
  border-radius: 4px;
}

pre {
  background: var(--surface);
  border: 1px solid var(--divider);
  border-radius: 10px;
  padding: 10px 12px;
  overflow-x: auto;
  margin: 10px 0;
}

pre code {
  background: transparent;
  padding: 0;
  color: var(--text);
}

blockquote {
  margin: 10px 0;
  padding: 6px 12px;
  border-left: 3px solid var(--accent);
  background: var(--surface);
  border-radius: 0 8px 8px 0;
}

blockquote > :last-child {
  margin-bottom: 0;
}

hr {
  border: none;
  border-top: 1px solid var(--divider);
  margin: 12px 0;
}

a {
  color: var(--accent);
  text-decoration: underline;
}

/* GFM tables */
.table-wrap {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-x;
  margin: 12px 0;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: var(--bg);
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  line-height: 19px;
}

th, td {
  padding: 12px;
  text-align: left;
  vertical-align: top;
  border-bottom: 1px solid var(--divider);
  border-right: 1px solid var(--divider);
}

th:last-child, td:last-child {
  border-right: none;
}

tr:last-child td {
  border-bottom: none;
}

th {
  font-weight: 700;
  background: var(--surface);
  color: var(--text);
}

/* KaTeX math blocks: horizontal scroll inside their own block, never shrink/wrap */
section, eqn, .katex-display {
  display: block;
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-x;
  margin: 10px 0;
  padding: 4px 0;
}

section.eqno {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

section.eqno > eqn {
  flex: 1;
  margin: 0;
}

.katex-display {
  margin: 0;
  padding: 2px 0;
  text-align: center;
}

.katex-display > .katex {
  display: inline-block;
  white-space: nowrap;
  min-width: min-content;
}

eq > .katex {
  white-space: nowrap;
}

.katex-error {
  font-family: ui-monospace, 'SF Mono', Menlo, Monaco, Consolas, monospace !important;
  font-size: 12.5px;
  background: var(--error-bg);
  color: var(--error-color) !important;
  padding: 1px 5px;
  border-radius: 4px;
  white-space: pre-wrap;
  word-break: break-word;
}

@page {
  margin: 18mm 16mm;
}

@media print {
  body {
    background: #ffffff;
    color: #111111;
  }
  .table-wrap, pre, blockquote {
    break-inside: avoid;
  }
}
</style>
</head>
<body>
${printHeader}
<main class="note-body">${bodyHtml}</main>
${resizeScript}
</body>
</html>`;
}
