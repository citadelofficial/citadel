import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Server-side rate limiting per user (in-memory, resets on cold start)
const userRequestCounts = new Map<string, { count: number; windowStart: number }>();
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60_000;

function checkUserRateLimit(userId: string): boolean {
  const now = Date.now();
  const record = userRequestCounts.get(userId);
  if (!record || now - record.windowStart > RATE_LIMIT_WINDOW_MS) {
    userRequestCounts.set(userId, { count: 1, windowStart: now });
    return true;
  }
  if (record.count >= RATE_LIMIT_MAX) {
    return false;
  }
  record.count++;
  return true;
}

const DEFAULT_MODEL = 'gemini-2.5-flash-lite';
const MAX_SCHEDULE_IMAGE_BYTES = 4 * 1024 * 1024;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Pulls the first JSON object out of a model response (tolerates code fences). */
function extractJsonObject(text: string): unknown | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

/** Rejects payloads that are not actually an image (JPEG, PNG, GIF, WebP, HEIC). */
function looksLikeImage(base64: string): boolean {
  try {
    const head = atob(base64.slice(0, 64));
    const bytes = Array.from(head, (char) => char.charCodeAt(0));
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return true;
    if (bytes[0] === 0x89 && head.slice(1, 4) === 'PNG') return true;
    if (head.slice(0, 4) === 'GIF8') return true;
    if (head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP') return true;
    if (head.slice(4, 8) === 'ftyp') return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Validates a parsed schedule payload.
 * Max 12 classes, title 1-80 chars, teacher up to 60, block integer 1-12 or null, school up to 100.
 */
function normalizeScheduleClasses(payload: unknown): {
  title: string;
  teacher: string | null;
  block: number | null;
  room: string | null;
  school: string | null;
}[] {
  const rawClasses = (payload as { classes?: unknown })?.classes;
  if (!Array.isArray(rawClasses)) return [];

  const classes: {
    title: string;
    teacher: string | null;
    block: number | null;
    room: string | null;
    school: string | null;
  }[] = [];

  for (const raw of rawClasses) {
    if (classes.length >= 12) break;
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;

    const title = cleanText(entry.title, 80);
    if (!title) continue;

    const teacher = cleanText(entry.teacher, 60) || null;

    let block: number | null = null;
    if (typeof entry.block === 'number' && Number.isInteger(entry.block)) {
      block = entry.block;
    } else if (typeof entry.block === 'string' && /^\d+$/.test(entry.block.trim())) {
      block = Number(entry.block.trim());
    }
    if (block !== null && (block < 1 || block > 12)) block = null;

    const room = cleanText(entry.room, 40) || null;
    const school = cleanText(entry.school, 100) || null;

    classes.push({ title, teacher, block, room, school });
  }

  return classes;
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
    if (!GEMINI_API_KEY) {
      return jsonResponse({ error: 'AI service is not configured. Contact support.' }, 500);
    }

    // ── Verify authentication ──────────────────────────────────────
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing authorization' }, 401);
    }

    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    // ── Server-side AI gate ────────────────────────────────────────
    // Every request type requires the same AI consent the app stores on the
    // profile (profiles.ai_consent_at), so a tampered client cannot bypass
    // the AI toggle or the Gemini consent screen.
    const { data: profile, error: profileError } = await supabaseClient
      .from('profiles')
      .select('ai_consent_at')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) {
      return jsonResponse({ error: 'Could not verify AI settings.' }, 500);
    }
    if (!profile?.ai_consent_at) {
      return jsonResponse({ error: 'ai_disabled' }, 403);
    }

    // ── Server-side rate limiting per user ──────────────────────────
    if (!checkUserRateLimit(user.id)) {
      return jsonResponse(
        { error: 'Too many AI requests. Please wait a moment and try again.' },
        429,
      );
    }

    // ── Parse request body ─────────────────────────────────────────
    const body = await req.json();
    const { prompt, model, contents, type } = body ?? {};

    // ── Schedule parsing ───────────────────────────────────────────
    if (type === 'parse_schedule') {
      const { image, school } = body ?? {};

      if (typeof image !== 'string' || !image.trim()) {
        return jsonResponse({ error: 'invalid_image' }, 400);
      }

      let mimeType = 'image/jpeg';
      let base64 = image.trim();
      const dataUrlMatch = /^data:([^;,]+);base64,(.*)$/is.exec(base64);
      if (dataUrlMatch) {
        mimeType = dataUrlMatch[1].toLowerCase();
        base64 = dataUrlMatch[2];
      }
      if (!mimeType.startsWith('image/')) {
        return jsonResponse({ error: 'invalid_image' }, 400);
      }

      base64 = base64.replace(/\s/g, '');
      if (!base64 || /[^A-Za-z0-9+/=]/.test(base64) || !looksLikeImage(base64)) {
        return jsonResponse({ error: 'invalid_image' }, 400);
      }

      const padding = base64.match(/=+$/)?.[0].length ?? 0;
      const imageBytes = Math.floor((base64.length * 3) / 4) - padding;
      if (imageBytes > MAX_SCHEDULE_IMAGE_BYTES) {
        return jsonResponse({ error: 'image_too_large' }, 413);
      }

      const schoolName = typeof school === 'string' ? school.trim().slice(0, 200) : '';

      const schedulePrompt = `You are reading a photo or screenshot of a student's school schedule.

Return ONLY JSON. No markdown, no code fences, no commentary.
Use exactly this shape:
{"school":string|null,"classes":[{"title":string,"teacher":string|null,"block":number|null,"room":string|null,"school":string|null}]}

Rules:
- school = the primary school name if printed anywhere on the schedule, otherwise null.
- classes[].school = if the schedule shows which school or campus a class is at (a section header, a location column, a building name, or a different school name next to some periods), put that school or campus name on that class; otherwise null.
- One entry per class.
- Many schedules repeat each class across days (A/B, odd/even, Day 1/Day 2), semesters (S1/S2) or quarters (Q1 to Q4). Return each class only once.
- block = the period or block number printed on that class's own row. Never copy one class's block to another. If periods differ by day, use the first one shown. If none is shown, null.
- Include every distinct class, including electives. Never return the same course twice to fill a slot.
- Count the distinct classes in the image before answering and return exactly that many.
- Skip lunch, homeroom, advisory, study hall, and breaks.
- Keep course names as printed.
- teacher = the teacher's name if shown, otherwise null.
- room = the room if shown, otherwise null.
- Do not invent classes or details that are not in the image.
${schoolName ? `\nSchool hint: ${schoolName}` : ''}`;

      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`;

      const geminiResponse = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: schedulePrompt },
                { inline_data: { mime_type: mimeType, data: base64 } },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
            maxOutputTokens: 2048,
          },
        }),
      });

      if (!geminiResponse.ok) {
        const errorData = await geminiResponse.json().catch(() => ({}));
        const errorMessage =
          (errorData as { error?: { message?: string } })?.error?.message ||
          `Gemini API error (${geminiResponse.status})`;
        return jsonResponse({ error: errorMessage }, geminiResponse.status);
      }

      const data = await geminiResponse.json();
      const text = (data as any)?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsedPayload = extractJsonObject(text);
      const classes = normalizeScheduleClasses(parsedPayload);
      const detectedSchool =
        cleanText((parsedPayload as { school?: unknown } | null)?.school, 100) || null;

      if (classes.length === 0) {
        return jsonResponse({ error: 'no_classes' }, 422);
      }

      return jsonResponse({ school: detectedSchool, classes });
    }

    // ── General AI proxy ───────────────────────────────────────────
    let geminiBody: Record<string, unknown>;

    if (contents) {
      // Multimodal request (images, etc.) — contents is already formatted
      geminiBody = { contents };
    } else if (prompt) {
      // Simple text prompt
      geminiBody = { contents: [{ parts: [{ text: prompt }] }] };
    } else {
      return jsonResponse({ error: 'Missing prompt or contents in request body' }, 400);
    }

    // ── Call Gemini API ────────────────────────────────────────────
    const selectedModel = model || DEFAULT_MODEL;
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${selectedModel}:generateContent?key=${GEMINI_API_KEY}`;

    const geminiResponse = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(geminiBody),
    });

    if (!geminiResponse.ok) {
      const errorData = await geminiResponse.json().catch(() => ({}));
      const errorMessage =
        (errorData as any)?.error?.message || `Gemini API error (${geminiResponse.status})`;
      return jsonResponse({ error: errorMessage }, geminiResponse.status);
    }

    const data = await geminiResponse.json();
    const text =
      (data as any)?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    return jsonResponse({ text });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500,
    );
  }
});
