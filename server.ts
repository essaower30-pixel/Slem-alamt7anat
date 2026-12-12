import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Rubric, StudentExamResult, TeacherProfile } from './src/types.ts';
import { compareArabicAnswers } from './src/utils/arabicOcrComparison.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const DEFAULT_PROFILE: TeacherProfile = {
  teacherName: '',
  schoolName: '',
  governorate: 'دمشق',
  defaultSubject: 'التربية الدينية الإسلامية',
};

interface StoredTeacherAccount {
  uid: string;
  fullName: string;
  contact: string;
  authKey: string;
  subject: string;
  schoolName: string;
  governorate: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

interface StoreData {
  rubrics: Rubric[];
  results: StudentExamResult[];
  profile?: TeacherProfile;
  teachers?: StoredTeacherAccount[];
}

function ensureStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreData = {
      rubrics: [],
      results: [],
      profile: DEFAULT_PROFILE,
      teachers: [],
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const existingRubrics = Array.isArray(parsed.rubrics)
      ? parsed.rubrics.filter(
          (r) =>
            !String(r.id || '').startsWith('preset-') &&
            String(r.title || '').trim() !== 'سلم التاريخ جديد'
        )
      : [];

    if (
      Array.isArray(parsed.rubrics) &&
      existingRubrics.length !== parsed.rubrics.length
    ) {
      try {
        writeStore({
          rubrics: existingRubrics,
          results: Array.isArray(parsed.results) ? parsed.results : [],
          profile: parsed.profile ? { ...DEFAULT_PROFILE, ...parsed.profile } : DEFAULT_PROFILE,
          teachers: Array.isArray(parsed.teachers) ? parsed.teachers : [],
        });
      } catch {
        // Ignore non-fatal write errors during store read cleanup
      }
    }

    return {
      rubrics: existingRubrics,
      results: Array.isArray(parsed.results) ? parsed.results : [],
      profile: parsed.profile ? { ...DEFAULT_PROFILE, ...parsed.profile } : DEFAULT_PROFILE,
      teachers: Array.isArray(parsed.teachers) ? parsed.teachers : [],
    };
  } catch {
    return {
      rubrics: [],
      results: [],
      profile: DEFAULT_PROFILE,
      teachers: [],
    };
  }
}

function writeStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('مفتاح GEMINI_API_KEY غير مضبوط في إعدادات البيئة (Secrets).');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const IMAGE_OCR_SYSTEM_INSTRUCTION = [
  'استخرج النص المكتوب بخط اليد في هذه الصورة بدقة تامة وحرفية. تعرف أولاً على موضوع المادة الدراسية (سواء كانت علمية أو أدبية) واستخدم سياقها لفهم الكلمات غير الواضحة. التزم بالقواعد التالية:',
  '1. اكتب النصوص العربية بشكل سليم وواضح ومرتب.',
  '2. إذا وجدت أي رموز علمية، معادلات رياضية، أرقام، أو مصطلحات باللغة الإنجليزية أو الفرنسية، اكتبها بدقة في مكانها الصحيح دون عكس اتجاه الجملة.',
  '3. حافظ على ترتيب وتنسيق الفقرات والأسئلة كما هي في الورقة.',
  '4. إذا كانت هناك خيارات متعددة أو إجابات محددة (بدائرة أو خط)، وضح الإجابة المختارة بجانب كل سؤال.',
].join('\n');

const OCR_MODEL_CHAIN = [
  'gemini-2.5-flash',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

const GRADING_MODEL_CHAIN = [
  'gemini-2.5-flash',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

// Track temporarily rate-limited or unsupported models to avoid repeated 429/404 hits
const modelCooldownUntil = new Map<string, number>();

const MODEL_ATTEMPT_TIMEOUT_MS = 22_000;

async function withTimeout<T>(promise: Promise<T>, ms: number, model: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`DEADLINE_EXCEEDED: [${model}] exceeded ${ms}ms`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>,
  modelOrder: readonly string[] = OCR_MODEL_CHAIN
) {
  const now = Date.now();
  const orderedModels = modelOrder.filter(
    (m) => (modelCooldownUntil.get(m) || 0) <= now
  );
  const candidates =
    orderedModels.length > 0 ? orderedModels : [modelOrder[0] || 'gemini-2.5-flash'];

  const attempts: Array<{ model: string; delayMs: number }> = candidates.map(
    (model, idx) => ({
      model,
      delayMs: idx === 0 ? 0 : 80,
    })
  );

  const attemptErrors: string[] = [];
  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt.delayMs));
    }
    try {
      let nextConfig = params.config;
      if (nextConfig) {
        if (attempt.model === 'gemini-2.5-flash') {
          nextConfig = {
            ...nextConfig,
            thinkingConfig: { thinkingBudget: 0 },
          };
        } else if (attempt.model.startsWith('gemini-4-')) {
          const { temperature: _omitTemp, ...rest } = nextConfig;
          nextConfig = {
            ...rest,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          };
        } else if (attempt.model === 'gemini-3.1-flash-lite') {
          const { temperature: _omitTemp, ...rest } = nextConfig;
          nextConfig = {
            ...rest,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          };
        } else if (nextConfig.thinkingConfig) {
          const { thinkingConfig: _omitThinking, ...rest } = nextConfig;
          nextConfig = rest;
        }
      }

      const res = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          ...params,
          config: nextConfig,
        }),
        MODEL_ATTEMPT_TIMEOUT_MS,
        attempt.model
      );

      const txt = (res.text ?? '').trim();
      if (!txt || txt === '{}') {
        const reason = res.candidates?.[0]?.finishReason || 'EMPTY_TEXT';
        const info = `[${attempt.model}] empty response (${reason})`;
        attemptErrors.push(info);
        lastErr = new Error(info);
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const info = `[${attempt.model}] ${msg.slice(0, 220)}`;
      attemptErrors.push(info);

      const isRateLimit =
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.toLowerCase().includes('rate limit') ||
        msg.toLowerCase().includes('quota');
      const isNotFound = msg.includes('404') || msg.includes('NOT_FOUND');
      const isTransient =
        isRateLimit ||
        isNotFound ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('DEADLINE_EXCEEDED');

      if (isRateLimit) {
        const retryMatch = msg.match(/retry in\s+([\d.]+)s/i);
        const cooldownMs = retryMatch
          ? Math.min(90_000, Math.ceil(Number(retryMatch[1]) * 1000))
          : 45_000;
        modelCooldownUntil.set(attempt.model, Date.now() + cooldownMs);
      } else if (isNotFound) {
        modelCooldownUntil.set(attempt.model, Date.now() + 24 * 60 * 60_000);
      }

      if (!isTransient) {
        break;
      }
    }
  }
  const combined = new Error(
    `${lastErr instanceof Error ? lastErr.message : String(lastErr)} | attempts: ${attemptErrors.join(' ; ')}`
  );
  console.error('[Gemini generateContentWithRetry failed]', combined.message);
  throw combined;
}

function formatGeminiError(err: unknown): { status: number; message: string; detail?: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  if (rawMessage.includes('GEMINI_API_KEY')) {
    return { status: 429, message: rawMessage };
  }
  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID')) {
    return {
      status: 400,
      message: 'تعذر التحقق من مفتاح Gemini API. يرجى التأكد من صلاحية المفتاح في لوحة Settings > Secrets.',
      detail: rawMessage.slice(0, 240),
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    const retryMatch = rawMessage.match(/retry in\s+([\d.]+)s/i);
    const waitSec = retryMatch ? Math.max(5, Math.ceil(Number(retryMatch[1]))) : null;
    const isDailyOrBillingQuota =
      rawMessage.includes('PerDay') ||
      rawMessage.includes('billing') ||
      rawMessage.includes('plan');

    if (isDailyOrBillingQuota) {
      return {
        status: 429,
        message:
          'تم تجاوز حصة Gemini API المتاحة حالياً. يرجى المحاولة لاحقاً أو التحقق من خطة المفتاح في Settings > Secrets.',
        detail: rawMessage.slice(0, 240),
      };
    }

    return {
      status: 429,
      message: waitSec
        ? `تم تجاوز حد الطلبات المؤقت لخدمة Gemini (${waitSec} ث). يرجى المحاولة بعد قليل.`
        : 'تم تجاوز حد الطلبات المؤقت لخدمة Gemini. يرجى المحاولة بعد قليل.',
      detail: rawMessage.slice(0, 240),
    };
  }
  if (rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE') || rawMessage.includes('high demand') || rawMessage.includes('DEADLINE_EXCEEDED')) {
    // Use HTTP 422 instead of 503 so reverse proxies (Cloud Run / GFE) never intercept and replace JSON with HTML error pages
    return {
      status: 422,
      message: 'الخادم يشهد ضغطاً مؤقتاً الآن. يرجى إعادة المحاولة خلال ثوانٍ قليلة.',
      detail: rawMessage.slice(0, 800),
    };
  }
  return {
    status: 422,
    message: 'تعذر إتمام قراءة الصورة حالياً. يرجى قص الصورة على النص المطلوب فقط وإعادة المحاولة.',
    detail: rawMessage.slice(0, 800),
  };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '60mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/app-info', (_req, res) => {
    const appUrl = (process.env.APP_URL || '').trim();
    const sharedUrl = appUrl.includes('ais-dev-')
      ? appUrl.replace('ais-dev-', 'ais-pre-')
      : appUrl;
    res.json({ appUrl, sharedUrl });
  });

  // Simple Teacher Account Registration & Login (supports short passwords and works without Firebase Console Auth setup)
  app.post('/api/auth/register', (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const contact = String(req.body?.contact || '').trim();
    const authKey = String(req.body?.authKey || contact).trim().toLowerCase();
    const password = String(req.body?.password || '');
    const subject = String(req.body?.subject || '').trim() || 'التربية الدينية الإسلامية';

    if (fullName.length < 2) {
      res.status(400).json({ error: 'يرجى إدخال الاسم الكامل للمدرس.' });
      return;
    }
    if (!authKey) {
      res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني أو رقم الهاتف.' });
      return;
    }
    if (!password) {
      res.status(400).json({ error: 'يرجى إدخال كلمة المرور.' });
      return;
    }

    const store = ensureStore();
    const teachers = store.teachers || [];
    const exists = teachers.find((t) => t.authKey === authKey);
    if (exists) {
      res.status(409).json({
        error: 'هذا البريد أو رقم الهاتف مسجّل مسبقاً. يمكنك الدخول مباشرة من تبويب «تسجيل الدخول».',
      });
      return;
    }

    const salt = randomBytes(16).toString('hex');
    const passwordHash = scryptSync(password, salt, 64).toString('hex');
    const uid = `teacher_${createHash('sha256').update(authKey).digest('hex').slice(0, 20)}`;
    const now = new Date().toISOString();

    const account: StoredTeacherAccount = {
      uid,
      fullName,
      contact,
      authKey,
      subject,
      schoolName: '',
      governorate: 'دمشق',
      passwordSalt: salt,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    };

    store.teachers = [account, ...teachers];
    writeStore(store);

    res.json({
      session: {
        uid: account.uid,
        fullName: account.fullName,
        subject: account.subject,
        contact: account.contact,
        schoolName: account.schoolName,
        governorate: account.governorate,
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const authKey = String(req.body?.authKey || req.body?.contact || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!authKey || !password) {
      res.status(400).json({ error: 'يرجى إدخال البريد/رقم الهاتف وكلمة المرور.' });
      return;
    }

    const store = ensureStore();
    const account = (store.teachers || []).find((t) => t.authKey === authKey);
    if (!account) {
      res.status(404).json({
        error: 'لم يتم العثور على هذا الحساب. يمكنك إنشاء حساب جديد من تبويب «تسجيل مدرس جديد».',
      });
      return;
    }

    const candidateHash = scryptSync(password, account.passwordSalt, 64);
    const storedHash = Buffer.from(account.passwordHash, 'hex');
    if (
      candidateHash.length !== storedHash.length ||
      !timingSafeEqual(candidateHash, storedHash)
    ) {
      res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
      return;
    }

    res.json({
      session: {
        uid: account.uid,
        fullName: account.fullName,
        subject: account.subject,
        contact: account.contact,
        schoolName: account.schoolName,
        governorate: account.governorate,
      },
    });
  });

  // Rubrics CRUD
  app.get('/api/rubrics', (_req, res) => {
    const store = ensureStore();
    res.json({ rubrics: store.rubrics });
  });

  app.post('/api/rubrics', (req, res) => {
    const rubric = req.body?.rubric as Rubric | undefined;
    if (!rubric || typeof rubric.id !== 'string' || !rubric.title?.trim() || !Array.isArray(rubric.questions)) {
      res.status(400).json({ error: 'بيانات سلم التصحيح غير مكتملة.' });
      return;
    }

    const store = ensureStore();
    const now = new Date().toISOString();
    const sanitizedBooks = Array.isArray(rubric.books)
      ? rubric.books.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 10)
      : undefined;

    const sanitizedExamDate =
      typeof rubric.examDate === 'string' && rubric.examDate.trim()
        ? rubric.examDate.trim().slice(0, 40)
        : undefined;

    const { examDate: _omitExamDate, ...restRubric } = rubric;

    const sanitized: Rubric = {
      ...restRubric,
      title: rubric.title.trim(),
      gradeLevel: (rubric.gradeLevel || '').trim() || 'الصف التاسع (التعليم الأساسي)',
      subject: (rubric.subject || '').trim() || 'التربية الدينية الإسلامية',
      ...(sanitizedExamDate ? { examDate: sanitizedExamDate } : {}),
      ...(sanitizedBooks && sanitizedBooks.length > 0 ? { books: sanitizedBooks } : {}),
      totalMarks: Number(rubric.totalMarks) || rubric.questions.reduce((s, q) => s + Number(q.maxMarks || 0), 0),
      passPercentage: Math.min(90, Math.max(10, Number(rubric.passPercentage) || 40)),
      updatedAt: now,
      createdAt: rubric.createdAt || now,
      questions: rubric.questions.map((q, idx) => ({
        id: q.id || `q-${Date.now()}-${idx}`,
        order: idx + 1,
        title: (q.title || `السؤال ${idx + 1}`).trim(),
        category: q.category || 'aqeedah',
        maxMarks: Math.max(0.5, Number(q.maxMarks) || 0),
        modelAnswer: (q.modelAnswer || '').trim(),
        gradingNotes: (q.gradingNotes || '').trim(),
        ...(q.bookName?.trim() ? { bookName: q.bookName.trim() } : {}),
        ...(q.passageTitle?.trim() ? { passageTitle: q.passageTitle.trim() } : {}),
        ...(q.passageText?.trim() ? { passageText: q.passageText.trim() } : {}),
      })),
    };

    const existingIdx = store.rubrics.findIndex((r) => r.id === sanitized.id);
    if (existingIdx >= 0) {
      store.rubrics[existingIdx] = sanitized;
    } else {
      store.rubrics.unshift(sanitized);
    }

    writeStore(store);
    res.json({ rubric: sanitized, rubrics: store.rubrics });
  });

  app.delete('/api/rubrics/:id', (req, res) => {
    const { id } = req.params;
    const store = ensureStore();
    store.rubrics = store.rubrics.filter((r) => r.id !== id);
    writeStore(store);
    res.json({ rubrics: store.rubrics });
  });

  // Results CRUD
  app.get('/api/results', (req, res) => {
    const store = ensureStore();
    const rubricId = typeof req.query.rubricId === 'string' ? req.query.rubricId : '';
    const results = rubricId
      ? store.results.filter((r) => r.rubricId === rubricId)
      : store.results;
    res.json({ results });
  });

  app.post('/api/results', (req, res) => {
    const result = req.body?.result as StudentExamResult | undefined;
    if (!result || typeof result.id !== 'string' || !result.studentName?.trim() || !Array.isArray(result.questionResults)) {
      res.status(400).json({ error: 'بيانات نتيجة الطالب غير مكتملة (يرجى إدخال اسم الطالب).' });
      return;
    }

    const store = ensureStore();
    const existingIdx = store.results.findIndex((r) => r.id === result.id);
    if (existingIdx >= 0) {
      store.results[existingIdx] = result;
    } else {
      store.results.unshift(result);
    }
    writeStore(store);
    res.json({ result, results: store.results });
  });

  app.delete('/api/results/:id', (req, res) => {
    const { id } = req.params;
    const store = ensureStore();
    store.results = store.results.filter((r) => r.id !== id);
    writeStore(store);
    res.json({ results: store.results });
  });

  // Teacher Profile CRUD
  app.get('/api/profile', (_req, res) => {
    const store = ensureStore();
    res.json({ profile: store.profile || DEFAULT_PROFILE });
  });

  app.post('/api/profile', (req, res) => {
    const profile = req.body?.profile as Partial<TeacherProfile> | undefined;
    if (!profile || typeof profile !== 'object') {
      res.status(400).json({ error: 'بيانات الحساب غير صالحة.' });
      return;
    }
    const store = ensureStore();
    const updated: TeacherProfile = {
      teacherName: String(profile.teacherName || '').trim(),
      schoolName: String(profile.schoolName || '').trim(),
      governorate: String(profile.governorate || 'دمشق').trim(),
      defaultSubject: String(profile.defaultSubject || 'التربية الدينية الإسلامية').trim(),
    };
    store.profile = updated;
    writeStore(store);
    res.json({ profile: updated });
  });

  // High-Accuracy Single-Pass AI Exam Paper Grading Endpoint (gemini-2.5-pro + high resolution + concise JSON)
  const EXACT_STUDENT_ROSTER_RULE =
    'طابق اسم الطالب المكتوب بخط اليد في الورقة مع أقرب اسم مطابق له من قائمة الطلاب المرفقة لضمان كتابة الاسم الرباعي بدقة 100% دون أي أخطاء إملائية، وإذا لم يتم إرفاق قائمة فاقرأ الاسم حرفاً بحرف بعناية فائقة دون تخمين.';

  const buildStudentRosterInstruction = (studentRoster?: unknown): string => {
    const normalized = Array.isArray(studentRoster)
      ? Array.from(
          new Set(
            studentRoster
              .map((name) => String(name || '').trim().replace(/\s+/g, ' '))
              .filter((name) => name.length >= 2)
          )
        ).slice(0, 300)
      : [];

    if (normalized.length === 0) {
      return EXACT_STUDENT_ROSTER_RULE;
    }

    return [
      EXACT_STUDENT_ROSTER_RULE,
      `قائمة أسماء طلاب الصف المعتمدة (${normalized.length} طالباً):`,
      ...normalized.map((name, idx) => `${idx + 1}. ${name}`),
    ].join('\n');
  };

  app.post('/api/grade-paper', async (req, res) => {
    try {
      const rubric = req.body?.rubric as Rubric | undefined;
      const images = req.body?.images as Array<{ mimeType: string; base64: string }> | undefined;
      const rubricImages = req.body?.rubricImages as Array<{ mimeType: string; base64: string }> | undefined;
      const verifiedOcrText =
        typeof req.body?.verifiedOcrText === 'string' ? req.body.verifiedOcrText.trim() : '';
      const schoolName =
        typeof req.body?.schoolName === 'string' ? req.body.schoolName.trim() : '';
      const studentRoster = req.body?.studentRoster;

      if (!rubric || !Array.isArray(rubric.questions) || rubric.questions.length === 0) {
        res.status(400).json({ error: 'يرجى تحديد سلم تصحيح يحتوي على أسئلة أولاً.' });
        return;
      }
      const hasImages = Array.isArray(images) && images.length > 0;
      if (!hasImages && !verifiedOcrText) {
        res.status(400).json({ error: 'يرجى تصوير أو رفع صورة واحدة على الأقل لورقة الطالب أو استخراج النص أولاً.' });
        return;
      }

      const ai = getAiClient();

      const rubricSummaryText = rubric.questions
        .map(
          (q) =>
            `- questionId="${q.id}" | س${q.order}: ${q.title} | العظمى: ${q.maxMarks} | الإجابة النموذجية: ${q.modelAnswer || 'وفق المنهاج'}${q.gradingNotes ? ` | ضوابط: ${q.gradingNotes}` : ''}`
        )
        .join('\n');

      const rosterInstruction = buildStudentRosterInstruction(studentRoster);

      // Fast Text-Only Mode: when printed/extracted text is already provided without images (~1s)
      const isTextOnlyGrading = Boolean(verifiedOcrText) && !hasImages;

      const rubricImageParts =
        !isTextOnlyGrading && Array.isArray(rubricImages) && rubricImages.length > 0
          ? [
              { text: 'صور السلم:' },
              ...rubricImages.map((img) => ({
                inlineData: {
                  mimeType: img.mimeType || 'image/jpeg',
                  data: img.base64,
                },
              })),
              { text: 'ورقة الطالب:' },
            ]
          : [];

      const imageParts = !isTextOnlyGrading && Array.isArray(images)
        ? images.map((img) => ({
            inlineData: {
              mimeType: img.mimeType || 'image/jpeg',
              data: img.base64,
            },
          }))
        : [];

      const promptText = isTextOnlyGrading
        ? `
أنت مصحح امتحانات دقيق ومنصف لمادة «${rubric.subject}» (${rubric.gradeLevel})${schoolName ? ` [المدرسة: ${schoolName}]` : ''}.
تم استخراج نص ورقة الطالب أدناه بخط الطباعة. قارن كل إجابة بالسلم المعتمد وأخرج JSON مختصراً ومباشراً فقط (دون شروحات طويلة):

${rosterInstruction}

النص المستخرج من ورقة الطالب:
${verifiedOcrText}

السلم (${rubric.title}):
${rubricSummaryText}

التعليمات:
1. استخرج studentName من النص (وطابقه مع قائمة الطلاب إن وجدت) واستخرج examNumber (أو "").
2. لكل سؤال في السلم (بنفس questionId): اكتب في studentAnswer إجابة الطالب المقابلة له من النص المستخرج، واحسب score المستحقة (بين 0 والعظمى بمضاعفات 0.5) بإنصاف وفق المعنى والصياغة العلمية أو الأدبية الصحيحة.
3. حدد confidence ("high" ما لم يكن هناك نقص أو غموض واضح).
`.trim()
        : `
اقرأ ورقة طالب في مادة «${rubric.subject}» (${rubric.gradeLevel})${schoolName ? ` [مرجع المدرسة: ${schoolName}]` : ''} وقارنها مباشرة بالسلم وأخرج JSON مختصراً ومباشراً فقط (دون شروحات طويلة):
${verifiedOcrText ? `\nالنص المستخرج من الورقة:\n${verifiedOcrText}\n` : ''}
${rosterInstruction}

السلم (${rubric.title}):
${rubricSummaryText}

التعليمات:
1. استخرج studentName: ${EXACT_STUDENT_ROSTER_RULE} واستخرج examNumber (أو "").
2. لكل سؤال في السلم (بنفس questionId): اكتب في studentAnswer إجابة الطالب الحرفية المقروءة باختصار ودقة (تجنب التخمين القاموسي)، واحسب score المستحقة (بين 0 والعظمى بمضاعفات 0.5) بإنصاف ودون حسم بسبب رداءة الخط.
3. حدد confidence ("high" أو "medium" أو "low" فقط إذا كان الخط غير واضح).
`.trim();

      const response = await generateContentWithRetry(
        ai,
        {
          contents: {
            parts: [...rubricImageParts, ...imageParts, { text: promptText }],
          },
          config: {
            systemInstruction: isTextOnlyGrading
              ? 'أنت مصحح امتحانات سوري دقيق ومنصف. صحح إجابات الطالب النصية مقارنةً بسلم التصحيح وأخرج JSON منظماً فوراً.'
              : IMAGE_OCR_SYSTEM_INSTRUCTION,
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                studentName: { type: Type.STRING },
                examNumber: { type: Type.STRING },
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      questionId: { type: Type.STRING },
                      studentAnswer: { type: Type.STRING },
                      score: { type: Type.NUMBER },
                      confidence: { type: Type.STRING },
                    },
                    required: ['questionId', 'studentAnswer', 'score', 'confidence'],
                  },
                },
              },
              required: ['studentName', 'examNumber', 'questions'],
            },
          },
        },
        GRADING_MODEL_CHAIN
      );

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      // Deterministic Arabic Normalization & Keyword Matching in 0ms
      const normalizedQuestions = rubric.questions.map((rq) => {
        const aiItem = Array.isArray(parsed.questions)
          ? parsed.questions.find((item: { questionId?: string }) => item.questionId === rq.id)
          : undefined;
        const ocrText = String(aiItem?.studentAnswer || '').trim();
        const matchMetrics = compareArabicAnswers(
          ocrText,
          rq.modelAnswer || rq.title,
          rq.category
        );

        const rawScore = Number(aiItem?.score ?? 0);
        const clamped = Math.max(0, Math.min(rq.maxMarks, Math.round(rawScore * 2) / 2));
        const conf =
          aiItem?.confidence === 'high' || aiItem?.confidence === 'low'
            ? aiItem.confidence
            : 'medium';

        const conciseStatus =
          conf === 'low'
            ? 'الخط غير واضح — يرجى مراجعة الورقة'
            : clamped >= rq.maxMarks
              ? 'إجابة مطابقة للسلم'
              : clamped > 0
                ? 'درجة جزئية وفق السلم'
                : ocrText
                  ? 'غير مطابقة للسلم'
                  : 'لم تُرصد إجابة';

        return {
          questionId: rq.id,
          score: Number.isNaN(clamped) ? 0 : clamped,
          ocrTranscribedText: ocrText,
          studentAnswerSummary: ocrText || 'لم تُرصد إجابة واضحة لهذا السؤال.',
          lexicalMatchPercent: matchMetrics.lexicalMatchPercent,
          matchedKeywords: matchMetrics.matchedKeywords,
          missingKeywords: matchMetrics.missingKeywords,
          feedback: conciseStatus,
          confidence: conf,
        };
      });

      const resolvedFullOcr =
        verifiedOcrText ||
        normalizedQuestions
          .map((nq, i) =>
            nq.ocrTranscribedText ? `س${i + 1}: ${nq.ocrTranscribedText}` : ''
          )
          .filter(Boolean)
          .join('\n');

      res.json({
        grading: {
          studentName: String(parsed.studentName || '').trim(),
          examNumber: String(parsed.examNumber || '').trim(),
          section: '',
          generalNotes: '',
          fullOcrText: resolvedFullOcr,
          questions: normalizedQuestions,
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Fast Re-Comparison Endpoint when Teacher Clarifies Handwritten OCR Text
  app.post('/api/regrade-text', async (req, res) => {
    try {
      const rubric = req.body?.rubric as Rubric | undefined;
      const fullOcrText =
        typeof req.body?.fullOcrText === 'string' ? req.body.fullOcrText.trim() : '';
      const questionEdits = Array.isArray(req.body?.questionEdits)
        ? (req.body.questionEdits as Array<{ questionId: string; ocrText: string }>)
        : [];

      if (!rubric || !Array.isArray(rubric.questions) || rubric.questions.length === 0) {
        res.status(400).json({ error: 'بيانات سلم التصحيح غير مكتملة.' });
        return;
      }
      if (!fullOcrText && questionEdits.length === 0) {
        res.status(400).json({ error: 'يرجى تزويد نص إجابة الطالب لإعادة المقارنة.' });
        return;
      }

      const ai = getAiClient();
      const rubricSummaryText = rubric.questions
        .map((q) => {
          const edited = questionEdits.find((e) => e.questionId === q.id);
          return (
            `- questionId="${q.id}" | س${q.order}: ${q.title} | العظمى: ${q.maxMarks} | النموذجية: ${q.modelAnswer || 'وفق المنهاج'}` +
            (edited?.ocrText?.trim() ? ` | إجابة الطالب: ${edited.ocrText.trim()}` : '')
          );
        })
        .join('\n');

      const promptText = `
قارن إجابات الطالب التالية مع سلم مادة «${rubric.subject}» وأعد JSON مختصراً للدرجات فقط:
${fullOcrText ? `النص الكامل:\n${fullOcrText}\n` : ''}
${rubricSummaryText}
`.trim();

      const response = await generateContentWithRetry(
        ai,
        {
          contents: { parts: [{ text: promptText }] },
          config: {
            systemInstruction: IMAGE_OCR_SYSTEM_INSTRUCTION,
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      questionId: { type: Type.STRING },
                      studentAnswer: { type: Type.STRING },
                      score: { type: Type.NUMBER },
                    },
                    required: ['questionId', 'studentAnswer', 'score'],
                  },
                },
              },
              required: ['questions'],
            },
          },
        },
        GRADING_MODEL_CHAIN
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const normalizedQuestions = rubric.questions.map((rq) => {
        const edited = questionEdits.find((e) => e.questionId === rq.id);
        const aiItem = Array.isArray(parsed.questions)
          ? parsed.questions.find((item: { questionId?: string }) => item.questionId === rq.id)
          : undefined;
        const ocrText = (edited?.ocrText || String(aiItem?.studentAnswer || '')).trim();
        const matchMetrics = compareArabicAnswers(
          ocrText,
          rq.modelAnswer || rq.title,
          rq.category
        );
        const rawScore = Number(aiItem?.score ?? 0);
        const clamped = Math.max(0, Math.min(rq.maxMarks, Math.round(rawScore * 2) / 2));

        const conciseStatus =
          clamped >= rq.maxMarks
            ? 'إجابة مطابقة للسلم'
            : clamped > 0
              ? 'درجة جزئية وفق السلم'
              : 'تم التقييم بعد التوضيح';

        return {
          questionId: rq.id,
          score: Number.isNaN(clamped) ? 0 : clamped,
          ocrTranscribedText: ocrText,
          studentAnswerSummary: ocrText,
          lexicalMatchPercent: matchMetrics.lexicalMatchPercent,
          matchedKeywords: matchMetrics.matchedKeywords,
          missingKeywords: matchMetrics.missingKeywords,
          feedback: conciseStatus,
          confidence: 'high' as const,
        };
      });

      res.json({
        grading: {
          generalNotes: '',
          fullOcrText,
          questions: normalizedQuestions,
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // AI Extract Rubric / Questions from Photo (Rubric Sheet, Textbook Page, or Teacher Handwriting)
  app.post('/api/extract-rubric', async (req, res) => {
    try {
      const singleImage = req.body?.image as { mimeType: string; base64: string } | undefined;
      const multipleImages = req.body?.images as Array<{ mimeType: string; base64: string }> | undefined;
      const targetSubject = typeof req.body?.subject === 'string' && req.body.subject.trim()
        ? req.body.subject.trim()
        : 'مواد المنهاج السوري';
      const targetGrade = typeof req.body?.gradeLevel === 'string' && req.body.gradeLevel.trim()
        ? req.body.gradeLevel.trim()
        : '';
      const sourceMode =
        req.body?.sourceMode === 'textbook' || req.body?.sourceMode === 'handwritten'
          ? req.body.sourceMode
          : 'rubric';
      const targetTotalMarks =
        Number(req.body?.targetTotalMarks) > 0
          ? Number(req.body.targetTotalMarks)
          : 100;

      const imageList = Array.isArray(multipleImages) && multipleImages.length > 0
        ? multipleImages
        : singleImage?.base64
          ? [singleImage]
          : [];

      if (imageList.length === 0) {
        res.status(400).json({ error: 'يرجى إرفاق صورة واحدة على الأقل.' });
        return;
      }

      let instructionPrompt = '';
      if (sourceMode === 'textbook') {
        instructionPrompt = `
أنت نظام OCR وخبير مناهج سورية لمادة «${targetSubject}»${targetGrade ? ` (${targetGrade})` : ''}.
أمامك صورة صفحة أو نص من الكتاب المدرسي. المطلوب:
1. قراءة النص الموجود في صورة الكتاب بدقة عبر OCR.
2. إذا كانت الصورة تحتوي على أسئلة وتمارين الدرس، فاستخرجها جميعاً كما وردت في الكتاب؛ وإذا كانت نص درس أو فقرة شرح، فاستنبط منها أسئلة امتحانية شاملة ومناسبة للمنهاج السوري (فهم، تعليل، مصطلحات، قواعد، أو مسائل).
3. صُغ لكل سؤال إجابة نموذجية دقيقة مستندة إلى نص الكتاب المصوّر، وملاحظات تصحيح واضحة.
4. وزّع الدرجات (maxMarks) على الأسئلة بعدل وتناسب بحيث يكون مجموع الدرجات الكلي مساوياً لـ ${targetTotalMarks} درجة (أو مضاعفات 0.5).
`.trim();
      } else if (sourceMode === 'handwritten') {
        instructionPrompt = `
أنت نظام OCR متخصص في قراءة الخط اليدوي للمدرسين (العربي واللغات والمعادلات العلمية) لمادة «${targetSubject}»${targetGrade ? ` (${targetGrade})` : ''} في المنهاج السوري.
أمامك صورة ورقة أسئلة أو ملاحظات كتبها المدرس بخط يده. المطلوب:
1. استخرج كل سؤال كتبه المدرس بخط اليد بدقة وأمانة تامة دون إغفال أي فقرة.
2. إذا كتب المدرس علامة أو إجابة نموذجية بجانب السؤال في الورقة فاعتمدها كما هي؛ وإذا لم يكتب إجابة أو علامة فأكمل الإجابة النموذجية المناسبة للمنهاج السوري وضوابط التصحيح.
3. إذا لم يحدد المدرس العلامات على الورقة، فوزّع الدرجات (maxMarks) على الأسئلة بشكل متوازن بحيث يكون مجموع الدرجات مساوياً لـ ${targetTotalMarks} درجة (بزيادات 0.5 كحد أدنى).
`.trim();
      } else {
        instructionPrompt = `اقرأ صورة سلم التصحيح لمادة «${targetSubject}»${targetGrade ? ` (${targetGrade})` : ''} في المنهاج السوري باستخدام OCR بدقة واستخرج منه: عنوان الامتحان، الصف، الدرجة الكلية، وقائمة الأسئلة مع الدرجة العظمى والإجابة النموذجية وملاحظات توزيع العلامة والحسم لكل سؤال.`;
      }

      const ai = getAiClient();
      const response = await generateContentWithRetry(
        ai,
        {
          contents: {
            parts: [
              ...imageList.map((img) => ({
                inlineData: {
                  mimeType: img.mimeType || 'image/jpeg',
                  data: img.base64,
                },
              })),
              {
                text: instructionPrompt,
              },
            ],
          },
          config: {
            systemInstruction: IMAGE_OCR_SYSTEM_INSTRUCTION,
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                gradeLevel: { type: Type.STRING },
                totalMarks: { type: Type.NUMBER },
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      category: {
                        type: Type.STRING,
                        description: 'واحدة من: quran, hadith, aqeedah, fiqh, seerah, akhlaq, objective, essay, calculation',
                      },
                      maxMarks: { type: Type.NUMBER },
                      modelAnswer: { type: Type.STRING },
                      gradingNotes: { type: Type.STRING },
                    },
                    required: ['title', 'category', 'maxMarks', 'modelAnswer', 'gradingNotes'],
                  },
                },
              },
              required: ['title', 'gradeLevel', 'totalMarks', 'questions'],
            },
          },
        },
        OCR_MODEL_CHAIN
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ extracted: parsed });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Lightweight bounded OCR cache to avoid duplicate API calls & save quota
  const ocrResultCache = new Map<string, { extracted_text: string; has_text: boolean }>();

  // Context Builder for Student Handwritten Paper OCR (matches Sullam quality & prevents dictionary guessing)
  const buildStudentPaperOcrContext = (
    rubricCtx?: {
      title?: string;
      subject?: string;
      gradeLevel?: string;
      questions?: Array<{ order?: number; title?: string; modelAnswer?: string }>;
    },
    schoolName?: string,
    studentRoster?: unknown
  ): string => {
    const parts: string[] = [];
    if (rubricCtx?.subject || rubricCtx?.gradeLevel) {
      parts.push(
        `المادة الدراسية: ${rubricCtx.subject || ''} ${rubricCtx.gradeLevel ? `(${rubricCtx.gradeLevel})` : ''}.`
      );
    }
    if (schoolName?.trim()) {
      parts.push(
        `اسم المدرسة المسجل في حساب المدرس للمرجع السياقي فقط: «${schoolName.trim()}» (ولكن التزم تماماً بما هو مكتوب بالحبر في الورقة إن اختلف).`
      );
    }
    parts.push(buildStudentRosterInstruction(studentRoster));
    if (Array.isArray(rubricCtx?.questions) && rubricCtx.questions.length > 0) {
      const qList = rubricCtx.questions
        .slice(0, 15)
        .map(
          (q, i) =>
            `س${q.order ?? i + 1}: ${String(q.title || '').trim()}${
              q.modelAnswer?.trim() ? ` [مفاهيم السلم: ${q.modelAnswer.trim().slice(0, 120)}]` : ''
            }`
        )
        .join('\n');
      parts.push(
        `الأسئلة المرجعية في السلم لفهم سياق الجمل وفك الكلمات المتشابكة (انقل نص الورقة كما كتبه الطالب حرفياً ولا تستبدل إجابته بنص السلم):\n${qList}`
      );
    }
    parts.push(
      'تنبيه صارم حول خط اليد: تفحّص شكل الحروف والنقاط المرسومة بالحبر بدقة. لا تستبدل أبداً اسماً مكتوباً (مثل اسم مدرسة مثل «داعل» أو اسم طالب في الترويسة) باسم شائع من القاموس أو من ذاكرتك. استخدم سياق الجملة نفسها وسياق المادة لفك الحروف المتشابكة أو قليلة التنقيط (مثل التمييز بين «الانقلابات» و«الاتحادات» عندما تسبقها كلمة «انقلابي»، أو بين «حصلت» و«وصلت»).'
    );
    return parts.join('\n');
  };

  // Shared Fast High-Accuracy Verbatim OCR Helper (gemini-2.5-flash + temperature 0.1 + plain line-by-line output)
  const runVerbatimOcr = async (
    imageList: Array<{ mimeType?: string; base64: string }>,
    extraHint = ''
  ): Promise<{ extracted_text: string; has_text: boolean }> => {
    const cacheHasher = createHash('sha256');
    cacheHasher.update('gemini-flash:v4-smart2k:');
    cacheHasher.update(extraHint);
    for (const img of imageList) {
      cacheHasher.update(img.base64);
    }
    const cacheKey = cacheHasher.digest('hex');
    const cached = ocrResultCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const ai = getAiClient();
    const promptLines = [
      'اقرأ كل النصوص المكتوبة بخط اليد أو المطبوعة في هذه الصور بدقة بصرية عالية حرفاً بحرف وسطراً بسطر، واكتب كل سطر في سطر مستقل تماماً كما يظهر في الورقة.',
      'ممنوع الاختصار أو الدمج أو التحوير أو التخمين القاموسي للأسماء والكلمات؛ التزم برسم الحروف الفعلي في الحبر وسياق الجملة.',
      extraHint,
      'أعد النص المستخرج مباشرة فقط بدون أي مقدمات أو تعليقات أو رموز JSON أو ```. إذا كانت الصورة خالية تماماً من أي كتابة اكتب فقط: NO_TEXT_FOUND',
    ]
      .filter(Boolean)
      .join('\n\n');

    const response = await generateContentWithRetry(
      ai,
      {
        contents: {
          parts: [
            ...imageList.map((img) => ({
              inlineData: {
                mimeType: img.mimeType || 'image/jpeg',
                data: img.base64,
              },
            })),
            { text: promptLines },
          ],
        },
        config: {
          systemInstruction: IMAGE_OCR_SYSTEM_INSTRUCTION,
          temperature: 0.1,
        },
      },
      OCR_MODEL_CHAIN
    );

    const raw = (response.text ?? '').trim();
    const cleaned = raw
      .replace(/^```(?:text|markdown|plaintext)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    const isEmptyMarker =
      !cleaned ||
      cleaned === 'NO_TEXT_FOUND' ||
      cleaned === '[ورقة فارغة]' ||
      cleaned === 'ورقة فارغة';

    const extracted_text = isEmptyMarker ? '' : cleaned;
    const has_text = extracted_text.length > 0;
    const result = { extracted_text, has_text };

    if (has_text) {
      if (ocrResultCache.size >= 40) {
        const oldestKey = ocrResultCache.keys().next().value;
        if (oldestKey) ocrResultCache.delete(oldestKey);
      }
      ocrResultCache.set(cacheKey, result);
    }

    return result;
  };

  // Direct Verbatim OCR Endpoint ({ extracted_text, has_text, items })
  app.post('/api/ocr-text', async (req, res) => {
    try {
      const images = req.body?.images as Array<{ mimeType: string; base64: string }> | undefined;
      const singleImage = req.body?.image as { mimeType: string; base64: string } | undefined;
      const subjectHint =
        typeof req.body?.subjectHint === 'string' ? req.body.subjectHint.trim() : '';
      const schoolName =
        typeof req.body?.schoolName === 'string' ? req.body.schoolName.trim() : '';
      const studentRoster = req.body?.studentRoster;
      const rubricContext = req.body?.rubricContext as
        | {
            title?: string;
            subject?: string;
            gradeLevel?: string;
            questions?: Array<{ order?: number; title?: string; modelAnswer?: string }>;
          }
        | undefined;

      const imageList =
        Array.isArray(images) && images.length > 0
          ? images
          : singleImage?.base64
            ? [singleImage]
            : [];

      if (imageList.length === 0) {
        res.status(400).json({ error: 'يرجى إرفاق صورة واحدة على الأقل لتفريغ النص.' });
        return;
      }

      const contextHint = [
        subjectHint,
        buildStudentPaperOcrContext(rubricContext, schoolName, studentRoster),
      ]
        .filter(Boolean)
        .join('\n\n');

      const ocr = await runVerbatimOcr(imageList, contextHint);
      const lines = ocr.extracted_text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const items = lines.map((line, idx) => {
        const match = line.match(
          /^([0-9٠-٩]{1,3}|س[0-9٠-٩]{1,2}|[أ-ي]|[a-zA-Z])[.\-)\]:/]+\s*(.+)$/
        );
        const text = match ? match[2].trim() : line;
        const number = match ? match[1].trim() : String(idx + 1);
        const isArabic = /[\u0600-\u06FF]/.test(text);
        return { number, text, isArabic };
      });

      res.json({ ...ocr, items });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message, detail: formatted.detail });
    }
  });

  // AI Handwriting-to-Print Converter (Arabic, English, French, Mixed & Scientific)
  app.post('/api/handwriting-to-print', async (req, res) => {
    try {
      const images = req.body?.images as Array<{ mimeType: string; base64: string }> | undefined;
      const languageHint =
        typeof req.body?.languageHint === 'string' && req.body.languageHint.trim()
          ? req.body.languageHint.trim()
          : 'auto';

      if (!Array.isArray(images) || images.length === 0) {
        res.status(400).json({ error: 'يرجى إرفاق صورة واحدة على الأقل للخط اليدوي.' });
        return;
      }

      const languageNote =
        languageHint === 'ar'
          ? 'النص مكتوب بالعربية بخط اليد.'
          : languageHint === 'en'
            ? 'النص مكتوب بالإنكليزية أو الفرنسية بخط اليد.'
            : languageHint === 'math'
              ? 'الورقة تحتوي على معادلات ورموز رياضية أو علمية.'
              : '';

      const ocr = await runVerbatimOcr(
        images,
        `${languageNote} إذا كانت الورقة مقسومة إلى عمودين أو بنود مرقمة، اقرأها بالترتيب 1، 2، 3...`.trim()
      );

      if (!ocr.has_text) {
        res.status(422).json({
          error: 'لم يتم العثور على نص واضح في الصورة. يرجى تكبير الكاميرا وتحديد النص فقط وإعادة المحاولة.',
        });
        return;
      }

      const lines = ocr.extracted_text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      const items = lines.map((line, idx) => {
        const match = line.match(
          /^([0-9٠-٩]{1,3}|س[0-9٠-٩]{1,2}|[أ-ي]|[a-zA-Z])[.\-)\]:/]+\s*(.+)$/
        );
        const text = match ? match[2].trim() : line;
        const number = match ? match[1].trim() : String(idx + 1);
        const isArabic = /[\u0600-\u06FF]/.test(text);
        return { number, text, isArabic };
      });

      const firstShortHeading =
        lines[0] && lines[0].length <= 65 && !/^[0-9٠-٩]+[.\-)]/.test(lines[0])
          ? lines[0]
          : 'نص محوّل إلى خط طباعة';

      const hasAr = /[\u0600-\u06FF]/.test(ocr.extracted_text);
      const hasEn = /[A-Za-z]{2,}/.test(ocr.extracted_text);
      const detectedLanguage = hasAr && hasEn ? 'mixed' : hasAr ? 'ar' : 'en';

      res.json({
        result: {
          title: firstShortHeading,
          detectedLanguage,
          printedText: ocr.extracted_text,
          items,
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // AI Extract Clean Passage Text from Textbook Page Photo
  app.post('/api/extract-book-passage', async (req, res) => {
    try {
      const images = req.body?.images as Array<{ mimeType: string; base64: string }> | undefined;
      const singleImage = req.body?.image as { mimeType: string; base64: string } | undefined;

      const imageList =
        Array.isArray(images) && images.length > 0
          ? images
          : singleImage?.base64
            ? [singleImage]
            : [];

      if (imageList.length === 0) {
        res.status(400).json({ error: 'يرجى تصوير أو إرفاق صورة الفقرة من الكتاب.' });
        return;
      }

      const ocr = await runVerbatimOcr(
        imageList,
        'اقرأ نص صفحة الكتاب كما هو تماماً بنفس لغته الأصلية.'
      );

      if (!ocr.has_text) {
        res.status(422).json({
          error: 'لم يتم العثور على نص واضح في الصورة. يرجى تكبير الكاميرا وتحديد الفقرة فقط وإعادة المحاولة.',
        });
        return;
      }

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

      res.json({
        extracted_text: ocr.extracted_text,
        has_text: ocr.has_text,
        passage: {
          title,
          bodyText,
          isArabic,
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Ensure unmatched /api/* routes and payload/JSON errors always return JSON, never HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'نقطة الاتصال المطلوبة غير موجودة.' });
  });

  app.use(
    (
      err: { status?: number; type?: string; message?: string },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!req.path.startsWith('/api')) {
        next(err);
        return;
      }
      if (err?.type === 'entity.too.large') {
        res.status(413).json({
          error:
            'حجم الصور المرسلة كبير جداً. يرجى تحديد النص المراد قراءته فقط أو تقليل عدد الصفحات.',
        });
        return;
      }
      res.status(err?.status || 500).json({
        error: err?.message || 'حدث خطأ غير متوقع في الخادم.',
      });
    }
  );

  // Vite middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrEnabled = process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: hmrEnabled ? { server: httpServer } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
