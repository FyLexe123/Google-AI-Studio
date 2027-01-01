import { UserQuestionItem, UserQuestionOption } from '../types/opencode';

const EXPLICIT_QUESTION_FENCE_LANGS = new Set([
  'questions',
  'question',
  'ask_user_questions',
  'askuserquestion',
  'quiz-questions',
]);

function tryParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw.trim());
  } catch {
    return undefined;
  }
}

function normalizeOptions(rawOptions: unknown): UserQuestionOption[] {
  let list: unknown = rawOptions;
  if (typeof list === 'string') {
    list = tryParseJson(list);
  }
  if (!Array.isArray(list)) return [];

  return list
    .slice(0, 5)
    .map((entry): UserQuestionOption | null => {
      if (typeof entry === 'string') {
        const label = entry.trim();
        return label ? { label } : null;
      }
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
      const obj = entry as Record<string, unknown>;
      const label = String(obj.label ?? obj.title ?? obj.text ?? obj.name ?? obj.value ?? '').trim();
      if (!label) return null;
      const descRaw = obj.description ?? obj.desc ?? obj.subtitle ?? obj.detail ?? obj.hint;
      const description = typeof descRaw === 'string' && descRaw.trim() ? descRaw.trim() : undefined;
      return { label, description };
    })
    .filter((o): o is UserQuestionOption => o !== null);
}

/**
 * Strictly normalizes any tool-call argument or parsed JSON payload into UserQuestionItem[].
 * Supports { questions: [...] }, { items: [...] }, plain arrays, JSON strings, and option aliases.
 */
export function normalizeUserQuestions(raw: unknown): UserQuestionItem[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    value = tryParseJson(value);
  }
  if (!value || typeof value !== 'object') return [];

  let list: unknown[] = [];
  if (Array.isArray(value)) {
    list = value;
  } else {
    const obj = value as Record<string, unknown>;
    let inner: unknown = obj.questions ?? obj.items ?? obj.prompts;
    if (typeof inner === 'string') {
      inner = tryParseJson(inner);
    }
    if (Array.isArray(inner)) {
      list = inner;
    } else if (typeof obj.question === 'string' && obj.options !== undefined) {
      list = [obj];
    }
  }

  return list
    .slice(0, 4)
    .map((entry): UserQuestionItem | null => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
      const q = entry as Record<string, unknown>;
      const question = String(q.question ?? q.title ?? q.prompt ?? q.text ?? q.header ?? '').trim();
      if (!question) return null;
      const options = normalizeOptions(q.options ?? q.choices ?? q.answers ?? q.items ?? q.values);
      if (options.length === 0) return null;
      return { question, options };
    })
    .filter((q): q is UserQuestionItem => q !== null);
}

/**
 * Finds the balanced closing brace index for a JSON object starting at startIdx.
 */
function findMatchingBrace(text: string, startIdx: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export interface ExtractedQuestionsResult {
  questions: UserQuestionItem[];
  strippedText: string;
  hasStreamingQuestionsFence: boolean;
}

/**
 * Extracts ```questions / ```json { "questions": [...] } / bare JSON question payloads
 * from model response text and returns the text with those blocks cleanly removed.
 */
export function extractQuestionsFromText(rawText: string): ExtractedQuestionsResult {
  if (!rawText) {
    return { questions: [], strippedText: '', hasStreamingQuestionsFence: false };
  }

  let questions: UserQuestionItem[] = [];
  let hasStreamingQuestionsFence = false;
  const parts = rawText.split(/(```[\s\S]*?(?:```|$))/g);
  const keptParts: string[] = [];

  for (const part of parts) {
    if (!part.startsWith('```')) {
      keptParts.push(part);
      continue;
    }

    const isClosed = part.length >= 6 && part.endsWith('```');
    const firstNl = part.indexOf('\n');
    const lang = (firstNl > 3 ? part.slice(3, firstNl) : part.slice(3)).trim().toLowerCase();
    const body =
      firstNl > -1
        ? isClosed
          ? part.slice(firstNl + 1, -3)
          : part.slice(firstNl + 1)
        : '';

    const isExplicit = EXPLICIT_QUESTION_FENCE_LANGS.has(lang);
    const isJsonLike = lang === 'json' || lang === 'jsonc' || lang === '';

    if (isExplicit) {
      if (!isClosed) {
        hasStreamingQuestionsFence = true;
        continue;
      }
      const parsed = normalizeUserQuestions(body);
      if (parsed.length > 0) {
        if (questions.length === 0) questions = parsed;
        continue;
      }
    }

    if (isJsonLike) {
      if (!isClosed) {
        if (/"questions"\s*:\s*\[/.test(body)) {
          hasStreamingQuestionsFence = true;
          continue;
        }
        keptParts.push(part);
        continue;
      }
      if (body.includes('"questions"') || body.includes('"options"')) {
        const parsed = normalizeUserQuestions(body);
        if (parsed.length > 0) {
          if (questions.length === 0) questions = parsed;
          continue;
        }
      }
    }

    keptParts.push(part);
  }

  let strippedText = keptParts.join('');

  // Fallback: detect a bare raw JSON object { "questions": [...] } outside fences
  if (questions.length === 0 && /"questions"\s*:\s*\[/.test(strippedText)) {
    const keyMatch = strippedText.match(/\{\s*"questions"\s*:/);
    if (keyMatch && keyMatch.index !== undefined) {
      const startIdx = keyMatch.index;
      const endIdx = findMatchingBrace(strippedText, startIdx);
      if (endIdx > startIdx) {
        const jsonCandidate = strippedText.slice(startIdx, endIdx + 1);
        const parsed = normalizeUserQuestions(jsonCandidate);
        if (parsed.length > 0) {
          questions = parsed;
          strippedText = (strippedText.slice(0, startIdx) + strippedText.slice(endIdx + 1)).trim();
        }
      } else {
        // Unclosed bare JSON streaming right now — suppress raw text flash
        hasStreamingQuestionsFence = true;
        strippedText = strippedText.slice(0, startIdx).trim();
      }
    }
  }

  return {
    questions,
    strippedText: strippedText.trim(),
    hasStreamingQuestionsFence,
  };
}
