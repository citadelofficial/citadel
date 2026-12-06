const LATEX_SYMBOL_MAP: Record<string, string> = {
  int: '∫',
  iint: '∬',
  iiint: '∭',
  oint: '∮',
  sum: '∑',
  prod: '∏',
  sqrt: '√',
  pm: '±',
  mp: '∓',
  times: '×',
  cdot: '·',
  div: '÷',
  ast: '∗',
  star: '⋆',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  neq: '≠',
  ne: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  propto: '∝',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  implies: '⇒',
  iff: '⇔',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  forall: '∀',
  exists: '∃',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  angle: '∠',
  degree: '°',
  circ: '∘',
  therefore: '∴',
  because: '∵',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
};

const READABLE_FUNCTION_COMMANDS = new Set([
  'sin', 'cos', 'tan', 'csc', 'sec', 'cot',
  'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'ln', 'log', 'exp', 'lim', 'sup', 'inf', 'max', 'min', 'det', 'mod', 'gcd',
]);

const TEXT_WRAPPER_COMMANDS = new Set([
  'text', 'textrm', 'textbf', 'textit', 'mathrm', 'mathbf', 'mathit', 'mathcal', 'mathbb',
]);

const SUPERSCRIPT_CHAR_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  'n': 'ⁿ', 'i': 'ⁱ',
};

const SUBSCRIPT_CHAR_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
};

function toSuperscript(raw: string): string {
  const chars = Array.from(raw);
  if (chars.every((c) => SUPERSCRIPT_CHAR_MAP[c])) {
    return chars.map((c) => SUPERSCRIPT_CHAR_MAP[c]).join('');
  }
  return `^${raw}`;
}

function toSubscript(raw: string): string {
  const chars = Array.from(raw);
  if (chars.every((c) => SUBSCRIPT_CHAR_MAP[c])) {
    return chars.map((c) => SUBSCRIPT_CHAR_MAP[c]).join('');
  }
  return raw;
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

function replaceLatexFractions(input: string): string {
  let out = input;
  let guard = 0;
  while (guard < 25) {
    guard += 1;
    const match = /\\(?:d|t|c)?frac\s*\{/.exec(out);
    if (!match) break;
    const numStart = match.index + match[0].length - 1;
    const numEnd = findClosingBrace(out, numStart);
    if (numEnd === -1) break;
    let denStart = numEnd + 1;
    while (denStart < out.length && /\s/.test(out[denStart])) denStart += 1;
    if (out[denStart] !== '{') break;
    const denEnd = findClosingBrace(out, denStart);
    if (denEnd === -1) break;
    const num = out.slice(numStart + 1, numEnd).trim();
    const den = out.slice(denStart + 1, denEnd).trim();
    const numPart = /\s/.test(num) ? `(${num})` : num;
    const denPart = /\s/.test(den) ? `(${den})` : den;
    out = out.slice(0, match.index) + `${numPart}/${denPart}` + out.slice(denEnd + 1);
  }
  return out;
}

function replaceChemistryExpr(input: string): string {
  let out = input;
  let guard = 0;
  while (guard < 25) {
    guard += 1;
    const match = /\\(?:ce|pu)\s*\{/.exec(out);
    if (!match) break;
    const start = match.index + match[0].length - 1;
    const end = findClosingBrace(out, start);
    if (end === -1) break;
    const inner = out
      .slice(start + 1, end)
      .replace(/<=>|<->/g, '⇌')
      .replace(/->/g, '→')
      .replace(/<-/g, '←');
    out = out.slice(0, match.index) + inner + out.slice(end + 1);
  }
  return out;
}

export function latexToReadableText(input: string): string {
  let text = input
    // Strip display & inline math delimiters (keep currency like $5 and $10 untouched)
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/(^|[^\\])\\\[([\s\S]*?)\\\]/g, '$1 $2 ')
    .replace(/(^|[^\\])\\\(([\s\S]*?)\\\)/g, '$1 $2 ')
    .replace(/(^|[^\\])\$(\S(?:[^$]*?\S)?)\$(?![0-9])/g, (full, lead, inner) => {
      // Keep plain money like "$5-$10" untouched if there's another currency amount inside
      if (/^[0-9][0-9.,]*$/.test(inner.trim())) return full;
      return `${lead}${inner}`;
    });

  text = replaceChemistryExpr(text);
  text = replaceLatexFractions(text);

  // Strip spacing/sizing helpers
  text = text
    .replace(/\\(?:left|right|bigl|bigr|Bigl|Bigr|big|Big|quad|qquad|hline|displaystyle|textstyle)\b/g, ' ')
    .replace(/\\[,;:!]/g, ' ');

  // Unwrap \text{...}, \mathrm{...}, etc.
  text = text.replace(/\\([a-zA-Z]+)\{([^{}]*)\}/g, (full, cmd, inner) => {
    if (TEXT_WRAPPER_COMMANDS.has(cmd)) return inner;
    if (cmd === 'sqrt') return `√(${inner})`;
    if (cmd === 'bar') return `${inner}̄`;
    if (cmd === 'hat') return `${inner}̂`;
    if (LATEX_SYMBOL_MAP[cmd]) return `${LATEX_SYMBOL_MAP[cmd]} ${inner}`;
    if (READABLE_FUNCTION_COMMANDS.has(cmd)) return `${cmd}(${inner})`;
    return inner;
  });

  // Replace standalone \command symbols
  text = text.replace(/\\([a-zA-Z]+)/g, (_full, cmd) => {
    if (LATEX_SYMBOL_MAP[cmd]) return LATEX_SYMBOL_MAP[cmd];
    if (READABLE_FUNCTION_COMMANDS.has(cmd)) return cmd;
    return '';
  });

  // Superscripts & subscripts (skip plain words before _)
  text = text
    .replace(/\^\{([^{}]+)\}/g, (_m, exp) => toSuperscript(exp.trim()))
    .replace(/\^([0-9a-zA-Z+\-])/g, (_m, ch) => toSuperscript(ch))
    .replace(/_\{([^{}]+)\}/g, (_m, sub) => toSubscript(sub.trim()))
    .replace(/_([0-9]+)/g, (_m, digits) => toSubscript(digits));

  return text
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTitleForComparison(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/, '')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/\bnotes\b\s*:?$/i, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  return /^\|?(?:\s*:?-{2,}:?\s*\|)+\s*(?::?-{2,}:?\s*)?\|?$/.test(trimmed);
}

function isNameHeaderLine(line: string): boolean {
  const clean = line
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .trim();
  return /^(?:name|student(?:\s+name)?|date|period|block)\s*:/i.test(clean);
}

/**
 * Produces a clean plain-text preview snippet from raw note markdown & LaTeX
 * for unit cards, search results, and 2-line previews.
 */
export function noteToPreviewSnippet(input: string, noteTitle?: string): string {
  if (!input) return '';

  const normalizedTitle = noteTitle ? normalizeTitleForComparison(noteTitle) : '';
  const rawLines = input
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\r?\n/);

  const cleanedLines: string[] = [];
  let skippingLeadingMeta = true;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (isTableSeparatorLine(trimmed)) continue;

    if (skippingLeadingMeta) {
      if (isNameHeaderLine(trimmed)) {
        continue;
      }
      if (normalizedTitle && normalizeTitleForComparison(trimmed) === normalizedTitle) {
        continue;
      }
      skippingLeadingMeta = false;
    }

    let line = trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s{0,3}(?:[•\-*+]|\d+[.)])\s+/, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/(\*\*|__|\*|_|~~)/g, '');

    if (line.includes('|')) {
      line = line
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(' · ');
    }

    line = latexToReadableText(line);
    if (line) cleanedLines.push(line);
  }

  return cleanedLines.join(' ').replace(/\s+/g, ' ').trim();
}
