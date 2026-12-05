import type { QuestionCategory } from '../types.ts';

const ARABIC_STOP_WORDS = new Set([
  'في', 'من', 'على', 'الى', 'عن', 'ان', 'إن', 'أن', 'ما', 'لا', 'لم', 'لن',
  'هو', 'هي', 'هم', 'هن', 'و', 'او', 'ثم', 'التي', 'الذي', 'الذين', 'اللذان',
  'هذا', 'هذه', 'ذلك', 'تلك', 'كل', 'بعض', 'مع', 'عند', 'بين', 'قد', 'لقد',
  'كان', 'كانت', 'يكون', 'تكون', 'بها', 'به', 'له', 'لها', 'منها', 'منه',
  'عليها', 'عليه', 'فيها', 'فيه', 'كما', 'مثل', 'اي', 'حيث', 'اذ', 'إذا',
  'درجة', 'درجات', 'علامة', 'علامات', 'يحسم', 'توزع', 'الفقرة', 'السؤال',
]);

/**
 * Step 1 of Arabic NLP Normalization:
 * Removes Tashkeel (diacritics), Tatweel, punctuation, and unifies
 * Alef, Teh Marbuta, and Alef Maksura variants so handwritten OCR output
 * can be accurately compared against the Syrian rubric text.
 */
export function normalizeArabicText(input: string): string {
  if (!input) return '';
  return input
    // Remove Tashkeel / Harakat (Fatha, Damma, Kasra, Shadda, Sukun, Tanween)
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    // Remove Tatweel (kashida)
    .replace(/\u0640/g, '')
    // Normalize Alef variants (أ إ آ ٱ -> ا)
    .replace(/[أإآٱ]/g, 'ا')
    // Normalize Alef Maksura (ى -> ي)
    .replace(/ى/g, 'ي')
    // Normalize Teh Marbuta (ة -> ه)
    .replace(/ة/g, 'ه')
    // Normalize Hamza on Waw / Ya
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    // Replace punctuation and non-letter/non-digit chars with spaces
    .replace(/[^\u0600-\u06FF0-9a-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeArabic(text: string, removeStopWords = true): string[] {
  const normalized = normalizeArabicText(text);
  if (!normalized) return [];
  const tokens = normalized.split(' ').filter((w) => w.length >= 2);
  if (!removeStopWords) return tokens;
  return tokens.filter((w) => !ARABIC_STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

export function levenshteinSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

export interface ArabicMatchResult {
  lexicalMatchPercent: number;
  matchedKeywords: string[];
  missingKeywords: string[];
}

/**
 * Compares OCR-extracted student handwriting against the rubric model answer
 * using fuzzy Arabic token matching (handles minor OCR character slips and
 * common student spelling variations).
 */
export function compareArabicAnswers(
  studentOcrText: string,
  modelAnswerText: string,
  category: QuestionCategory
): ArabicMatchResult {
  // For Quran & Hadith, keep more tokens for stricter wording comparison
  const strictWording = category === 'quran' || category === 'hadith';
  const modelTokens = Array.from(
    new Set(tokenizeArabic(modelAnswerText, !strictWording))
  );
  const studentTokens = tokenizeArabic(studentOcrText, !strictWording);

  if (modelTokens.length === 0) {
    return {
      lexicalMatchPercent: studentTokens.length > 0 ? 100 : 0,
      matchedKeywords: [],
      missingKeywords: [],
    };
  }

  if (studentTokens.length === 0) {
    return {
      lexicalMatchPercent: 0,
      matchedKeywords: [],
      missingKeywords: modelTokens.slice(0, 8),
    };
  }

  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];
  const fuzzyThreshold = strictWording ? 0.84 : 0.78;

  for (const target of modelTokens) {
    const isMatched = studentTokens.some(
      (st) => st === target || levenshteinSimilarity(st, target) >= fuzzyThreshold
    );
    if (isMatched) {
      matchedKeywords.push(target);
    } else {
      missingKeywords.push(target);
    }
  }

  const lexicalMatchPercent = Math.round(
    (matchedKeywords.length / modelTokens.length) * 100
  );

  return {
    lexicalMatchPercent,
    matchedKeywords: matchedKeywords.slice(0, 10),
    missingKeywords: missingKeywords.slice(0, 8),
  };
}
