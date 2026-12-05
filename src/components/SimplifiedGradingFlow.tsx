import React, { useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Trash2,
  Plus,
  ScanSearch,
  Save,
  FilePlus2,
  ArrowLeft,
  ArrowRight,
  Loader2,
  ChevronDown,
  ChevronUp,
  BookOpen,
  PenLine,
  FileCheck2,
  LayoutGrid,
  Share2,
  Type as TypeIcon,
  Crop,
  Lock,
} from 'lucide-react';
import type {
  ExamPageImage,
  GradedQuestionResult,
  QuestionCategory,
  Rubric,
  RubricQuestion,
  StudentExamResult,
  TeacherProfile,
} from '../types';
import { SYRIAN_GRADE_LEVELS, SYRIAN_SUBJECTS } from '../data/syrianPresets';
import {
  clampScore,
  createThumbnailDataUrl,
  getConfidenceLabel,
  getSyrianGradeLabel,
  processImageFile,
  safeReadApiJson,
  shouldFallbackToLocalOcr,
} from '../utils/gradingHelpers';
import { runLocalHandwritingOcr, runLocalPaperGrading } from '../utils/localOcr';
import appIconImg from '../assets/images/app_icon_sullam_1795898376129.jpg';
import heroBannerImg from '../assets/images/hero_islamic_grading_1795898377780.jpg';
import { CameraModal } from './CameraModal';
import { ImageCropModal } from './ImageCropPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { RubricQuestionBoxes } from './RubricQuestionBoxes';
import { RubricShareModal } from './RubricShareModal';

interface SimplifiedGradingFlowProps {
  rubrics: Rubric[];
  activeRubricId: string;
  defaultSubject?: string;
  lockedSubject?: string;
  profile?: TeacherProfile;
  initialStep?: FlowStep;
  onSelectRubric: (id: string) => void;
  onSaveRubric: (rubric: Rubric) => Promise<void>;
  editingResult: StudentExamResult | null;
  onCancelEdit: () => void;
  onSaveResult: (result: StudentExamResult) => Promise<void>;
  onGoToResults: () => void;
  onOpenPrintConverter?: (pages: ExamPageImage[]) => void;
  onOpenBookA4Builder?: (pages: ExamPageImage[]) => void;
}

type FlowStep = 1 | 2 | 3 | 4;

const SECTION_OPTIONS = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'أ', 'ب', 'ج'];

export const SimplifiedGradingFlow: React.FC<SimplifiedGradingFlowProps> = ({
  rubrics,
  activeRubricId,
  defaultSubject,
  lockedSubject,
  profile,
  initialStep,
  onSelectRubric,
  onSaveRubric,
  editingResult,
  onCancelEdit,
  onSaveResult,
  onGoToResults,
  onOpenPrintConverter,
  onOpenBookA4Builder,
}) => {
  const initialRubric =
    rubrics.find((r) => r.id === activeRubricId) || rubrics[0];

  const [step, setStep] = useState<FlowStep>(
    editingResult ? 4 : initialStep || 1
  );

  // Step 1: Class & Section
  const [gradeLevel, setGradeLevel] = useState(
    editingResult?.gradeLevel || initialRubric?.gradeLevel || SYRIAN_GRADE_LEVELS[2]
  );
  const [section, setSection] = useState(editingResult?.section || 'الأولى');
  const [subject, setSubject] = useState(
    lockedSubject ||
      (editingResult &&
        rubrics.find((r) => r.id === editingResult.rubricId)?.subject) ||
      defaultSubject ||
      initialRubric?.subject ||
      SYRIAN_SUBJECTS[0]
  );

  // Step 2: Photographed Rubric (supports 1 or more pages)
  const [workingRubric, setWorkingRubric] = useState<Rubric>(
    structuredClone(initialRubric)
  );
  const [rubricPages, setRubricPages] = useState<ExamPageImage[]>([]);
  const [rubricSourceMode, setRubricSourceMode] = useState<
    'rubric' | 'textbook' | 'handwritten' | 'manual'
  >('rubric');
  const [isRubricConfirmed, setIsRubricConfirmed] = useState(false);
  const [showQuestionBoxes, setShowQuestionBoxes] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isExtractingRubric, setIsExtractingRubric] = useState(false);

  // Step 3: Student Paper Pages
  const [studentPages, setStudentPages] = useState<ExamPageImage[]>([]);
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);
  const [zoom, setZoom] = useState(1);

  // Step 4: Comparison & Results
  const [studentName, setStudentName] = useState(editingResult?.studentName || '');
  const [examNumber, setExamNumber] = useState(editingResult?.examNumber || '');
  const [teacherNotes, setTeacherNotes] = useState(editingResult?.teacherNotes || '');
  const [questionResults, setQuestionResults] = useState<GradedQuestionResult[]>(
    editingResult
      ? editingResult.questionResults
      : initialRubric.questions.map((q) => ({
          questionId: q.id,
          questionTitle: q.title,
          maxMarks: q.maxMarks,
          score: 0,
          studentAnswerSummary: '',
          ocrTranscribedText: '',
          aiFeedback: '',
          confidence: 'high',
        }))
  );

  const [isGrading, setIsGrading] = useState(false);
  const [isSavingResult, setIsSavingResult] = useState(false);
  const [showPaperPreviewInStep4, setShowPaperPreviewInStep4] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [cameraTarget, setCameraTarget] = useState<'rubric' | 'student' | null>(null);
  const [cropSession, setCropSession] = useState<{
    dataUrl: string;
    replaceIdx?: number;
  } | null>(null);
  const rubricFileInputRef = useRef<HTMLInputElement | null>(null);
  const studentFileInputRef = useRef<HTMLInputElement | null>(null);

  const syncQuestionsToResults = (rubric: Rubric) => {
    setQuestionResults(
      rubric.questions.map((q) => ({
        questionId: q.id,
        questionTitle: q.title,
        maxMarks: q.maxMarks,
        score: 0,
        studentAnswerSummary: '',
        ocrTranscribedText: '',
        aiFeedback: '',
        confidence: 'high',
      }))
    );
  };

  // Read & build rubric from photo (Ready Rubric Sheet, Textbook Page, or Teacher Handwriting)
  const analyzeAndSaveRubricPages = async (
    pagesToProcess: ExamPageImage[],
    modeOverride?: 'rubric' | 'textbook' | 'handwritten' | 'manual'
  ) => {
    if (pagesToProcess.length === 0) return;
    const activeSourceMode =
      modeOverride && modeOverride !== 'manual'
        ? modeOverride
        : rubricSourceMode === 'manual'
          ? 'rubric'
          : rubricSourceMode;
    setIsExtractingRubric(true);
    setBanner(null);
    try {
      let ext: Partial<Rubric> = {};
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          throw new Error('Failed to fetch');
        }
        const res = await fetch('/api/extract-rubric', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subject,
            gradeLevel,
            sourceMode: activeSourceMode,
            targetTotalMarks: workingRubric.totalMarks || 100,
            images: pagesToProcess.map((p) => ({
              mimeType: p.mimeType,
              base64: p.base64,
            })),
          }),
        });
        const data = await safeReadApiJson<{ extracted: Partial<Rubric> }>(res);
        ext = data.extracted;
      } catch (apiErr) {
        if (!shouldFallbackToLocalOcr(apiErr)) {
          throw apiErr;
        }
        // Silent free in-browser Tesseract.js fallback on 429/quota
        const localRes = await runLocalHandwritingOcr(
          pagesToProcess.map((p) => p.dataUrl)
        );
        const rawItems =
          localRes.items.length > 0
            ? localRes.items
            : [
                {
                  number: '1',
                  text: localRes.printedText || 'السؤال 1',
                  isArabic: true,
                },
              ];
        const target = workingRubric.totalMarks || 100;
        const halfTotal = target * 2;
        const baseHalf = Math.floor(halfTotal / Math.max(1, rawItems.length));
        const remHalf = halfTotal - baseHalf * rawItems.length;

        ext = {
          title:
            localRes.title || `سلم ${subject} - ${gradeLevel} (الشعبة ${section})`,
          gradeLevel,
          totalMarks: target,
          questions: rawItems.map((it, idx) => ({
            id: `q-loc-${Date.now()}-${idx}`,
            order: idx + 1,
            title: `${it.number ? `${it.number}- ` : ''}${it.text}`,
            category: 'essay' as QuestionCategory,
            maxMarks: Math.max(
              0.5,
              (baseHalf + (idx < remHalf ? 1 : 0)) / 2
            ),
            modelAnswer: it.text,
            gradingNotes: '',
          })),
        };
      }

      const now = new Date().toISOString();
      const extractedQuestions: RubricQuestion[] = Array.isArray(ext.questions)
        ? ext.questions.map((q: Partial<RubricQuestion>, idx: number) => ({
            id: `q-ocr-${Date.now()}-${idx}`,
            order: idx + 1,
            title: q.title || `السؤال ${idx + 1}`,
            category: (q.category as QuestionCategory) || 'essay',
            maxMarks: Math.max(0.5, Number(q.maxMarks) || 10),
            modelAnswer: q.modelAnswer || '',
            gradingNotes: q.gradingNotes || '',
          }))
        : [];

      const computedTotal = extractedQuestions.reduce((s, q) => s + q.maxMarks, 0);
      const savedRubric: Rubric = {
        id: `rubric-${Date.now()}`,
        title: ext.title || `سلم ${subject} - ${gradeLevel} (الشعبة ${section})`,
        gradeLevel,
        section,
        subject,
        totalMarks: computedTotal || Number(ext.totalMarks) || 100,
        passPercentage: 40,
        createdAt: now,
        updatedAt: now,
        questions: extractedQuestions,
      };

      await onSaveRubric(savedRubric);
      onSelectRubric(savedRubric.id);
      setWorkingRubric(savedRubric);
      syncQuestionsToResults(savedRubric);
      setIsRubricConfirmed(true);
      if (activeSourceMode !== 'rubric') {
        setShowQuestionBoxes(true);
      }

      const modeLabel =
        activeSourceMode === 'textbook'
          ? 'استخراج الأسئلة من صفحة الكتاب وبناء السلم'
          : activeSourceMode === 'handwritten'
            ? 'قراءة أسئلة المدرس المكتوبة بخط اليد وبناء السلم'
            : 'تصوير وحفظ سلم التصحيح';

      setBanner({
        type: 'success',
        text: `تم ${modeLabel} بنجاح (${savedRubric.questions.length} أسئلة · ${savedRubric.totalMarks} درجة).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء قراءة الصورة.',
      });
    } finally {
      setIsExtractingRubric(false);
    }
  };

  const handleRubricFilesAdded = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setBanner({ type: 'error', text: 'يرجى اختيار صور صالحة.' });
      return;
    }
    try {
      if (imageFiles.length === 1) {
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(imageFiles[0]);
        });
        setCropSession({ dataUrl: rawDataUrl });
        return;
      }

      const processedList = await Promise.all(
        imageFiles.map((f) => processImageFile(f))
      );
      const added: ExamPageImage[] = processedList.map((p, idx) => ({
        id: `rpage-${Date.now()}-${idx}`,
        dataUrl: p.dataUrl,
        mimeType: p.mimeType,
        base64: p.base64,
        rotation: 0,
      }));
      const nextPages = [...rubricPages, ...added];
      setRubricPages(nextPages);
      await analyzeAndSaveRubricPages(nextPages, rubricSourceMode);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر قراءة ملف الصورة.',
      });
    }
  };

  const handleStudentFilesAdded = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setBanner({ type: 'error', text: 'يرجى اختيار صور صالحة لورقة الطالب.' });
      return;
    }
    try {
      const processedList = await Promise.all(
        imageFiles.map((f) => processImageFile(f))
      );
      const newPages: ExamPageImage[] = processedList.map((p, idx) => ({
        id: `spage-${Date.now()}-${idx}`,
        dataUrl: p.dataUrl,
        mimeType: p.mimeType,
        base64: p.base64,
        rotation: 0,
      }));
      setStudentPages((prev) => {
        const next = [...prev, ...newPages];
        if (prev.length === 0) setSelectedPageIdx(0);
        return next;
      });
      setBanner(null);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر معالجة صور ورقة الطالب.',
      });
    }
  };

  // Compare Student Paper directly against Saved Rubric (+ Photographed Rubric Images if captured!)
  const handleCompareAndGrade = async () => {
    if (studentPages.length === 0) {
      setBanner({
        type: 'error',
        text: 'يرجى تصوير ورقة الطالب أو استيرادها من الاستديو أولاً.',
      });
      return;
    }
    setIsGrading(true);
    setBanner(null);
    try {
      let grading: {
        studentName?: string;
        examNumber?: string;
        generalNotes?: string;
        questions?: Array<{
          questionId: string;
          score: number;
          ocrTranscribedText?: string;
          studentAnswerSummary?: string;
          lexicalMatchPercent?: number;
          matchedKeywords?: string[];
          missingKeywords?: string[];
          feedback?: string;
          confidence?: 'high' | 'medium' | 'low';
        }>;
      };
      let usedOfflineGrading = false;

      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          throw new Error('Failed to fetch');
        }
        const res = await fetch('/api/grade-paper', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rubric: workingRubric,
            rubricImages: rubricPages.map((p) => ({
              mimeType: p.mimeType,
              base64: p.base64,
            })),
            images: studentPages.map((p) => ({
              mimeType: p.mimeType,
              base64: p.base64,
            })),
          }),
        });
        const data = await safeReadApiJson<{
          grading: typeof grading;
        }>(res);
        grading = data.grading;
      } catch (apiErr) {
        if (!shouldFallbackToLocalOcr(apiErr)) {
          throw apiErr;
        }
        usedOfflineGrading = true;
        grading = await runLocalPaperGrading(workingRubric, studentPages);
      }

      if (grading.studentName) setStudentName(grading.studentName);
      if (grading.examNumber) setExamNumber(grading.examNumber);
      if (grading.generalNotes) setTeacherNotes(grading.generalNotes);

      const merged: GradedQuestionResult[] = workingRubric.questions.map((rq) => {
        const gq = grading.questions?.find(
          (item: { questionId: string }) => item.questionId === rq.id
        );
        return {
          questionId: rq.id,
          questionTitle: rq.title,
          maxMarks: rq.maxMarks,
          score: gq ? clampScore(Number(gq.score), rq.maxMarks) : 0,
          ocrTranscribedText: gq?.ocrTranscribedText || '',
          studentAnswerSummary: gq?.studentAnswerSummary || '',
          lexicalMatchPercent: gq?.lexicalMatchPercent ?? 0,
          matchedKeywords: gq?.matchedKeywords || [],
          missingKeywords: gq?.missingKeywords || [],
          aiFeedback: gq?.feedback || '',
          confidence: gq?.confidence || 'medium',
        };
      });

      setQuestionResults(merged);
      setStep(4);
      setBanner({
        type: 'success',
        text: usedOfflineGrading
          ? 'تم استخراج نص الورقة ومقارنته بالسلم محلياً (بدون إنترنت). يمكنك مراجعة وتعديل العلامات ثم الحفظ.'
          : 'تم استخراج خط الطالب ومقارنته بالسلم المحفوظ وحساب العلامة المستحقة.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'فشلت عملية المقارنة والتصحيح.',
      });
    } finally {
      setIsGrading(false);
    }
  };

  const updateQuestionScore = (questionId: string, newScore: number) => {
    setQuestionResults((prev) =>
      prev.map((qr) =>
        qr.questionId === questionId
          ? { ...qr, score: clampScore(newScore, qr.maxMarks) }
          : qr
      )
    );
  };

  const totalScore = questionResults.reduce((s, q) => s + q.score, 0);
  const maxTotalMarks =
    workingRubric.questions.reduce((s, q) => s + q.maxMarks, 0) ||
    workingRubric.totalMarks ||
    100;
  const percentage = maxTotalMarks > 0 ? (totalScore / maxTotalMarks) * 100 : 0;
  const passThreshold = workingRubric.passPercentage ?? 40;
  const passed = percentage >= passThreshold;
  const gradeLabel = getSyrianGradeLabel(percentage, passThreshold);

  const handleSaveStudentResult = async (goToNextStudent: boolean) => {
    if (!studentName.trim()) {
      setBanner({ type: 'error', text: 'يرجى إدخال اسم الطالب قبل الحفظ.' });
      return;
    }
    setIsSavingResult(true);
    setBanner(null);
    try {
      let thumb = editingResult?.paperThumbnail || '';
      if (!thumb && studentPages.length > 0) {
        thumb = await createThumbnailDataUrl(studentPages[0].dataUrl);
      }

      const payload: StudentExamResult = {
        id: editingResult ? editingResult.id : `res-${Date.now()}`,
        rubricId: workingRubric.id,
        rubricTitle: workingRubric.title,
        gradeLevel,
        studentName: studentName.trim(),
        examNumber: examNumber.trim(),
        section: section.trim(),
        totalScore,
        maxTotalMarks,
        percentage,
        passed,
        gradeLabel,
        questionResults,
        teacherNotes: teacherNotes.trim(),
        gradedAt: new Date().toISOString(),
        paperThumbnail: thumb || undefined,
      };

      await onSaveResult(payload);

      if (goToNextStudent) {
        if (editingResult) onCancelEdit();
        setStudentPages([]);
        setSelectedPageIdx(0);
        setZoom(1);
        setStudentName('');
        setExamNumber('');
        setTeacherNotes('');
        syncQuestionsToResults(workingRubric);
        setStep(3);
        setBanner({
          type: 'success',
          text: `تم حفظ نتيجة "${payload.studentName}" (${payload.totalScore}/${payload.maxTotalMarks}). يمكنك الآن إدخال ورقة الطالب التالي.`,
        });
      } else {
        if (editingResult) onCancelEdit();
        onGoToResults();
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ النتيجة.',
      });
    } finally {
      setIsSavingResult(false);
    }
  };

  const stepItems: Array<{ num: FlowStep; label: string }> = [
    { num: 1, label: '1. الصف والشعبة' },
    { num: 2, label: '2. تصوير السلم' },
    { num: 3, label: '3. ورقة الطالب' },
    { num: 4, label: '4. العلامة' },
  ];

  const currentPage = studentPages[selectedPageIdx];

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 w-full overflow-x-hidden">
      {/* Compact Width-Safe Editorial Banner */}
      <div className="relative w-full max-w-full h-36 sm:h-44 mb-4 rounded-xl overflow-hidden border border-slate-200 bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900">
        <img
          src={heroBannerImg}
          alt="سلم - مصحح أوراق الامتحانات — عيسى عوير أبو محمد 0982215383"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center block"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-slate-950/15 flex flex-col justify-end p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <img
              src={appIconImg}
              alt="شعار سلم - مصحح أوراق الامتحانات"
              referrerPolicy="no-referrer"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-lg object-cover border border-white/25 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display text-base sm:text-xl font-bold text-white leading-snug">
                سلم - مصحح أوراق الامتحانات
              </div>
              <div className="text-xs sm:text-sm text-emerald-100/95 leading-snug">
                عيسى عوير أبو محمد · <span dir="ltr" className="font-semibold">0982215383</span> · جميع المواد الدراسية من السابع حتى البكالوريا
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* PWA Home-Screen Installation Prompt */}
      <PWAInstallButton />

      {/* Guided Stepper Bar */}
      <div className="mb-5 bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {stepItems.map((item) => {
          const isActive = step === item.num;
          const isCompleted = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              onClick={() => setStep(item.num)}
              className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                isActive
                  ? 'bg-emerald-700 text-white font-semibold'
                  : isCompleted
                    ? 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {isCompleted && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Context Line */}
      <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums px-1">
        <span className="font-semibold text-slate-900">{gradeLevel}</span>
        <span aria-hidden="true">·</span>
        <span>الشعبة: {section}</span>
        <span aria-hidden="true">·</span>
        <span>{subject}</span>
        {(isRubricConfirmed || rubricPages.length > 0 || step >= 3) && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-800 font-medium">
              السلم المحفوظ: {workingRubric.questions.length} أسئلة ({maxTotalMarks} درجة)
            </span>
          </>
        )}
      </div>

      {banner && (
        <div
          className={`mb-5 p-3.5 rounded-lg border flex items-center justify-between gap-3 text-sm ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-medium opacity-70 hover:opacity-100 shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* STEP 1: Grade Level & Section */}
      {step === 1 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 max-w-3xl mx-auto">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mb-1.5">
            أولاً: اختر الصف والشعبة
          </h1>
          <p className="text-sm text-slate-600 mb-6">
            حدّد الصف (من السابع إلى البكالوريا) والشعبة والمادة الدراسية للبدء بتصوير السلم أو إعداد ورقة الامتحان وتصحيح أوراق الطلاب.
          </p>

          <div className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                الصف الدراسي
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SYRIAN_GRADE_LEVELS.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => {
                      setGradeLevel(lvl);
                      if (rubricPages.length === 0) {
                        const exactMatch = rubrics.find(
                          (r) => r.gradeLevel === lvl && r.subject === subject
                        );
                        const fallbackMatch = rubrics.find((r) => r.gradeLevel === lvl);
                        const chosen = exactMatch || fallbackMatch;
                        if (chosen) {
                          const cloned = structuredClone(chosen);
                          cloned.subject = subject;
                          setWorkingRubric(cloned);
                          onSelectRubric(cloned.id);
                          syncQuestionsToResults(cloned);
                        } else {
                          setWorkingRubric((prev) => ({
                            ...prev,
                            gradeLevel: lvl,
                            subject,
                          }));
                        }
                      }
                    }}
                    className={`p-3 text-right text-sm rounded-lg border transition-colors ${
                      gradeLevel === lvl
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-900 font-semibold'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  الشعبة
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {SECTION_OPTIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setSection(sec)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                        section === sec
                          ? 'bg-emerald-700 border-emerald-700 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {sec}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  placeholder="أو اكتب الشعبة..."
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-sm font-medium text-slate-700 mb-1.5">
                  <span>المادة</span>
                  {lockedSubject && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>مادة الحساب المسجّلة</span>
                    </span>
                  )}
                </label>
                <select
                  value={lockedSubject || subject}
                  disabled={Boolean(lockedSubject)}
                  onChange={(e) => {
                    if (lockedSubject) return;
                    const nextSubject = e.target.value;
                    setSubject(nextSubject);
                    if (rubricPages.length === 0) {
                      const match = rubrics.find(
                        (r) =>
                          r.gradeLevel === gradeLevel &&
                          r.subject === nextSubject
                      );
                      if (match) {
                        const cloned = structuredClone(match);
                        setWorkingRubric(cloned);
                        onSelectRubric(cloned.id);
                        syncQuestionsToResults(cloned);
                      } else {
                        setWorkingRubric((prev) => ({
                          ...prev,
                          subject: nextSubject,
                          title: `سلم ${nextSubject} - ${gradeLevel}`,
                        }));
                      }
                    }
                  }}
                  className={`w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none ${
                    lockedSubject
                      ? 'bg-slate-100 border-slate-200 text-slate-700 font-semibold cursor-not-allowed'
                      : 'bg-white border-slate-300 focus:border-emerald-700'
                  }`}
                >
                  {SYRIAN_SUBJECTS.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
                {lockedSubject && (
                  <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
                    تم قفل المادة تلقائياً على <strong>{lockedSubject}</strong> حسب حسابك؛ لتغييرها يلزم تسجيل الخروج وإنشاء حساب آخر.
                  </p>
                )}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
              >
                <span>التالي: تصوير سلم العلامات</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* STEP 2: Rubric Capture (Ready Rubric / Textbook Photo / Teacher Handwriting) + Question Boxes + Share */}
      {step === 2 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 max-w-3xl mx-auto space-y-6">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mb-1.5">
              ثانياً: إدخال الأسئلة وسُلّم التصحيح
            </h1>
            <p className="text-sm text-slate-600">
              اختر طريقة الإدخال: كتابة الأسئلة يدوياً بدون تصوير، أو تصوير سلم جاهز، أو تصوير نص من الكتاب المدرسي، أو تصوير خط يد المدرس.
            </p>
          </div>

          {/* 4 Source Modes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {(
              [
                {
                  id: 'manual',
                  label: 'كتابة الأسئلة يدوياً',
                  desc: 'إدخال مباشر بدون تصوير',
                  icon: Plus,
                },
                {
                  id: 'rubric',
                  label: 'تصوير سلم جاهز',
                  desc: 'ورقة سلم العلامات',
                  icon: FileCheck2,
                },
                {
                  id: 'textbook',
                  label: 'تصوير من الكتاب',
                  desc: 'نص الدرس أو التمارين',
                  icon: BookOpen,
                },
                {
                  id: 'handwritten',
                  label: 'تصوير خط يد المدرس',
                  desc: 'أسئلة مكتوبة بخط اليد',
                  icon: PenLine,
                },
              ] as const
            ).map((mode) => {
              const Icon = mode.icon;
              const active = rubricSourceMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setRubricSourceMode(mode.id);
                    if (mode.id === 'manual') {
                      setShowQuestionBoxes(true);
                    }
                  }}
                  className={`p-3 rounded-xl border text-right transition-colors flex items-start gap-2.5 ${
                    active
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      active ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold truncate">
                      {mode.label}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {mode.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <input
            ref={rubricFileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleRubricFilesAdded(e.target.files);
              e.target.value = '';
            }}
          />

          {rubricSourceMode === 'manual' ? (
            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-emerald-950 leading-relaxed">
                <div className="font-bold">إدخال الأسئلة والعلامات يدوياً بدون تصوير</div>
                <div className="text-emerald-800 text-xs">
                  اكتب الأسئلة مباشرة في المربعات أدناه، أو ابدأ بسلم جديد فارغ لمادة {subject}.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date().toISOString();
                    const freshRubric: Rubric = {
                      id: `rubric-man-${Date.now()}`,
                      title: `سلم ${subject} - ${gradeLevel} (الشعبة ${section})`,
                      gradeLevel,
                      section,
                      subject,
                      totalMarks: 10,
                      passPercentage: 40,
                      createdAt: now,
                      updatedAt: now,
                      questions: [
                        {
                          id: `q-man-${Date.now()}-1`,
                          order: 1,
                          title: '',
                          category: 'essay',
                          maxMarks: 10,
                          modelAnswer: '',
                          gradingNotes: '',
                        },
                      ],
                    };
                    setWorkingRubric(freshRubric);
                    syncQuestionsToResults(freshRubric);
                    setRubricPages([]);
                    setShowQuestionBoxes(true);
                    setIsRubricConfirmed(true);
                    setBanner({
                      type: 'success',
                      text: 'تم تجهيز سلم فارغ للكتابة اليدوية. أضف أسئلتك وعلاماتها أدناه ثم احفظ التعديلات.',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>سلم جديد فارغ للكتابة</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextOrder = workingRubric.questions.length + 1;
                    const updatedQuestions: RubricQuestion[] = [
                      ...workingRubric.questions,
                      {
                        id: `q-man-${Date.now()}-${nextOrder}`,
                        order: nextOrder,
                        title: `السؤال ${nextOrder}: `,
                        category: 'essay',
                        maxMarks: 10,
                        modelAnswer: '',
                        gradingNotes: '',
                      },
                    ];
                    const updated: Rubric = {
                      ...workingRubric,
                      questions: updatedQuestions,
                      totalMarks: updatedQuestions.reduce(
                        (sum, q) => sum + Number(q.maxMarks || 0),
                        0
                      ),
                      updatedAt: new Date().toISOString(),
                    };
                    setWorkingRubric(updated);
                    syncQuestionsToResults(updated);
                    setShowQuestionBoxes(true);
                    setIsRubricConfirmed(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>+ إضافة سؤال جديد</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => setCameraTarget('rubric')}
                disabled={isExtractingRubric}
                className="p-4 sm:p-5 rounded-xl border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800 transition-colors flex items-center justify-center gap-3 text-sm sm:text-base font-semibold disabled:opacity-60"
              >
                <Camera className="w-5 h-5 shrink-0" />
                <span>
                  {rubricSourceMode === 'textbook'
                    ? 'التصوير الحي من الكتاب'
                    : rubricSourceMode === 'handwritten'
                      ? 'التصوير الحي لخط المدرس'
                      : 'التصوير الحي للسلم'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => rubricFileInputRef.current?.click()}
                disabled={isExtractingRubric}
                className="p-4 sm:p-5 rounded-xl border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 transition-colors flex items-center justify-center gap-3 text-sm sm:text-base font-semibold disabled:opacity-60"
              >
                <ImagePlus className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>استيراد صورة من الاستديو</span>
              </button>
            </div>
          )}

          {isExtractingRubric && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-3 text-sm text-slate-700">
              <Loader2 className="w-5 h-5 animate-spin text-emerald-700 shrink-0" />
              <span>
                {rubricSourceMode === 'textbook'
                  ? 'جارٍ قراءة نص الكتاب وتوليد مربعات الأسئلة وتوزيع العلامات...'
                  : rubricSourceMode === 'handwritten'
                    ? 'جارٍ قراءة خط يد المدرس وتحويله إلى مربعات أسئلة وسُلّم تصحيح...'
                    : 'جارٍ قراءة وحفظ سلم التصحيح المصوّر...'}
              </span>
            </div>
          )}

          {banner && (
            <div
              className={`p-3.5 rounded-lg border flex items-center justify-between gap-3 text-sm ${
                banner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {banner.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                )}
                <span>{banner.text}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {banner.type === 'error' && rubricPages.length > 0 && !isExtractingRubric && (
                  <button
                    type="button"
                    onClick={() => void analyzeAndSaveRubricPages(rubricPages, rubricSourceMode)}
                    className="px-2.5 py-1 text-xs font-semibold bg-red-700 text-white hover:bg-red-800 rounded-md transition-colors"
                  >
                    إعادة المحاولة
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  className="text-xs font-medium opacity-70 hover:opacity-100"
                >
                  إخفاء
                </button>
              </div>
            </div>
          )}

          {/* Captured Rubric Images Preview */}
          {rubricPages.length > 0 && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                <span className="font-semibold text-slate-900">
                  الصور المرفقة ({rubricPages.length} صفحة)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {onOpenBookA4Builder && (
                    <button
                      type="button"
                      onClick={() => onOpenBookA4Builder(rubricPages)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        rubricSourceMode === 'textbook'
                          ? 'text-white bg-emerald-700 hover:bg-emerald-800'
                          : 'text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-50'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>استخراج نص الكتاب ووضع أسئلة (ورقة A4)</span>
                    </button>
                  )}
                  {onOpenPrintConverter && (
                    <button
                      type="button"
                      onClick={() => onOpenPrintConverter(rubricPages)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        rubricSourceMode === 'textbook'
                          ? 'text-slate-800 bg-white border border-slate-300 hover:bg-slate-100'
                          : 'text-white bg-emerald-700 hover:bg-emerald-800'
                      }`}
                    >
                      <TypeIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>تحويل الخط اليدوي إلى خط طباعة</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRubricPages([]);
                      setIsRubricConfirmed(false);
                    }}
                    className="text-red-700 hover:underline px-1"
                  >
                    إزالة الصور وإعادة التصوير
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {rubricPages.map((rp, i) => (
                  <div
                    key={rp.id}
                    className="rounded-lg border border-slate-200 bg-white overflow-hidden flex flex-col"
                  >
                    <img
                      src={rp.dataUrl}
                      alt={`صفحة ${i + 1}`}
                      className="w-full h-36 object-contain bg-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCropSession({ dataUrl: rp.dataUrl, replaceIdx: i })
                      }
                      className="w-full py-1.5 px-2 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border-t border-slate-200 flex items-center justify-center gap-1"
                    >
                      <Crop className="w-3 h-3 shrink-0" />
                      <span>تحديد وقص النص فقط</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Rubric Summary + Question Boxes & WhatsApp Share Triggers */}
          <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900 tabular-nums">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  السلم النشط: {workingRubric.questions.length} أسئلة · المجموع {maxTotalMarks} درجة
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuestionBoxes((s) => !s)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white hover:bg-emerald-100/70 border border-emerald-300 rounded-lg transition-colors"
                >
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                  <span>
                    {showQuestionBoxes
                      ? 'إخفاء مربعات الأسئلة'
                      : 'مربعات الأسئلة وتوزيع العلامات'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsShareModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span>مشاركة السلم (واتساب / PDF / صورة)</span>
                </button>
              </div>
            </div>
          </div>

          {/* Interactive Question Boxes & Mark Distribution Editor */}
          {showQuestionBoxes && (
            <RubricQuestionBoxes
              rubric={workingRubric}
              onChangeRubric={(updated) => {
                setWorkingRubric(updated);
                syncQuestionsToResults(updated);
                setIsRubricConfirmed(true);
              }}
              onPersistRubric={async (updated) => {
                await onSaveRubric(updated);
                onSelectRubric(updated.id);
                setWorkingRubric(updated);
                syncQuestionsToResults(updated);
                setIsRubricConfirmed(true);
              }}
              onOpenShare={() => setIsShareModalOpen(true)}
            />
          )}

          {/* Secondary: Reuse previously saved rubric */}
          <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs text-slate-500">
              أو اختر سلماً محفوظاً مسبقاً:
            </span>
            <select
              value={workingRubric.id}
              onChange={(e) => {
                const found = rubrics.find((r) => r.id === e.target.value);
                if (found) {
                  const cloned = structuredClone(found);
                  setWorkingRubric(cloned);
                  onSelectRubric(cloned.id);
                  syncQuestionsToResults(cloned);
                  setRubricPages([]);
                  setIsRubricConfirmed(true);
                }
              }}
              className="w-full sm:w-auto sm:max-w-sm px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-700"
            >
              {rubrics.some((r) => r.gradeLevel === gradeLevel) && (
                <optgroup label={`سلالم ${gradeLevel}`}>
                  {rubrics
                    .filter((r) => r.gradeLevel === gradeLevel)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} ({r.totalMarks} درجة)
                      </option>
                    ))}
                </optgroup>
              )}
              {rubrics.some((r) => r.gradeLevel !== gradeLevel) && (
                <optgroup label="سلالم صفوف أخرى">
                  {rubrics
                    .filter((r) => r.gradeLevel !== gradeLevel)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.gradeLevel} — {r.title} ({r.totalMarks} درجة)
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </div>

          {/* Step Navigation */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
              <span>السابق</span>
            </button>

            <button
              type="button"
              onClick={() => {
                syncQuestionsToResults(workingRubric);
                setStep(3);
              }}
              disabled={isExtractingRubric}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg transition-colors"
            >
              <span>التالي: تصوير أوراق الطلاب</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 3: Capture or Import Student Exam Paper */}
      {step === 3 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 max-w-3xl mx-auto">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mb-1.5">
            ثالثاً: تصوير أو استيراد ورقة الطالب
          </h1>
          <p className="text-sm text-slate-600 mb-5">
            التقط صورة ورقة امتحان الطالب أو استوردها من الاستديو، ثم اضغط على تصحيح لمقارنتها بالسلم المحفوظ ووضع العلامة المستحقة.
          </p>

          <input
            ref={studentFileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleStudentFilesAdded(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-5">
            <button
              type="button"
              onClick={() => setCameraTarget('student')}
              className="p-4 sm:p-5 rounded-xl border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800 transition-colors flex items-center justify-center gap-3 text-base font-semibold"
            >
              <Camera className="w-5 h-5 shrink-0" />
              <span>التصوير الحي لورقة الطالب</span>
            </button>

            <button
              type="button"
              onClick={() => studentFileInputRef.current?.click()}
              className="p-4 sm:p-5 rounded-xl border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 transition-colors flex items-center justify-center gap-3 text-base font-semibold"
            >
              <ImagePlus className="w-5 h-5 text-emerald-700 shrink-0" />
              <span>استيراد من الاستديو</span>
            </button>
          </div>

          {currentPage ? (
            <div className="rounded-xl border border-slate-200 bg-slate-100 overflow-hidden mb-5">
              <div className="px-3 py-2 bg-white border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}
                    className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                    aria-label="تكبير"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                    className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                    aria-label="تصغير"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setStudentPages((prev) =>
                        prev.map((p, idx) =>
                          idx === selectedPageIdx
                            ? { ...p, rotation: (p.rotation + 90) % 360 }
                            : p
                        )
                      )
                    }
                    className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                    aria-label="تدوير 90 درجة"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-600 tabular-nums">
                    صفحة {selectedPageIdx + 1} من {studentPages.length}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setStudentPages((prev) => {
                        const next = prev.filter((_, i) => i !== selectedPageIdx);
                        setSelectedPageIdx((c) => Math.max(0, Math.min(c, next.length - 1)));
                        return next;
                      })
                    }
                    className="p-1.5 text-slate-500 hover:text-red-700 rounded-md"
                    aria-label="حذف الصفحة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 overflow-auto flex items-center justify-center min-h-[300px]">
                <img
                  src={currentPage.dataUrl}
                  alt={`ورقة الطالب - صفحة ${selectedPageIdx + 1}`}
                  style={{
                    transform: `scale(${zoom}) rotate(${currentPage.rotation}deg)`,
                    transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                  className="max-h-[420px] object-contain rounded bg-white shadow-sm"
                />
              </div>

              <div className="px-3 py-2 bg-white border-t border-slate-200 flex items-center gap-2 overflow-x-auto">
                {studentPages.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPageIdx(idx)}
                    className={`w-12 h-14 rounded-md overflow-hidden border shrink-0 ${
                      idx === selectedPageIdx
                        ? 'border-emerald-700 ring-2 ring-emerald-700/25'
                        : 'border-slate-200 opacity-75'
                    }`}
                  >
                    <img src={p.dataUrl} alt={`صفحة ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCameraTarget('student')}
                  className="w-12 h-14 rounded-md border border-dashed border-slate-300 hover:border-emerald-700 flex flex-col items-center justify-center text-slate-500 hover:text-emerald-700 text-[11px] gap-0.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>صفحة</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500 mb-5">
              بانتظار تصوير ورقة الطالب أو استيرادها من الاستديو.
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
              <span>تغيير السلم</span>
            </button>

            <button
              type="button"
              onClick={handleCompareAndGrade}
              disabled={isGrading || studentPages.length === 0}
              className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg transition-colors"
            >
              {isGrading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ المقارنة مع السلم واستخراج العلامة...</span>
                </>
              ) : (
                <>
                  <ScanSearch className="w-4 h-4" />
                  <span>تصحيح الورقة حسب السلم المحفوظ</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* STEP 4: Final Marks & Save */}
      {step === 4 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          {/* Handwriting Fairness Alert if any question has low/unclear confidence */}
          {questionResults.some((q) => q.confidence === 'low') && (
            <div className="mb-5 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  تنبيه إنصاف الطالب: بعض الكلمات كُتبت بخط غير واضح — يُرجى إلقاء نظرة سريعة على صورة الورقة قبل حفظ العلامة.
                </span>
              </div>
              {studentPages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPaperPreviewInStep4((v) => !v)}
                  className="text-xs font-semibold text-amber-900 underline shrink-0"
                >
                  {showPaperPreviewInStep4 ? 'إخفاء صورة الورقة' : 'معاينة صورة الورقة الآن'}
                </button>
              )}
            </div>
          )}

          {/* Optional Inline Student Paper Preview inside Step 4 */}
          {studentPages.length > 0 && (
            <div className="mb-5">
              {!questionResults.some((q) => q.confidence === 'low') && (
                <div className="flex justify-end mb-2">
                  <button
                    type="button"
                    onClick={() => setShowPaperPreviewInStep4((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                  >
                    <span>
                      {showPaperPreviewInStep4 ? 'إخفاء صورة ورقة الطالب' : 'معاينة صورة ورقة الطالب للتدقيق'}
                    </span>
                    {showPaperPreviewInStep4 ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              )}

              {showPaperPreviewInStep4 && (
                <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 space-y-2">
                  <div className="flex gap-3 overflow-x-auto">
                    {studentPages.map((sp, i) => (
                      <img
                        key={sp.id}
                        src={sp.dataUrl}
                        alt={`ورقة الطالب - صفحة ${i + 1}`}
                        style={{ transform: `rotate(${sp.rotation}deg)` }}
                        className="max-h-72 rounded bg-white border border-slate-200 object-contain shrink-0"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pb-5 border-b border-slate-200">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                اسم الطالب الثلاثي <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="أدخل اسم الطالب..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                الرقم الامتحاني
              </label>
              <input
                type="text"
                value={examNumber}
                onChange={(e) => setExamNumber(e.target.value)}
                placeholder="1024"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:border-emerald-700"
              />
            </div>
            <div className="sm:col-span-4 flex items-end justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 tabular-nums">
              <div>
                <div className="text-xs text-slate-500">العلامة المستحقة</div>
                <div className="font-display text-2xl font-bold text-slate-900">
                  {totalScore}{' '}
                  <span className="text-sm font-normal text-slate-500">
                    / {maxTotalMarks}
                  </span>
                </div>
              </div>
              <div
                className={`text-sm font-semibold flex items-center gap-1.5 ${
                  passed ? 'text-emerald-800' : 'text-red-700'
                }`}
              >
                {passed ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {gradeLabel} ({percentage.toFixed(1)}%)
                </span>
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            {questionResults.map((qr, idx) => (
              <div key={qr.questionId} className="py-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                      {qr.questionTitle}
                    </h3>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                      <span>السؤال {idx + 1} · من {qr.maxMarks}</span>
                      {typeof qr.lexicalMatchPercent === 'number' && (
                        <span>· تطابق نصي: {qr.lexicalMatchPercent}%</span>
                      )}
                      <span>·</span>
                      <span
                        className={
                          qr.confidence === 'low'
                            ? 'text-amber-700 font-semibold inline-flex items-center gap-1'
                            : ''
                        }
                      >
                        {qr.confidence === 'low' && (
                          <AlertTriangle className="w-3.5 h-3.5 inline shrink-0" />
                        )}
                        {getConfidenceLabel(qr.confidence)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateQuestionScore(qr.questionId, qr.score - 0.5)}
                      className="w-8 h-9 flex items-center justify-center text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={qr.maxMarks}
                      step={0.5}
                      value={qr.score}
                      onChange={(e) =>
                        updateQuestionScore(qr.questionId, Number(e.target.value))
                      }
                      className="w-16 h-9 px-2 text-center text-sm font-bold text-slate-900 bg-white border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-emerald-700"
                    />
                    <button
                      type="button"
                      onClick={() => updateQuestionScore(qr.questionId, qr.score + 0.5)}
                      className="w-8 h-9 flex items-center justify-center text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                    >
                      +
                    </button>
                  </div>
                </div>

                {(qr.ocrTranscribedText || qr.studentAnswerSummary || qr.aiFeedback) && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1 leading-relaxed">
                    {(qr.ocrTranscribedText || qr.studentAnswerSummary) && (
                      <p className="text-slate-700">
                        <strong className="text-slate-900">إجابة الطالب (OCR): </strong>
                        {qr.ocrTranscribedText || qr.studentAnswerSummary}
                      </p>
                    )}
                    {qr.aiFeedback && (
                      <p className="text-slate-600">
                        <strong className="text-slate-800">سبب العلامة: </strong>
                        {qr.aiFeedback}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                ملاحظات المعلم
              </label>
              <input
                type="text"
                value={teacherNotes}
                onChange={(e) => setTeacherNotes(e.target.value)}
                placeholder="ملاحظة اختيارية تحفظ مع نتيجة الطالب..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <ArrowRight className="w-4 h-4" />
                <span>العودة للورقة</span>
              </button>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleSaveStudentResult(false)}
                  disabled={isSavingResult}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                >
                  <Save className="w-4 h-4" />
                  <span>حفظ وعرض السجل</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveStudentResult(true)}
                  disabled={isSavingResult}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>
                    {isSavingResult
                      ? 'جارٍ الحفظ...'
                      : 'حفظ النتيجة وتصحيح ورقة طالب جديد'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Shared Live Camera Modal */}
      <CameraModal
        isOpen={cameraTarget !== null}
        onClose={() => setCameraTarget(null)}
        onCapture={async (captured) => {
          const target = cameraTarget;
          setCameraTarget(null);
          const newPage: ExamPageImage = {
            id: `cam-${Date.now()}`,
            dataUrl: captured.dataUrl,
            mimeType: captured.mimeType,
            base64: captured.base64,
            rotation: 0,
          };
          if (target === 'rubric') {
            const nextPages = [...rubricPages, newPage];
            setRubricPages(nextPages);
            await analyzeAndSaveRubricPages(nextPages, rubricSourceMode);
          } else if (target === 'student') {
            setStudentPages((prev) => {
              const next = [...prev, newPage];
              setSelectedPageIdx(next.length - 1);
              return next;
            });
          }
        }}
      />

      {/* Shared Crop Modal for Studio Uploads & Re-cropping Text Only */}
      <ImageCropModal
        isOpen={cropSession !== null}
        sourceDataUrl={cropSession?.dataUrl || null}
        title="تحديد النص المراد قراءته فقط"
        onClose={() => setCropSession(null)}
        onConfirm={async (cropped) => {
          const replaceIdx = cropSession?.replaceIdx;
          setCropSession(null);
          const croppedPage: ExamPageImage = {
            id: `rpage-${Date.now()}`,
            dataUrl: cropped.dataUrl,
            mimeType: cropped.mimeType,
            base64: cropped.base64,
            rotation: 0,
          };
          const nextPages =
            typeof replaceIdx === 'number'
              ? rubricPages.map((p, idx) =>
                  idx === replaceIdx ? croppedPage : p
                )
              : [...rubricPages, croppedPage];
          setRubricPages(nextPages);
          await analyzeAndSaveRubricPages(nextPages, rubricSourceMode);
        }}
      />

      {/* Share Rubric Modal (WhatsApp Standard & Business: PDF, Image, Text) */}
      <RubricShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        rubric={workingRubric}
        profile={profile}
      />
    </div>
  );
};
