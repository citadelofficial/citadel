import { supabase } from './supabase';
import type { SubUnitNote, UnitData } from '../types';

// ─── Configuration ───────────────────────────────────────────────
// The Gemini API key is stored server-side in the Supabase Edge Function.
// All AI calls are proxied through 'gemini-proxy' to keep the key secure.

// ─── Server-side AI proxy ────────────────────────────────────────
async function callGemini(prompt: string, contents?: any, model?: string): Promise<string> {
  const body = contents
    ? { contents, ...(model ? { model } : {}) }
    : { prompt, ...(model ? { model } : {}) };
  const { data, error } = await supabase.functions.invoke('gemini-proxy', {
    body,
  });
  if (error) {
    throw new Error(error.message || 'Failed to call AI service');
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  return data?.text || '';
}

// ─── Rate Limiter ────────────────────────────────────────────────
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const requestTimestamps: number[] = [];

function checkRateLimit(): void {
  const now = Date.now();
  // Remove timestamps outside the window
  while (requestTimestamps.length > 0 && requestTimestamps[0] < now - RATE_LIMIT_WINDOW_MS) {
    requestTimestamps.shift();
  }
  if (requestTimestamps.length >= RATE_LIMIT_MAX) {
    const waitSeconds = Math.ceil((requestTimestamps[0] + RATE_LIMIT_WINDOW_MS - now) / 1000);
    throw new RateLimitError(
      `Too many requests. Please wait ${waitSeconds} second${waitSeconds !== 1 ? 's' : ''} and try again.`
    );
  }
  requestTimestamps.push(now);
}

/** Waits until a rate-limit slot opens (up to maxWaitMs), then records the call. */
export async function waitForRateSlot(maxWaitMs = 90_000, onWaiting?: () => void): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  while (true) {
    const now = Date.now();
    while (requestTimestamps.length > 0 && requestTimestamps[0] < now - RATE_LIMIT_WINDOW_MS) {
      requestTimestamps.shift();
    }
    if (requestTimestamps.length < RATE_LIMIT_MAX) {
      requestTimestamps.push(now);
      return;
    }
    const freeAt = requestTimestamps[0] + RATE_LIMIT_WINDOW_MS + 50;
    const remaining = deadline - now;
    if (remaining <= 0 || freeAt - now > remaining) {
      const waitSeconds = Math.max(1, Math.ceil((requestTimestamps[0] + RATE_LIMIT_WINDOW_MS - now) / 1000));
      throw new RateLimitError(
        `Too many requests. Please wait ${waitSeconds} second${waitSeconds !== 1 ? 's' : ''} and try again.`
      );
    }
    onWaiting?.();
    await new Promise((resolve) => setTimeout(resolve, Math.max(50, freeAt - now)));
  }
}

let lastScanCompletedAt = 0;

function markScanActivity(): void {
  lastScanCompletedAt = Date.now();
}

export function hadRecentScan(windowMs = 65_000): boolean {
  return lastScanCompletedAt > 0 && Date.now() - lastScanCompletedAt < windowMs;
}

function isRateLimitFailure(err: unknown): boolean {
  if (err instanceof RateLimitError) return true;
  if (err instanceof Error) {
    return /quota|rate|429|too many requests/i.test(err.message);
  }
  return false;
}

export interface RateLimitOptions {
  waitForSlot?: boolean;
  onWaiting?: () => void;
}

export class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RateLimitError';
  }
}

// ─── Error Helpers ───────────────────────────────────────────────
function formatError(err: unknown): string {
  if (err instanceof RateLimitError) {
    return err.message;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    if (msg.includes('quota') || msg.includes('rate') || msg.includes('429')) {
      return 'API quota exceeded. Please wait a moment and try again.';
    }
    if (msg.includes('api key') || msg.includes('401') || msg.includes('403')) {
      return 'AI service authentication error. Please try again later.';
    }
    if (msg.includes('network') || msg.includes('fetch') || msg.includes('timeout')) {
      return 'Network error. Please check your connection and try again.';
    }
    if (msg.includes('safety')) {
      return 'Content was blocked by safety filters. Try merging different notes.';
    }
    return `AI error: ${err.message}`;
  }
  return 'An unexpected error occurred. Please try again.';
}

// ─── Types ───────────────────────────────────────────────────────
export interface NoteInput {
  title: string;
  content: string;
  author?: string;
}

export interface MergeResult {
  success: boolean;
  content: string;   // Merged text on success, error message on failure
  title: string;     // AI-suggested title on success, fallback on failure
}

const NOTE_FORMATTING_RULES = `- All math must use LaTeX: $...$ inline, and $$...$$ on its own line for any standalone equation or step result.
- Format tables as GFM markdown tables with a blank line before and after. Transcribe every table you see in full; never write a placeholder like "[Table showing ...]".
- Format worked examples with a bold label line (**Example 1: ...**), then a numbered list (1. 2. 3.) of steps; each step is one sentence of text followed by its equation as display math ($$...$$) on the next line. Do NOT make every line a bullet.
- Chemistry formulas and reactions must use LaTeX mhchem syntax: $\\ce{...}$ (for example, $\\ce{2H2 + O2 -> 2H2O}$).
- Do NOT include "Name:", student name, date, period, or worksheet header lines copied from the student's paper.`;

// ─── Merge Notes ─────────────────────────────────────────────────
export async function mergeNotesWithAI(notes: NoteInput[]): Promise<MergeResult> {
  const fallbackTitle = `Merged (${notes.length} Notes)`;

  try {
    checkRateLimit();


    const notesText = notes
      .map((n, i) => `Note ${i + 1} — "${n.title}"${n.author ? ` by ${n.author}` : ''}:\n${n.content}`)
      .join('\n\n---\n\n');

    const prompt = `You are a study assistant for a student. Merge the following ${notes.length} class notes into a single, well-organized study note.

Rules:
- Combine overlapping concepts and remove redundancy
- Preserve all key facts, definitions, and important details
- Use ## for section headings and ### for sub-headings
- Use - for bullet points
- Use **bold** for key terms and definitions
- Use *italic* for emphasis
${NOTE_FORMATTING_RULES}
- Keep the tone concise and study-friendly
- Do NOT add information that is not in the original notes
- Start with a brief 1-sentence overview, then organize by topic
- At the end, output a line that says exactly: TITLE: <your suggested title for this merged note>

Here are the notes to merge:

${notesText}`;

    const text = await callGemini(prompt);

    if (!text || text.trim().length === 0) {
      return { success: false, content: 'AI returned an empty response. Please try again.', title: fallbackTitle };
    }

    // Extract the AI-suggested title from the end of the response
    const titleMatch = text.match(/TITLE:\s*(.+)/i);
    let aiTitle = fallbackTitle;
    let mergedContent = text;

    if (titleMatch) {
      aiTitle = titleMatch[1].trim();
      // Remove the TITLE: line from the content
      mergedContent = text.replace(/TITLE:\s*.+/i, '').trim();
    }

    return { success: true, content: mergedContent, title: aiTitle };
  } catch (err) {
    return { success: false, content: formatError(err), title: fallbackTitle };
  }
}

// ─── Extract Text from Image (OCR) ──────────────────────────────
export interface OCRResult {
  success: boolean;
  text: string;   // Extracted text on success, error message on failure
  title: string;  // AI-suggested title for the scanned content
  rateLimited?: boolean;
}

export async function extractTextFromImage(
  imageBase64: string,
  mimeType: string = 'image/jpeg',
  options?: RateLimitOptions,
): Promise<OCRResult> {
  try {
    if (options?.waitForSlot) {
      await waitForRateSlot(90_000, options.onWaiting);
    } else {
      checkRateLimit();
    }
    markScanActivity();


    const prompt = `You are a world-class study note editor for a student note-taking app. You are given an image of handwritten or printed class notes. Your job is to extract ALL the content from the image and transform it into beautifully organized, professional-quality study notes.

You are NOT a raw OCR tool. Do NOT just transcribe exactly what you see. Instead, read and understand the content, then REWRITE it as polished, well-structured notes that a student would love to study from.

## How to process the image:

**Reading & Understanding:**
- Extract ALL information from the image — do not skip anything
- Understand the context and subject matter so you can organize intelligently
- If there are diagrams, charts, or drawings, describe them clearly in [brackets]
- If the image contains no readable text, respond with: NO_TEXT_FOUND

**Writing Style:**
- REWRITE everything in a polished, professional academic voice — do NOT just copy the student's messy handwriting verbatim
- Always use proper capitalization, grammar, spelling, and punctuation — even if the original notes are all lowercase, have bad grammar, or use shorthand
- Write in clear, complete sentences — not fragmented shorthand or raw transcription
- Expand abbreviations and shorthand into proper language (e.g. "govt" → "Government", "bc" → "because", "w/" → "with")
- Fix obvious spelling errors and clean up incomplete thoughts into coherent statements
- Think of yourself as a professional textbook editor — same content, but polished to a professional standard
- Do NOT add facts, claims, or information that isn't visible in the image

**Structure & Formatting:**
- Use ## for major section headings and ### for sub-topics
- Use a clear bullet hierarchy:
  - **Top-level bullets (-)** for main ideas or concepts
  - **Indented sub-bullets (  -)** for supporting details, examples, or elaboration
  - **Further indented (    -)** for specific data points, formulas, or edge cases
- Use **bold** for key terms, vocabulary, names, and definitions
- Use *italics* for emphasis, variable names, or foreign terms
- Use numbered lists (1. 2. 3.) for sequential processes and worked example steps
${NOTE_FORMATTING_RULES}
- Use > blockquotes for important theorems, rules, or definitions worth memorizing
- Separate sections with blank lines for visual breathing room

At the very end of your response, on its own line, output exactly:
TITLE: <a clear, specific title for these notes — e.g. "The French Revolution: Causes & Key Events" not just "History Notes">
- If the image contains no readable text, respond with: NO_TEXT_FOUND`;

    const text = await callGemini('', [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: imageBase64,
              },
            },
          ],
        },
      ]);

    if (!text || text.trim().length === 0 || text.includes('NO_TEXT_FOUND')) {
      return {
        success: false,
        text: 'Could not extract text from this image. Try taking a clearer photo.',
        title: 'Scanned Note',
      };
    }

    // Extract the AI-suggested title
    const titleMatch = text.match(/TITLE:\s*(.+)/i);
    let aiTitle = 'Scanned Note';
    let extractedText = text;

    if (titleMatch) {
      aiTitle = titleMatch[1].trim();
      extractedText = text.replace(/TITLE:\s*.+/i, '').trim();
    }

    return { success: true, text: extractedText, title: aiTitle };
  } catch (err) {
    return {
      success: false,
      text: formatError(err),
      title: 'Scanned Note',
      ...(isRateLimitFailure(err) ? { rateLimited: true } : {}),
    };
  }
}

// ─── Multi-Page OCR ──────────────────────────────────────────────
export async function extractTextFromMultipleImages(
  images: { base64: string; mimeType: string }[]
): Promise<OCRResult> {
  try {
    checkRateLimit();
    markScanActivity();

    const prompt = `You are a world-class study note editor for a student note-taking app. You are given ${images.length} images that together form ONE continuous set of class notes (multiple pages of the same topic/lecture).

Your job is to read ALL ${images.length} pages, understand them as a unified whole, and produce ONE beautifully organized, professional-quality study note document.

## Critical Instructions:
- These are ${images.length} PAGES of the SAME note — treat them as one continuous document, NOT separate notes
- Do NOT add page breaks, "Page 1", "Page 2", etc. — merge everything into one flowing document
- Remove duplicate content that appears across pages (e.g. headers repeated on each page)
- Organize the content logically by topic, even if the pages cover topics in a scattered order
- If one page continues a thought from a previous page, combine them into one complete idea

## How to process:
**Reading & Understanding:**
- Extract ALL information from ALL images — do not skip anything
- Understand the context and subject matter so you can organize intelligently
- If there are diagrams, charts, or drawings, describe them clearly in [brackets]
- If none of the images contain readable text, respond with: NO_TEXT_FOUND

**Writing Style:**
- REWRITE everything in a polished, professional academic voice
- Always use proper capitalization, grammar, spelling, and punctuation
- Write in clear, complete sentences — not fragmented shorthand
- Expand abbreviations into proper language
- Fix spelling errors and clean up incomplete thoughts
- Do NOT add facts that aren't in the images

**Structure & Formatting:**
- Use ## for major section headings and ### for sub-topics
- Use bullet hierarchy: - for main ideas, indented - for details, further indented - for specifics
- Use **bold** for key terms and definitions
- Use *italics* for emphasis
- Use numbered lists for sequential processes and worked example steps
${NOTE_FORMATTING_RULES}
- Use > blockquotes for important theorems or rules worth memorizing
- Separate sections with blank lines

At the very end, on its own line, output exactly:
TITLE: <a clear, specific title for these combined notes>`;

    const parts: any[] = [{ text: prompt }];
    for (let i = 0; i < images.length; i++) {
      parts.push({
        inlineData: {
          mimeType: images[i].mimeType,
          data: images[i].base64,
        },
      });
    }

    const text = await callGemini('', [{ role: 'user', parts }]);

    if (!text || text.trim().length === 0 || text.includes('NO_TEXT_FOUND')) {
      return {
        success: false,
        text: 'Could not extract text from these images. Try taking clearer photos.',
        title: 'Scanned Note',
      };
    }

    const titleMatch = text.match(/TITLE:\s*(.+)/i);
    let aiTitle = 'Scanned Note';
    let extractedText = text;

    if (titleMatch) {
      aiTitle = titleMatch[1].trim();
      extractedText = text.replace(/TITLE:\s*.+/i, '').trim();
    }

    return { success: true, text: extractedText, title: aiTitle };
  } catch (err) {
    return { success: false, text: formatError(err), title: 'Scanned Note' };
  }
}

// ─── Quiz Hint Generation ────────────────────────────────────────
export async function generateQuizHint(
  question: string,
  options: string[],
): Promise<string> {
  try {
    checkRateLimit();
    const prompt = `You are a helpful teacher. A student is stuck on this multiple-choice question and needs a SHORT hint (1-2 sentences max). The hint should nudge them toward the right answer WITHOUT giving it away. Be subtle and encouraging.

Question: ${question}
Options: ${options.map((o, i) => `${['A','B','C','D'][i]}) ${o}`).join(', ')}

Respond with ONLY the hint text, nothing else.`;

    const result = await callGemini(prompt);
    return result?.trim() || 'Think carefully about what the question is really asking.';
  } catch {
    return 'Think carefully about what the question is really asking.';
  }
}

// ─── Answer Explanation Generation ──────────────────────────────
export async function generateAnswerExplanation(
  question: string,
  options: string[],
  correctIndex: number,
  selectedIndex: number | null,
): Promise<string> {
  try {
    checkRateLimit();
    const prompt = `You are a helpful teacher reviewing a multiple-choice question with a student.

Question: ${question}
Options:
${options.map((o, i) => `${['A', 'B', 'C', 'D'][i]}) ${o}`).join('\n')}

Correct answer: ${['A', 'B', 'C', 'D'][correctIndex]}) ${options[correctIndex]}
Student answer: ${selectedIndex === null ? 'No answer selected' : `${['A', 'B', 'C', 'D'][selectedIndex]}) ${options[selectedIndex]}`}

Explain in 2-4 concise sentences why the correct answer is right. If the student picked a wrong answer, also explain the specific misconception behind that choice. Use plain student-friendly language and do not mention that you are an AI.`;

    const result = await callGemini(prompt);

    return result?.trim() || 'The correct answer best matches what the question is asking. Review the key idea and compare each option carefully.';
  } catch (err) {
    return formatError(err);
  }
}

// ─── Quiz Generation ─────────────────────────────────────────────
export interface QuizGenerationResult {
  success: boolean;
  questions: { question: string; options: [string, string, string, string]; correctIndex: number; hint?: string }[];
  title: string;
  error?: string;
}

export async function generateQuizFromNotes(
  noteContents: { title: string; content: string }[],
  questionCount: number = 5,
  options?: RateLimitOptions,
): Promise<QuizGenerationResult> {
  try {
    if (options?.waitForSlot) {
      await waitForRateSlot(90_000, options.onWaiting);
    } else {
      checkRateLimit();
    }


    const notesText = noteContents
      .map((n, i) => `--- Note ${i + 1}: ${n.title} ---\n${n.content}`)
      .join('\n\n');

    const prompt = `You are an expert quiz creator for students. Generate exactly ${questionCount} multiple-choice questions based on the following class notes.

Rules:
- Each question should test understanding, not just memorization
- Include a mix of difficulty: some recall, some application, some analysis
- Each question must have exactly 4 answer options (A, B, C, D)
- Only ONE option should be correct
- Make wrong options plausible but clearly distinguishable from the correct answer
- For math or science, use clear notation (^ for exponents, / for fractions)
- Questions should cover different parts of the notes, not all from one section
- Each question MUST include a short "hint" — a brief nudge (1-2 sentences max) that helps the student think toward the right answer WITHOUT giving it away. Think of it like a teacher's subtle clue.

You MUST respond with valid JSON only, no markdown, no code fences. Use this exact format:
{
  "title": "Brief quiz title based on the topic",
  "questions": [
    {
      "question": "What is...?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "hint": "Think about the concept of..."
    }
  ]
}

The correctIndex is 0-based (0=A, 1=B, 2=C, 3=D).

Here are the notes to create questions from:

${notesText}`;

    const rawText = (await callGemini(prompt))?.trim() || '';

    if (!rawText) {
      return { success: false, questions: [], title: 'Quiz', error: 'AI returned empty response' };
    }

    // Clean potential markdown fences
    const cleanJson = rawText.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();

    const parsed = JSON.parse(cleanJson);

    if (!parsed.questions || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return { success: false, questions: [], title: 'Quiz', error: 'No questions in AI response' };
    }

    // Validate each question
    const validQuestions = parsed.questions
      .filter((q: any) =>
        q.question &&
        Array.isArray(q.options) &&
        q.options.length === 4 &&
        typeof q.correctIndex === 'number' &&
        q.correctIndex >= 0 &&
        q.correctIndex <= 3
      )
      .map((q: any) => ({
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        hint: q.hint || undefined,
      }))
      .slice(0, questionCount);

    if (validQuestions.length === 0) {
      return { success: false, questions: [], title: 'Quiz', error: 'No valid questions generated' };
    }

    // Shuffle answer positions to avoid bias
    const shuffledQuestions = validQuestions.map((q: any) => {
      const indices = [0, 1, 2, 3];
      // Fisher-Yates shuffle
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
      }
      const newOptions = indices.map(i => q.options[i]) as [string, string, string, string];
      const newCorrectIndex = indices.indexOf(q.correctIndex);
      return { ...q, options: newOptions, correctIndex: newCorrectIndex };
    });

    return {
      success: true,
      questions: shuffledQuestions,
      title: parsed.title || 'Study Quiz',
    };
  } catch (err) {
    return { success: false, questions: [], title: 'Quiz', error: formatError(err) };
  }
}

// ─── AP Practice Test Generation ────────────────────────────────
export async function generateAPPracticeTest(
  courseTitle: string,
  topicOutline: { unitTitle: string; sections: string[] }[],
  questionCount: number = 18,
  difficulty: 'mixed' | 'easy' | 'medium' | 'hard' = 'mixed',
): Promise<QuizGenerationResult> {
  try {
    checkRateLimit();


    const outlineText = topicOutline.length > 0
      ? topicOutline
        .map((unit, i) => {
          const sections = unit.sections.length > 0
            ? unit.sections.map((section) => `  - ${section}`).join('\n')
            : '  - Broad review of this unit';
          return `Unit ${i + 1}: ${unit.unitTitle}\n${sections}`;
        })
        .join('\n\n')
      : 'Use the standard College Board AP course framework for this subject.';

    const difficultyInstruction =
      difficulty === 'easy'
        ? 'Use mostly foundational AP questions: definitions, core concepts, straightforward applications, and approachable distractors.'
        : difficulty === 'medium'
          ? 'Use standard AP exam difficulty: a balanced mix of recall, application, interpretation, and multi-step reasoning.'
          : difficulty === 'hard'
            ? 'Use challenging AP exam difficulty: multi-step reasoning, subtle distractors, cross-topic synthesis, data/stimulus interpretation, and higher-order application.'
            : 'Use mixed AP exam difficulty: include foundational, standard, and challenging questions in the same set.';

    const prompt = `You are an expert AP exam prep teacher. Generate exactly ${questionCount} AP-style multiple-choice practice questions for ${courseTitle}.

This is NOT a normal class-note quiz. It must be a comprehensive AP practice set built from the official-style course topics and broad exam expectations. Do NOT rely on student notes, uploaded files, or user-provided note content.

Selected topic outline:
${outlineText}

Difficulty target: ${difficulty}
${difficultyInstruction}

Rules:
- Cover the selected topic outline as evenly as possible, not just one unit unless only one unit is selected
- Make questions more comprehensive than a normal quiz: include cross-unit reasoning, application, interpretation, and exam-style distractors
- Use AP-style wording appropriate to the subject
- For history, social science, literature, art history, and geography, include stimulus-style questions when useful
- For science, math, and economics, include data, equations, graphs described in text, calculations, experimental reasoning, or model interpretation when useful
- For world language courses, test interpretive communication, vocabulary in context, grammar, cultural comparison, and reading comprehension in the target language when appropriate
- Each question must have exactly 4 answer options
- Only ONE option should be correct
- Make wrong options plausible but clearly distinguishable from the correct answer
- For math and science notation, use plain text notation (^ for exponents, / for fractions, sqrt() for roots)
- Each question MUST include a short hint that nudges the student without giving away the answer

You MUST respond with valid JSON only, no markdown, no code fences. Use this exact format:
{
  "title": "AP Practice: <course name>",
  "questions": [
    {
      "question": "AP-style question text...",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "hint": "A short nudge that does not reveal the answer."
    }
  ]
}

The correctIndex is 0-based (0=A, 1=B, 2=C, 3=D).`;

    const rawText = (await callGemini(prompt))?.trim() || '';

    if (!rawText) {
      return { success: false, questions: [], title: 'AP Practice', error: 'AI returned empty response' };
    }

    const cleanJson = rawText.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
    const parsed = JSON.parse(cleanJson);

    if (!parsed.questions || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return { success: false, questions: [], title: 'AP Practice', error: 'No questions in AI response' };
    }

    const validQuestions = parsed.questions
      .filter((q: any) =>
        q.question &&
        Array.isArray(q.options) &&
        q.options.length === 4 &&
        typeof q.correctIndex === 'number' &&
        q.correctIndex >= 0 &&
        q.correctIndex <= 3
      )
      .map((q: any) => ({
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        hint: q.hint || undefined,
      }))
      .slice(0, questionCount);

    if (validQuestions.length === 0) {
      return { success: false, questions: [], title: 'AP Practice', error: 'No valid questions generated' };
    }

    // Shuffle answer positions to avoid bias
    const shuffledQuestions = validQuestions.map((q: any) => {
      const indices = [0, 1, 2, 3];
      // Fisher-Yates shuffle
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
      }
      const newOptions = indices.map(i => q.options[i]) as [string, string, string, string];
      const newCorrectIndex = indices.indexOf(q.correctIndex);
      return { ...q, options: newOptions, correctIndex: newCorrectIndex };
    });

    return {
      success: true,
      questions: shuffledQuestions,
      title: parsed.title || `AP Practice: ${courseTitle}`,
    };
  } catch (err) {
    return { success: false, questions: [], title: 'AP Practice', error: formatError(err) };
  }
}

// ─── Quiz Advice Generation ─────────────────────────────────────
export async function generateQuizAdvice(
  questions: { question: string; options: string[]; correctIndex: number }[],
  userAnswers: (number | null)[],
): Promise<string> {
  try {
    checkRateLimit();

    const missed = questions
      .map((q, i) => ({ ...q, userAnswer: userAnswers[i], index: i }))
      .filter((q) => q.userAnswer !== q.correctIndex);

    if (missed.length === 0) {
      return 'You got everything right — keep up the great work!';
    }

    const missedText = missed
      .map((q) => `Q: ${q.question}\nCorrect: ${q.options[q.correctIndex]}${q.userAnswer !== null ? `\nStudent picked: ${q.options[q.userAnswer]}` : '\nStudent skipped'}`)
      .join('\n\n');

    const prompt = `A student just took a quiz. Here are the questions they got wrong:\n\n${missedText}\n\nIn 1-2 short sentences, give them friendly, specific study advice about what concepts or topics they should focus on to improve. Be concise and encouraging. Do not list the questions back.`;

    const result = await callGemini(prompt);
    return result?.trim() || 'Review the concepts you missed and try again!';
  } catch {
    return 'Review the concepts you missed and try again!';
  }
}

// ─── Note Summary Generation ────────────────────────────────────
export interface SummaryResult {
  success: boolean;
  bullets: string[];   // Key point bullet strings
  error?: string;
}

export async function generateNoteSummary(
  noteTitle: string,
  noteContent: string,
): Promise<SummaryResult> {
  try {
    checkRateLimit();

    const prompt = `You are a study assistant. A student has a note titled "${noteTitle}". Read the following note content and produce a concise summary as 3-5 bullet points. Each bullet should be one clear sentence capturing a key fact, concept, or takeaway.

Rules:
- Each bullet is a standalone sentence (no sub-bullets)
- Focus on the most important facts, definitions, and concepts
- Use plain language a student can quickly scan
- Do NOT add information not present in the notes
- Do NOT include the note title in the bullets
- Respond with ONLY the bullet points, one per line, each starting with "- "

Note content:
${noteContent}`;

    const text = (await callGemini(prompt))?.trim() || '';

    if (!text) {
      return { success: false, bullets: [], error: 'AI returned empty response' };
    }

    const bullets = text
      .split('\n')
      .map((line: string) => line.replace(/^[-•*]\s*/, '').trim())
      .filter((line: string) => line.length > 0)
      .slice(0, 5);

    if (bullets.length === 0) {
      return { success: false, bullets: [], error: 'Could not extract summary points' };
    }

    return { success: true, bullets };
  } catch (err) {
    return { success: false, bullets: [], error: formatError(err) };
  }
}

// ─── Auto-Sort: Classify Notes into Units ───────────────────────
export interface NoteClassification {
  noteIndex: number;
  unitIndex: number | null;
  subUnitIndex: number | null;
  unitTitle?: string;
  subUnitTitle?: string;
  isNewUnit: boolean;
  suggestedNoteTitle: string;
}

export interface ClassifyNotesResult {
  success: boolean;
  classifications: NoteClassification[];
  error?: string;
}

export function normalizeUnitTitleForMatch(title: string): string {
  return title
    .toLowerCase()
    .replace(/^unit\s*\d+\s*[:.\-]?\s*/i, '')
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cloneUnitsForClassification(units: UnitData[]): UnitData[] {
  return units.map((u) => ({
    ...u,
    subUnits: u.subUnits.map((s) => ({
      ...s,
      notes: s.notes.map((n) => ({ ...n })),
      quizzes: s.quizzes ? s.quizzes.map((q) => ({ ...q })) : undefined,
    })),
  }));
}

export function resolveClassifiedExistingTarget(
  units: UnitData[],
  cls: NoteClassification,
  maxExistingCount = units.length,
): { unit: UnitData; subUnit: UnitData['subUnits'][number] | undefined } | null {
  const pool = units.slice(0, maxExistingCount);
  let targetUnit: UnitData | undefined;

  if (cls.unitIndex !== null && Number.isInteger(cls.unitIndex) && cls.unitIndex >= 0 && cls.unitIndex < pool.length) {
    targetUnit = pool[cls.unitIndex];
  } else if (cls.unitTitle?.trim()) {
    const exactKey = cls.unitTitle.toLowerCase().trim();
    const normKey = normalizeUnitTitleForMatch(cls.unitTitle);
    targetUnit =
      pool.find((u) => u.title.toLowerCase().trim() === exactKey) ||
      (normKey ? pool.find((u) => normalizeUnitTitleForMatch(u.title) === normKey) : undefined);
  }

  if (!targetUnit) return null;

  let targetSub =
    cls.subUnitIndex !== null &&
    Number.isInteger(cls.subUnitIndex) &&
    cls.subUnitIndex >= 0 &&
    cls.subUnitIndex < targetUnit.subUnits.length
      ? targetUnit.subUnits[cls.subUnitIndex]
      : undefined;

  if (!targetSub && cls.subUnitTitle?.trim()) {
    const exactSubKey = cls.subUnitTitle.toLowerCase().trim();
    const normSubKey = normalizeUnitTitleForMatch(cls.subUnitTitle);
    targetSub =
      targetUnit.subUnits.find((s) => s.title.toLowerCase().trim() === exactSubKey) ||
      (normSubKey ? targetUnit.subUnits.find((s) => normalizeUnitTitleForMatch(s.title) === normSubKey) : undefined);
  }

  return { unit: targetUnit, subUnit: targetSub || targetUnit.subUnits[0] };
}

export function placeClassifiedNoteInUnits(
  updatedUnits: UnitData[],
  initialUnitCount: number,
  cls: NoteClassification,
  newNote: SubUnitNote,
): { unitTitle: string; isNew: boolean } {
  if (!cls.isNewUnit) {
    const resolved = resolveClassifiedExistingTarget(updatedUnits, cls, initialUnitCount);
    if (resolved) {
      if (resolved.unit.subUnits.length === 0) {
        resolved.unit.subUnits.push({
          id: `${resolved.unit.id}.1`,
          title: 'Core Concepts',
          notes: [],
        });
      }
      const sub = resolved.subUnit || resolved.unit.subUnits[0];
      sub.notes.push(newNote);
      return { unitTitle: resolved.unit.title, isNew: false };
    }
  }

  const desiredTitle = cls.isNewUnit ? cls.unitTitle?.trim() || 'Unsorted' : 'Unsorted';
  const desiredLower = desiredTitle.toLowerCase();
  let targetNewUnit = updatedUnits.find((u) => u.title.toLowerCase().trim() === desiredLower);
  const createdFresh = !targetNewUnit;

  if (!targetNewUnit) {
    const newUnitId = updatedUnits.length > 0 ? Math.max(...updatedUnits.map((u) => u.id)) + 1 : 1;
    targetNewUnit = {
      id: newUnitId,
      title: desiredTitle,
      pages: 0,
      collaborators: 0,
      examDate: 'TBD',
      daysLeft: 0,
      subUnits: [
        { id: `${newUnitId}.1`, title: 'Core Concepts', notes: [] },
        { id: `${newUnitId}.2`, title: 'Review Questions', notes: [] },
      ],
    };
    updatedUnits.push(targetNewUnit);
  }

  const subLower = (cls.subUnitTitle || '').toLowerCase().trim();
  const targetSub =
    (subLower ? targetNewUnit.subUnits.find((s) => s.title.toLowerCase().trim() === subLower) : undefined) ||
    targetNewUnit.subUnits[0];
  if (targetSub) {
    targetSub.notes.push(newNote);
  }

  return { unitTitle: targetNewUnit.title, isNew: cls.isNewUnit || desiredTitle === 'Unsorted' || createdFresh };
}

export async function classifyNotesIntoUnits(
  notes: { title: string; content: string }[],
  existingUnits: { title: string; subUnits: { title: string }[] }[],
  options?: RateLimitOptions,
): Promise<ClassifyNotesResult> {
  try {
    if (options?.waitForSlot) {
      await waitForRateSlot(90_000, options.onWaiting);
    } else {
      checkRateLimit();
    }
    markScanActivity();

    const unitsDescription =
      existingUnits.length > 0
        ? existingUnits
            .map(
              (u, i) =>
                `[${i}] ${u.title}\n  Sections: ${u.subUnits.map((s, j) => `[${j}] ${s.title}`).join(', ')}`,
            )
            .join('\n')
        : 'No existing units — you must create new ones for every note.';

    const notesDescription = notes
      .map(
        (n, i) =>
          `--- Note ${i} ---\nTitle: ${n.title}\nContent preview: ${n.content.slice(0, 500)}${n.content.length > 500 ? '...' : ''}`,
      )
      .join('\n\n');

    const prompt = `You are an intelligent note organizer for a student study app. You are given ${notes.length} scanned notes and a list of existing course units with their sections.

Your job is to classify each note into the most appropriate unit and section. If no existing unit is a good match for a note's topic, create a new unit.

## Existing Units:
${unitsDescription}

## Notes to Classify:
${notesDescription}

## Rules:
- Assign each note to the BEST matching existing unit and section based on topic/subject alignment using their zero-based indices:
  - "isNewUnit": false, "unitIndex": [i] (number), "subUnitIndex": [j] (number)
- If a note clearly does not fit any existing unit, set "isNewUnit": true, "unitIndex": null, "subUnitIndex": null, "unitTitle" to a descriptive title (e.g. "Cellular Respiration", "World War II Causes"), and "subUnitTitle" to "Core Concepts"
- When creating new units, group related notes into the SAME new unit when they cover similar topics
- Provide a clean, descriptive suggestedNoteTitle for each note (e.g. "Mitosis vs Meiosis" not "scan_1726943821.jpg")
- Every note MUST be classified — do not skip any

You MUST respond with valid JSON only, no markdown, no code fences. Use this exact format:
{
  "classifications": [
    {
      "noteIndex": 0,
      "unitIndex": 0,
      "subUnitIndex": 0,
      "unitTitle": null,
      "subUnitTitle": null,
      "isNewUnit": false,
      "suggestedNoteTitle": "Clean descriptive title"
    }
  ]
}`;

    const rawText = (await callGemini(prompt))?.trim() || '';

    if (!rawText) {
      return { success: false, classifications: [], error: 'AI returned empty response' };
    }

    const cleanJson = rawText.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
    const parsed = JSON.parse(cleanJson);

    if (!parsed.classifications || !Array.isArray(parsed.classifications)) {
      return { success: false, classifications: [], error: 'Invalid AI response format' };
    }

    const validClassifications: NoteClassification[] = parsed.classifications
      .filter(
        (c: any) =>
          typeof c.noteIndex === 'number' &&
          c.noteIndex >= 0 &&
          c.noteIndex < notes.length &&
          typeof c.isNewUnit === 'boolean' &&
          typeof c.suggestedNoteTitle === 'string',
      )
      .map((c: any) => {
        const rawUnitIdx =
          !c.isNewUnit &&
          typeof c.unitIndex === 'number' &&
          Number.isInteger(c.unitIndex) &&
          c.unitIndex >= 0 &&
          c.unitIndex < existingUnits.length
            ? c.unitIndex
            : null;
        const rawSubIdx =
          rawUnitIdx !== null &&
          typeof c.subUnitIndex === 'number' &&
          Number.isInteger(c.subUnitIndex) &&
          c.subUnitIndex >= 0 &&
          c.subUnitIndex < existingUnits[rawUnitIdx].subUnits.length
            ? c.subUnitIndex
            : null;
        const rawUnitTitle =
          typeof c.unitTitle === 'string' && c.unitTitle.trim().length > 0
            ? c.unitTitle.trim()
            : rawUnitIdx !== null
              ? existingUnits[rawUnitIdx].title
              : undefined;
        const rawSubTitle =
          typeof c.subUnitTitle === 'string' && c.subUnitTitle.trim().length > 0
            ? c.subUnitTitle.trim()
            : rawSubIdx !== null && rawUnitIdx !== null
              ? existingUnits[rawUnitIdx].subUnits[rawSubIdx].title
              : c.isNewUnit
                ? 'Core Concepts'
                : undefined;

        return {
          noteIndex: c.noteIndex,
          unitIndex: rawUnitIdx,
          subUnitIndex: rawSubIdx,
          unitTitle: rawUnitTitle,
          subUnitTitle: rawSubTitle,
          isNewUnit: c.isNewUnit,
          suggestedNoteTitle: c.suggestedNoteTitle.trim() || notes[c.noteIndex]?.title || `Note ${c.noteIndex + 1}`,
        };
      });

    if (validClassifications.length === 0) {
      return { success: false, classifications: [], error: 'No valid classifications generated' };
    }

    return { success: true, classifications: validClassifications };
  } catch (err) {
    return { success: false, classifications: [], error: formatError(err) };
  }
}

// ─── Class Summary Generation ───────────────────────────────────
export interface ClassSummaryResult {
  success: boolean;
  summary: string;
  error?: string;
}

export async function generateClassSummary(
  classTitle: string,
  teacher?: string,
  units?: { title: string; subUnits: { title: string; notes: { title: string }[] }[] }[],
  totalNotes?: number,
  completedSections?: number,
  totalSections?: number,
): Promise<ClassSummaryResult> {
  try {
    checkRateLimit();

    const unitSummary = units && units.length > 0
      ? units.map((u, i) => {
          const noteCount = u.subUnits.reduce((a, s) => a + s.notes.length, 0);
          return `Unit ${i + 1}: "${u.title}" (${noteCount} notes, ${u.subUnits.length} sections)`;
        }).join('\n')
      : 'No units added yet.';

    const pct = totalSections && totalSections > 0
      ? Math.round(((completedSections || 0) / totalSections) * 100)
      : 0;

    const prompt = `Write a brief 1-2 sentence course summary for a student's class. Be specific to the actual content and progress. Write naturally as if it's a built-in app description — do NOT mention AI, do NOT say "this summary was generated", do NOT use phrases like "based on your data".

Class: ${classTitle}${teacher ? `\nTeacher: ${teacher}` : ''}
Total notes: ${totalNotes || 0}
Progress: ${completedSections || 0}/${totalSections || 0} sections complete (${pct}%)

Units:
${unitSummary}

Rules:
- Write 1-2 natural sentences that describe the course content and current progress
- Reference specific unit topics when possible
- Be encouraging but factual
- If no units or notes exist, write a welcoming intro sentence
- Do NOT use generic filler like "building momentum" or "getting started"
- Respond with ONLY the summary text, nothing else`;

    const text = (await callGemini(prompt))?.trim() || '';

    if (!text) {
      return { success: false, summary: '', error: 'AI returned empty response' };
    }

    return { success: true, summary: text };
  } catch (err) {
    return { success: false, summary: '', error: formatError(err) };
  }
}

export interface AskNoteExcerpt {
  index: number;
  title: string;
  className: string;
  author: string;
  text: string;
}

export interface AskNotesAnswer {
  answer: string;
  citedIndices: number[];
}

const ASK_NOTES_SYSTEM_INSTRUCTION =
  'Answer ONLY from the numbered notes. Cite sources inline like [1], [2]. Keep it to 2 to 5 sentences. If the notes don\'t contain the answer, reply exactly NO_ANSWER. Never use outside knowledge.';

export async function askNotesWithAI(params: {
  question: string;
  notes: AskNoteExcerpt[];
}): Promise<AskNotesAnswer | null> {
  const { question, notes } = params;
  if (!question.trim() || notes.length === 0) {
    return null;
  }

  try {
    const formattedNotes = notes
      .map(
        (n) =>
          `[${n.index}] Title: ${n.title}\nClass: ${n.className}\nAuthor: ${n.author}\n${n.text}`
      )
      .join('\n\n---\n\n');

    const prompt = `${ASK_NOTES_SYSTEM_INSTRUCTION}

Question: ${question.trim()}

Notes:
${formattedNotes}`;

    const raw = (await callGemini(prompt, undefined, 'gemini-2.5-flash-lite'))?.trim() || '';
    if (!raw || raw === 'NO_ANSWER' || /^NO_ANSWER\b/.test(raw)) {
      return null;
    }

    const validIndices = new Set(notes.map((n) => n.index));
    const citedIndices: number[] = [];
    const seen = new Set<number>();
    const citeRegex = /\[(\d+(?:\s*,\s*\d+)*)\]/g;
    let match: RegExpExecArray | null;
    while ((match = citeRegex.exec(raw)) !== null) {
      const nums = match[1].split(',').map((s) => parseInt(s.trim(), 10));
      for (const idx of nums) {
        if (validIndices.has(idx) && !seen.has(idx)) {
          seen.add(idx);
          citedIndices.push(idx);
        }
      }
    }

    return {
      answer: raw,
      citedIndices,
    };
  } catch {
    return null;
  }
}

// ─── Schedule Parsing ────────────────────────────────────────────
export interface ScheduleClass {
  title: string;
  teacher: string | null;
  block: number | null;
  room: string | null;
  school?: string | null;
}

export type ParseScheduleResult =
  | { ok: true; school: string | null; classes: ScheduleClass[] }
  | { ok: false; kind: 'ai_disabled' | 'no_classes' | 'too_large' | 'error'; message?: string };

/**
 * Sends a downscaled JPEG of a schedule to gemini-proxy for parsing.
 * The image is used in memory only: nothing is uploaded to storage or logged.
 */
export async function parseScheduleImage(
  imageBase64: string,
  school: string
): Promise<ParseScheduleResult> {
  try {
    const { data, error } = await supabase.functions.invoke('gemini-proxy', {
      body: { type: 'parse_schedule', image: imageBase64, school },
    });

    if (error) {
      const response = (error as { context?: Response }).context;
      let status = 0;
      let payload: any = null;
      if (response) {
        status = response.status;
        try {
          payload = await response.clone().json();
        } catch {
          // Body may already be consumed; the status is still useful.
        }
      }
      if (status === 403 || payload?.error === 'ai_disabled') {
        return { ok: false, kind: 'ai_disabled' };
      }
      if (status === 422 || payload?.error === 'no_classes') {
        return { ok: false, kind: 'no_classes' };
      }
      if (status === 413) {
        return { ok: false, kind: 'too_large' };
      }
      return { ok: false, kind: 'error', message: payload?.error || error.message };
    }

    if (data?.error === 'ai_disabled') return { ok: false, kind: 'ai_disabled' };
    if (data?.error === 'no_classes') return { ok: false, kind: 'no_classes' };
    if (Array.isArray(data?.classes)) {
      const detectedSchool =
        typeof data?.school === 'string' && data.school.trim()
          ? data.school.trim().slice(0, 100)
          : null;
      return { ok: true, school: detectedSchool, classes: data.classes as ScheduleClass[] };
    }
    return { ok: false, kind: 'error' };
  } catch {
    return { ok: false, kind: 'error' };
  }
}
