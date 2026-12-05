import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import type { PrintedItem } from '../components/HandwritingToPrintConverter';
import type { ConfidenceLevel, ExamPageImage, Rubric } from '../types';
import { compareArabicAnswers, tokenizeArabic } from './arabicOcrComparison';
import { clampScore } from './gradingHelpers';

export const OFFLINE_OCR_READY_KEY = 'sullam_offline_ocr_ready_v1';

let workerPromise: Promise<Worker> | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      const rawBase = import.meta.env.BASE_URL || '/';
      const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
      const worker = await createWorker(['ara', 'eng'], OEM.DEFAULT, {
        workerPath: `${origin}${base}ocr/worker.min.js`,
        corePath: `${origin}${base}ocr/core`,
        langPath: `${origin}${base}ocr/lang`,
        cachePath: '.',
        cacheMethod: 'write',
      });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: '1',
      });
      try {
        localStorage.setItem(OFFLINE_OCR_READY_KEY, '1');
      } catch {
        // Ignore storage errors
      }
      return worker;
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

export async function prewarmOfflineOcr(): Promise<boolean> {
  try {
    await getOcrWorker();
    return true;
  } catch {
    return false;
  }
}

export function isOfflineOcrCached(): boolean {
  try {
    return localStorage.getItem(OFFLINE_OCR_READY_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Compresses & enhances image contrast on a canvas (max 960px) before passing
 * to Tesseract.js for fast, accurate local Arabic & English OCR in the browser.
 */
function prepareCanvasForLocalOcr(
  sourceDataUrl: string,
  maxDimension = 960
): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('تعذر تحميل الصورة للقراءة المحلية.'));
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('تعذر تهيئة معالجة الصورة المحلية.'));
        return;
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.filter = 'grayscale(100%) contrast(1.25)';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      ctx.filter = 'none';
      resolve(canvas);
    };
    img.src = sourceDataUrl;
  });
}

function cleanTesseractText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join('\n')
    .trim();
}

export async function runLocalBrowserOcr(
  sourceDataUrl: string
): Promise<{ extracted_text: string; has_text: boolean }> {
  const canvas = await prepareCanvasForLocalOcr(sourceDataUrl, 960);
  const worker = await getOcrWorker();
  const { data } = await worker.recognize(canvas);
  const extracted_text = cleanTesseractText(data?.text || '');
  return {
    extracted_text,
    has_text: extracted_text.length > 0,
  };
}

export async function runLocalPassageOcr(sourceDataUrl: string): Promise<{
  extracted_text: string;
  has_text: boolean;
  passage: {
    title: string;
    bodyText: string;
    isArabic: boolean;
  };
}> {
  const ocr = await runLocalBrowserOcr(sourceDataUrl);
  const lines = ocr.extracted_text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let title = '';
  let bodyText = ocr.extracted_text;
  if (lines.length >= 2 && lines[0].length <= 75 && !/[.،؟!]$/.test(lines[0])) {
    title = lines[0];
    bodyText = lines.slice(1).join('\n');
  }
  const isArabic = /[\u0600-\u06FF]/.test(ocr.extracted_text);

  return {
    extracted_text: ocr.extracted_text,
    has_text: ocr.has_text,
    passage: {
      title,
      bodyText,
      isArabic,
    },
  };
}

export async function runLocalHandwritingOcr(dataUrls: string[]): Promise<{
  title: string;
  printedText: string;
  items: PrintedItem[];
}> {
  const parts: string[] = [];
  for (const url of dataUrls) {
    const ocr = await runLocalBrowserOcr(url);
    if (ocr.has_text) {
      parts.push(ocr.extracted_text);
    }
  }
  const printedText = parts.join('\n\n').trim();
  const lines = printedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: PrintedItem[] = lines.map((line, idx) => {
    const match = line.match(
      /^([0-9٠-٩]{1,3}|س[0-9٠-٩]{1,2}|[أ-ي]|[a-zA-Z])[.\-)\]:/]+\s*(.+)$/
    );
    const text = match ? match[2].trim() : line;
    const number = match ? match[1].trim() : String(idx + 1);
    const isArabic = /[\u0600-\u06FF]/.test(text);
    return { number, text, isArabic };
  });

  const title =
    lines[0] && lines[0].length <= 65 && !/^[0-9٠-٩]+[.\-)]/.test(lines[0])
      ? lines[0]
      : 'نص محوّل إلى خط طباعة';

  return {
    title,
    printedText,
    items,
  };
}

function normalizeDigits(str: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  return str.replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)));
}

/**
 * Fully offline student paper OCR + rubric lexical comparison using Tesseract.js
 * and Arabic NLP normalization/fuzzy matching.
 */
export async function runLocalPaperGrading(
  rubric: Rubric,
  studentPages: ExamPageImage[]
): Promise<{
  studentName?: string;
  examNumber?: string;
  generalNotes: string;
  questions: Array<{
    questionId: string;
    score: number;
    ocrTranscribedText: string;
    studentAnswerSummary: string;
    lexicalMatchPercent: number;
    matchedKeywords: string[];
    missingKeywords: string[];
    feedback: string;
    confidence: ConfidenceLevel;
  }>;
}> {
  const ocrTexts: string[] = [];
  for (const page of studentPages) {
    const res = await runLocalBrowserOcr(page.dataUrl);
    if (res.has_text) {
      ocrTexts.push(res.extracted_text);
    }
  }
  const fullText = ocrTexts.join('\n\n').trim();
  const lines = fullText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let studentName: string | undefined;
  let examNumber: string | undefined;

  for (const line of lines.slice(0, 8)) {
    if (!studentName) {
      const nameMatch = line.match(
        /(?:اسم\s*الطالب(?:\s*الثلاثي)?|الاسم)\s*[:\-]?\s*(.+)/
      );
      if (nameMatch?.[1]) {
        const candidate = nameMatch[1].replace(/الرقم.*$/i, '').trim();
        if (candidate.length >= 2 && candidate.length <= 50) {
          studentName = candidate;
        }
      }
    }
    if (!examNumber) {
      const numMatch = line.match(
        /(?:الرقم\s*الامتحاني|الرقم)\s*[:\-]?\s*([0-9٠-٩]+)/
      );
      if (numMatch?.[1]) {
        examNumber = normalizeDigits(numMatch[1]);
      }
    }
  }

  // Group lines by detected question headers (e.g. "1-", "س1:", "(2)")
  const segmentByNum = new Map<number, string>();
  let currentQNum: number | null = null;
  for (const line of lines) {
    const normLine = normalizeDigits(line);
    const qMatch = normLine.match(
      /^(?:س|سؤال|Q)?\s*([0-9]{1,2})\s*[.\-)\]:/]+(?:\s*(.*))?$/
    );
    if (qMatch) {
      const n = Number(qMatch[1]);
      if (n >= 1 && n <= Math.max(20, rubric.questions.length + 2)) {
        currentQNum = n;
        const rest = (qMatch[2] || '').trim();
        if (rest) {
          segmentByNum.set(
            n,
            [segmentByNum.get(n), rest].filter(Boolean).join(' ')
          );
        }
        continue;
      }
    }
    if (currentQNum !== null) {
      segmentByNum.set(
        currentQNum,
        [segmentByNum.get(currentQNum), line].filter(Boolean).join(' ')
      );
    }
  }

  const questions = rubric.questions.map((rq, idx) => {
    const segmented = segmentByNum.get(rq.order) || segmentByNum.get(idx + 1);
    const candidateText = (segmented || fullText).trim();
    const targetRef = rq.modelAnswer?.trim() || rq.title;

    if (!candidateText) {
      return {
        questionId: rq.id,
        score: 0,
        ocrTranscribedText: '',
        studentAnswerSummary: 'لم يُقرأ نص واضح في الورقة لهذه الفقرة.',
        lexicalMatchPercent: 0,
        matchedKeywords: [],
        missingKeywords: tokenizeArabic(targetRef).slice(0, 6),
        feedback: 'تم التصحيح محلياً (أوفلاين) — يرجى التحقق من إجابة الطالب يدوياً.',
        confidence: 'low' as ConfidenceLevel,
      };
    }

    const match = compareArabicAnswers(candidateText, targetRef, rq.category);
    const rawScore = (match.lexicalMatchPercent / 100) * rq.maxMarks;
    const score = clampScore(rawScore, rq.maxMarks);
    const confidence: ConfidenceLevel =
      match.lexicalMatchPercent >= 65
        ? 'high'
        : match.lexicalMatchPercent >= 30
          ? 'medium'
          : 'low';

    const snippet =
      candidateText.length > 220
        ? `${candidateText.slice(0, 220)}...`
        : candidateText;

    return {
      questionId: rq.id,
      score,
      ocrTranscribedText: snippet,
      studentAnswerSummary: segmented
        ? snippet
        : 'تمت مطابقة النص المستخرج من كامل الورقة محلياً.',
      lexicalMatchPercent: match.lexicalMatchPercent,
      matchedKeywords: match.matchedKeywords,
      missingKeywords: match.missingKeywords,
      feedback: `تصحيح محلي بدون إنترنت — تطابق المصطلحات ${match.lexicalMatchPercent}%${
        match.matchedKeywords.length > 0
          ? ` (المطابقة: ${match.matchedKeywords.slice(0, 4).join('، ')})`
          : ''
      }.`,
      confidence,
    };
  });

  return {
    studentName,
    examNumber,
    generalNotes: fullText
      ? 'تم التصحيح محلياً داخل الجهاز (وضع عدم الاتصال) — يُنصح بمراجعة العلامات السريعة قبل الحفظ.'
      : 'لم يتم التقاط نص واضح بالمسح المحلي — يرجى تقييم الأسئلة يدوياً.',
    questions,
  };
}
