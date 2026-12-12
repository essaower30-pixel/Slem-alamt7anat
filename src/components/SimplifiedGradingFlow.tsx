import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  ArrowRight,
  Loader2,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  FolderOpen,
  Crop,
  PenLine,
  RefreshCw,
  Users,
  Upload,
  X,
} from 'lucide-react';
import type {
  ExamPageImage,
  GradedQuestionResult,
  Rubric,
  StudentExamResult,
} from '../types';
import {
  clampScore,
  createThumbnailDataUrl,
  cropAndProcessImage,
  getConfidenceLabel,
  getSyrianGradeLabel,
  parseStudentRosterFile,
  parseStudentRosterText,
  processImageFile,
  safeReadApiJson,
} from '../utils/gradingHelpers';
import appIconImg from '../assets/images/app_icon_sullam_1795898376129.jpg';
import heroBannerImg from '../assets/images/hero_islamic_grading_1795898377780.jpg';
import { CameraModal } from './CameraModal';
import { ImageCropModal } from './ImageCropPanel';
import {
  formatExamDateDisplay,
  groupRubricQuestionsByBook,
} from '../utils/rubricExportShare';
import { isRemovedTargetTitle } from '../utils/offlineStore';
import { BidiText } from './BidiText';

interface SimplifiedGradingFlowProps {
  rubrics: Rubric[];
  activeRubricId: string;
  lockedSubject?: string;
  schoolName?: string;
  onSelectRubric: (id: string) => void;
  editingResult: StudentExamResult | null;
  onCancelEdit: () => void;
  onSaveResult: (result: StudentExamResult) => Promise<void>;
  onGoToResults: () => void;
  onOpenRubricsPage?: (createNew?: boolean) => void;
  onDeleteRubric?: (id: string) => Promise<void>;
}

type ViewPhase = 'paper' | 'result';

export const SimplifiedGradingFlow: React.FC<SimplifiedGradingFlowProps> = ({
  rubrics,
  activeRubricId,
  lockedSubject,
  schoolName,
  onSelectRubric,
  editingResult,
  onCancelEdit,
  onSaveResult,
  onGoToResults,
  onOpenRubricsPage,
  onDeleteRubric,
}) => {
  // Strictly use teacher-created rubrics matching the registered subject (never demo presets)
  const teacherRubrics = useMemo(
    () =>
      rubrics.filter(
        (r) =>
          !r.id.startsWith('preset-') &&
          !isRemovedTargetTitle(r.title) &&
          (!lockedSubject || r.subject === lockedSubject)
      ),
    [rubrics, lockedSubject]
  );

  const selectedRubric = useMemo<Rubric | null>(() => {
    if (teacherRubrics.length === 0) return null;
    if (editingResult) {
      return (
        teacherRubrics.find((r) => r.id === editingResult.rubricId) ||
        teacherRubrics.find((r) => r.id === activeRubricId) ||
        teacherRubrics[0]
      );
    }
    return (
      teacherRubrics.find((r) => r.id === activeRubricId) || teacherRubrics[0]
    );
  }, [teacherRubrics, activeRubricId, editingResult]);

  const [viewPhase, setViewPhase] = useState<ViewPhase>(
    editingResult ? 'result' : 'paper'
  );

  const [isTopRubricExpanded, setIsTopRubricExpanded] = useState(true);
  const [topBookFilter, setTopBookFilter] = useState<string>('ALL');

  // Student Paper Pages
  const [studentPages, setStudentPages] = useState<ExamPageImage[]>([]);
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);
  const [zoom, setZoom] = useState(1);

  // Grading & Results
  const [studentName, setStudentName] = useState(
    editingResult?.studentName || ''
  );
  const [examNumber, setExamNumber] = useState(editingResult?.examNumber || '');
  const [teacherNotes, setTeacherNotes] = useState(
    editingResult?.teacherNotes || ''
  );
  const [questionResults, setQuestionResults] = useState<
    GradedQuestionResult[]
  >(() => {
    if (editingResult) return editingResult.questionResults;
    if (!selectedRubric) return [];
    return selectedRubric.questions.map((q) => ({
      questionId: q.id,
      questionTitle: q.title,
      maxMarks: q.maxMarks,
      score: 0,
      studentAnswerSummary: '',
      ocrTranscribedText: '',
      aiFeedback: '',
      confidence: 'high',
    }));
  });

  const [isGrading, setIsGrading] = useState(false);
  const [isExtractingStudentText, setIsExtractingStudentText] = useState(false);
  const [isRegradingText, setIsRegradingText] = useState(false);
  const [studentOcrText, setStudentOcrText] = useState(
    editingResult?.fullOcrText || ''
  );
  const [isEditingFullOcr, setIsEditingFullOcr] = useState(false);
  const [showFullOcrInResult, setShowFullOcrInResult] = useState(false);
  const [editingQuestionOcrId, setEditingQuestionOcrId] = useState<
    string | null
  >(null);
  const [isSavingResult, setIsSavingResult] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeletingRubric, setIsDeletingRubric] = useState(false);
  const [showPaperPreviewInResult, setShowPaperPreviewInResult] =
    useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cropSession, setCropSession] = useState<{
    dataUrl: string;
    replaceIndex?: number;
  } | null>(null);
  const studentFileInputRef = useRef<HTMLInputElement | null>(null);
  const rosterFileInputRef = useRef<HTMLInputElement | null>(null);

  const getRosterStorageKey = (rubricId?: string) =>
    rubricId ? `sullam_student_roster_${rubricId}` : 'sullam_student_roster_default';

  const loadRosterFromStorage = (rubricId?: string): string[] => {
    try {
      const specific = localStorage.getItem(getRosterStorageKey(rubricId));
      const raw = specific ?? localStorage.getItem('sullam_student_roster_default');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map((n) => String(n || '').trim()).filter(Boolean)
        : [];
    } catch {
      return [];
    }
  };

  const [studentRoster, setStudentRoster] = useState<string[]>(() =>
    loadRosterFromStorage(selectedRubric?.id)
  );
  const [rosterDraftText, setRosterDraftText] = useState<string>(() =>
    loadRosterFromStorage(selectedRubric?.id).join('\n')
  );
  const [isRosterExpanded, setIsRosterExpanded] = useState(false);

  useEffect(() => {
    const loaded = loadRosterFromStorage(selectedRubric?.id);
    setStudentRoster(loaded);
    setRosterDraftText(loaded.join('\n'));
  }, [selectedRubric?.id]);

  const persistStudentRoster = (names: string[]) => {
    const clean = Array.from(
      new Set(names.map((n) => n.trim().replace(/\s+/g, ' ')).filter((n) => n.length >= 2))
    );
    setStudentRoster(clean);
    setRosterDraftText(clean.join('\n'));
    try {
      const payload = JSON.stringify(clean);
      localStorage.setItem(getRosterStorageKey(selectedRubric?.id), payload);
      localStorage.setItem('sullam_student_roster_default', payload);
    } catch {
      // Ignore storage quota issues safely
    }
    return clean;
  };

  const handleRosterFileImported = async (file: File) => {
    try {
      const parsedNames = await parseStudentRosterFile(file);
      if (parsedNames.length === 0) {
        setBanner({
          type: 'error',
          text: 'لم يتم العثور على أسماء طلاب صالحة داخل الملف. تأكد من وجود عمود للأسماء أو وضع كل اسم في سطر.',
        });
        return;
      }
      const saved = persistStudentRoster(parsedNames);
      setIsRosterExpanded(true);
      setBanner({
        type: 'success',
        text: `تم استيراد وحفظ قائمة الصف بنجاح (${saved.length} طالباً). ستُطابَق الأسماء تلقائياً مع أوراق الطلاب.`,
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'تعذر قراءة ملف القائمة. يرجى استخدام ملف Excel (.xlsx / .xls) أو CSV أو نصي (.txt).',
      });
    }
  };

  const syncQuestionsToResults = (rubric: Rubric | null) => {
    if (!rubric) {
      setQuestionResults([]);
      return;
    }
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

  useEffect(() => {
    if (!editingResult && viewPhase === 'paper') {
      syncQuestionsToResults(selectedRubric);
    }
  }, [selectedRubric, editingResult, viewPhase]);

  const handleStudentFilesAdded = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) =>
      f.type.startsWith('image/')
    );
    if (imageFiles.length === 0) {
      setBanner({ type: 'error', text: 'يرجى اختيار صور صالحة لورقة الطالب.' });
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
        setBanner(null);
        return;
      }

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
      setStudentOcrText('');
      setBanner(null);
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'تعذر معالجة صور ورقة الطالب.',
      });
    }
  };

  // Stage 1 standalone: Read student handwriting verbatim via Gemini 2.5 Flash (like Sullam builder)
  const handleExtractStudentHandwriting = async () => {
    if (studentPages.length === 0) {
      setBanner({
        type: 'error',
        text: 'يرجى تصوير ورقة الطالب أو استيرادها من الاستديو أولاً.',
      });
      return;
    }

    setIsExtractingStudentText(true);
    setBanner(null);
    try {
      const res = await fetch('/api/ocr-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolName: schoolName || '',
          studentRoster,
          rubricContext: selectedRubric
            ? {
                title: selectedRubric.title,
                subject: selectedRubric.subject,
                gradeLevel: selectedRubric.gradeLevel,
                questions: selectedRubric.questions.map((q) => ({
                  order: q.order,
                  title: q.title,
                  modelAnswer: q.modelAnswer,
                })),
              }
            : undefined,
          subjectHint: selectedRubric
            ? `المادة الدراسية: ${selectedRubric.subject} (${selectedRubric.gradeLevel}). هذه ورقة إجابة طالب بخط اليد.`
            : 'هذه ورقة إجابة طالب بخط اليد.',
          images: studentPages.map((p) => ({
            mimeType: p.mimeType,
            base64: p.base64,
          })),
        }),
      });
      const data = await safeReadApiJson<{
        extracted_text?: string;
        has_text?: boolean;
      }>(res);
      const text = (data.extracted_text || '').trim();
      if (!text) {
        setBanner({
          type: 'error',
          text: 'لم يظهر نص واضح في الصورة. يمكنك استخدام زر القص لتحديد الإجابات فقط.',
        });
        return;
      }
      setStudentOcrText(text);
      setIsEditingFullOcr(false);
      setBanner({
        type: 'success',
        text: 'تم استخراج خط الطالب بنجاح. يمكنك مراجعته أو تعديل أي كلمة غير واضحة قبل التصحيح والمقارنة بالسلم.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر استخراج خط الطالب حالياً.',
      });
    } finally {
      setIsExtractingStudentText(false);
    }
  };

  // Compare Student Paper against Selected Teacher Rubric:
  // - If printed text (studentOcrText) is already extracted, grade text-only in ~1s (zero image re-upload).
  // - Otherwise run fast single-pass vision + rubric grading in one request.
  const handleCompareAndGrade = async () => {
    if (!selectedRubric) {
      setBanner({
        type: 'error',
        text: 'يرجى إنشاء سلم تصحيح وحفظه من صفحة «السلم» أولاً.',
      });
      return;
    }
    const extractedTextReady = studentOcrText.trim();
    if (studentPages.length === 0 && !extractedTextReady) {
      setBanner({
        type: 'error',
        text: 'يرجى تصوير ورقة الطالب أو استيرادها من الاستديو أولاً.',
      });
      return;
    }

    setIsGrading(true);
    setBanner(null);
    try {
      type GradingResponse = {
        studentName?: string;
        examNumber?: string;
        generalNotes?: string;
        fullOcrText?: string;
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

      const res = await fetch('/api/grade-paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rubric: selectedRubric,
          schoolName: schoolName || '',
          studentRoster,
          verifiedOcrText: extractedTextReady || undefined,
          images: extractedTextReady
            ? []
            : studentPages.map((p) => ({
                mimeType: p.mimeType,
                base64: p.base64,
              })),
        }),
      });
      const data = await safeReadApiJson<{
        grading: GradingResponse;
      }>(res);
      const grading = data.grading;

      if (grading.studentName) setStudentName(grading.studentName);
      if (grading.examNumber) setExamNumber(grading.examNumber);
      if (grading.generalNotes) setTeacherNotes(grading.generalNotes);
      if (grading.fullOcrText && !extractedTextReady) {
        setStudentOcrText(grading.fullOcrText);
      }

      const merged: GradedQuestionResult[] = selectedRubric.questions.map(
        (rq) => {
          const gq = grading.questions?.find(
            (item) => item.questionId === rq.id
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
        }
      );

      setQuestionResults(merged);
      setEditingQuestionOcrId(null);
      setViewPhase('result');
      setBanner({
        type: 'success',
        text: 'تم تصحيح الورقة ومقارنتها بالسلم المحفوظ بإنصاف. يمكنك مراجعة العلامة أو أي كلمة قبل الحفظ.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'فشلت عملية المقارنة والتصحيح.',
      });
    } finally {
      setIsGrading(false);
    }
  };

  // Re-evaluate scores cleanly after teacher clarifies illegible handwritten word(s)
  const handleRegradeFromClarifiedText = async (
    updatedQuestionResults?: GradedQuestionResult[]
  ) => {
    if (!selectedRubric) return;
    const listToSend = updatedQuestionResults || questionResults;
    setIsRegradingText(true);
    setBanner(null);
    try {
      const res = await fetch('/api/regrade-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rubric: selectedRubric,
          fullOcrText: studentOcrText.trim(),
          questionEdits: listToSend.map((q) => ({
            questionId: q.questionId,
            ocrText: q.ocrTranscribedText || '',
          })),
        }),
      });
      const data = await safeReadApiJson<{
        grading: {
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
      }>(res);

      setQuestionResults((prev) =>
        prev.map((existing) => {
          const gq = data.grading.questions?.find(
            (item) => item.questionId === existing.questionId
          );
          if (!gq) return existing;
          return {
            ...existing,
            score: clampScore(Number(gq.score), existing.maxMarks),
            ocrTranscribedText:
              existing.ocrTranscribedText || gq.ocrTranscribedText || '',
            studentAnswerSummary:
              gq.studentAnswerSummary || existing.studentAnswerSummary,
            lexicalMatchPercent:
              gq.lexicalMatchPercent ?? existing.lexicalMatchPercent,
            matchedKeywords: gq.matchedKeywords || existing.matchedKeywords,
            missingKeywords: gq.missingKeywords || existing.missingKeywords,
            aiFeedback: gq.feedback || existing.aiFeedback,
            confidence: gq.confidence || 'high',
          };
        })
      );
      setEditingQuestionOcrId(null);
      setBanner({
        type: 'success',
        text: 'تمت إعادة مقارنة الإجابات الموضحة بالسلم وتحديث العلامات.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر إعادة المقارنة حالياً.',
      });
    } finally {
      setIsRegradingText(false);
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

  const maxTotalMarks = selectedRubric
    ? selectedRubric.questions.reduce((s, q) => s + q.maxMarks, 0) ||
      selectedRubric.totalMarks ||
      100
    : editingResult?.maxTotalMarks || 100;

  const totalScore = questionResults.reduce((s, q) => s + q.score, 0);
  const percentage = maxTotalMarks > 0 ? (totalScore / maxTotalMarks) * 100 : 0;
  const passThreshold = selectedRubric?.passPercentage ?? 40;
  const passed = percentage >= passThreshold;
  const gradeLabel = getSyrianGradeLabel(percentage, passThreshold);

  const handleSaveStudentResult = async (goToNextStudent: boolean) => {
    if (!studentName.trim()) {
      setBanner({ type: 'error', text: 'يرجى إدخال اسم الطالب قبل الحفظ.' });
      return;
    }
    if (!selectedRubric && !editingResult) {
      setBanner({
        type: 'error',
        text: 'يرجى اختيار سلم تصحيح صالح قبل حفظ النتيجة.',
      });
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
        rubricId: selectedRubric?.id || editingResult!.rubricId,
        rubricTitle: selectedRubric?.title || editingResult!.rubricTitle,
        gradeLevel:
          selectedRubric?.gradeLevel || editingResult?.gradeLevel || '',
        studentName: studentName.trim(),
        examNumber: examNumber.trim(),
        section:
          selectedRubric?.section || editingResult?.section || '',
        totalScore,
        maxTotalMarks,
        percentage,
        passed,
        gradeLabel,
        questionResults,
        teacherNotes: teacherNotes.trim(),
        gradedAt: new Date().toISOString(),
        paperThumbnail: thumb || undefined,
        fullOcrText: studentOcrText.trim() || undefined,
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
        setStudentOcrText('');
        setIsEditingFullOcr(false);
        setEditingQuestionOcrId(null);
        syncQuestionsToResults(selectedRubric);
        setViewPhase('paper');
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

  const topRubricBooks = selectedRubric
    ? Array.from(
        new Set([
          ...(selectedRubric.books || []).map((b) => b.trim()).filter(Boolean),
          ...selectedRubric.questions
            .map((q) => (q.bookName || '').trim())
            .filter(Boolean),
        ])
      )
    : [];

  const filteredTopQuestions = selectedRubric
    ? topBookFilter === 'ALL'
      ? selectedRubric.questions
      : selectedRubric.questions.filter(
          (q) => (q.bookName || '').trim() === topBookFilter
        )
    : [];

  const currentPage = studentPages[selectedPageIdx];

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 w-full overflow-x-clip">
      {/* Compact Editorial Banner */}
      <div className="relative w-full max-w-full h-32 sm:h-40 mb-5 rounded-xl overflow-hidden border border-slate-200 bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900">
        <img
          src={heroBannerImg}
          alt="سلم - مصحح أوراق الامتحانات"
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
                عيسى عوير أبو محمد ·{' '}
                <span dir="ltr" className="font-semibold">
                  0982215383
                </span>{' '}
                · جميع المواد الدراسية من السابع حتى البكالوريا
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Shared Student Paper File Input */}
      <input
        ref={studentFileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void handleStudentFilesAdded(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Shared Student Roster Excel / CSV File Input */}
      <input
        ref={rosterFileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv,.txt,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleRosterFileImported(file);
          }
          e.target.value = '';
        }}
      />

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

      {/* EMPTY STATE: No saved rubrics yet for this teacher's subject */}
      {teacherRubrics.length === 0 && viewPhase === 'paper' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-10 text-center max-w-2xl mx-auto space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-emerald-700">
            <FolderOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-lg sm:text-xl font-bold text-slate-900">
              الخطوة الأولى: أدخل سلم التصحيح لمادة {lockedSubject || 'التدريس'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              تظهر هنا تلقائياً جميع السلالم التي تقوم بإنشائها وحفظها في مادتك. أدخل سلم التصحيح واحفظه الآن ليظهر مباشرة في أعلى صفحة التصحيح.
            </p>
          </div>
          {onOpenRubricsPage && (
            <button
              type="button"
              onClick={() => onOpenRubricsPage(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>إدخال وحفظ سلم التصحيح الآن</span>
            </button>
          )}
        </section>
      )}

      {/* PAPER PHASE: Selected Teacher Rubric at Top + Student Paper Capture & Grade */}
      {selectedRubric && viewPhase === 'paper' && (
        <div className="space-y-5">
          {/* 1. Selected Teacher Rubric (by subject only) */}
          <section className="bg-white border-2 border-emerald-200 rounded-xl overflow-hidden shadow-xs">
            <div className="p-4 sm:p-5 bg-emerald-50/70 border-b border-emerald-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <FileCheck2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[11px] font-bold text-slate-900">
                      الجمهورية العربية السورية
                    </div>
                    <div className="text-[11px] font-bold text-emerald-800">
                      مديرية التربية · السلم المعتمد للتصحيح
                    </div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                      {selectedRubric.title}
                    </h2>
                    <div className="text-[11px] sm:text-xs text-slate-600 font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{selectedRubric.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedRubric.gradeLevel}</span>
                      {selectedRubric.section && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>الشعبة: {selectedRubric.section}</span>
                        </>
                      )}
                      {selectedRubric.examDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-emerald-900 tabular-nums">
                            التاريخ: {formatExamDateDisplay(selectedRubric.examDate)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 text-xs font-bold rounded-md bg-white border border-emerald-300 text-emerald-900 tabular-nums">
                    {selectedRubric.questions.length} أسئلة · {maxTotalMarks} درجة
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsTopRubricExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
                  >
                    {isTopRubricExpanded ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        <span>إخفاء البنود</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        <span>عرض السلم</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <label className="sm:col-span-3 text-xs font-bold text-slate-700">
                  اختر السلم من سلالمك المحفوظة:
                </label>
                <div className="sm:col-span-9 flex flex-wrap items-center gap-2">
                  <select
                    value={selectedRubric.id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const found = teacherRubrics.find((r) => r.id === nextId);
                      if (found) {
                        setTopBookFilter('ALL');
                        setConfirmDeleteId(null);
                        onSelectRubric(found.id);
                        syncQuestionsToResults(found);
                      }
                    }}
                    className="flex-1 min-w-[200px] px-3 py-2 text-xs sm:text-sm font-semibold bg-white border border-emerald-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-700"
                  >
                    {teacherRubrics.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} — {r.gradeLevel}
                        {r.section ? ` (شعبة ${r.section})` : ''} ({r.questions.length} أسئلة · {r.totalMarks} درجة)
                      </option>
                    ))}
                  </select>

                  {onOpenRubricsPage && (
                    <button
                      type="button"
                      onClick={() => onOpenRubricsPage(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>إضافة سلم</span>
                    </button>
                  )}

                  {onDeleteRubric &&
                    (confirmDeleteId === selectedRubric.id ? (
                      <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2 py-1 shrink-0">
                        <button
                          type="button"
                          disabled={isDeletingRubric}
                          onClick={async () => {
                            const deletingId = selectedRubric.id;
                            const deletedTitle = selectedRubric.title;
                            setIsDeletingRubric(true);
                            try {
                              await onDeleteRubric(deletingId);
                              const remaining = teacherRubrics.filter(
                                (r) => r.id !== deletingId
                              );
                              setTopBookFilter('ALL');
                              setConfirmDeleteId(null);
                              syncQuestionsToResults(remaining[0] || null);
                              setBanner({
                                type: 'success',
                                text: `تم حذف السلم «${deletedTitle}» بنجاح.`,
                              });
                            } catch {
                              setBanner({
                                type: 'error',
                                text: 'تعذر حذف السلم. يرجى المحاولة مرة أخرى.',
                              });
                            } finally {
                              setIsDeletingRubric(false);
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-md transition-colors"
                        >
                          {isDeletingRubric ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingRubric}
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedRubric.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>حذف السلم</span>
                      </button>
                    ))}
                </div>
              </div>
            </div>

            {isTopRubricExpanded && (
              <div className="p-4 sm:p-5 space-y-3 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold">
                      {selectedRubric.subject}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold">
                      {selectedRubric.gradeLevel}
                    </span>
                    {selectedRubric.section && (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold">
                        الشعبة: {selectedRubric.section}
                      </span>
                    )}
                    {topRubricBooks.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
                        الكتب: {topRubricBooks.join(' · ')}
                      </span>
                    )}
                  </div>

                  {topRubricBooks.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600">
                        فرز حسب الكتاب:
                      </span>
                      <button
                        type="button"
                        onClick={() => setTopBookFilter('ALL')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                          topBookFilter === 'ALL'
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        الكل ({selectedRubric.questions.length})
                      </button>
                      {topRubricBooks.map((book) => {
                        const cnt = selectedRubric.questions.filter(
                          (q) => (q.bookName || '').trim() === book
                        ).length;
                        return (
                          <button
                            key={book}
                            type="button"
                            onClick={() => setTopBookFilter(book)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                              topBookFilter === book
                                ? 'bg-emerald-700 border-emerald-700 text-white'
                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {book} ({cnt})
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-lg bg-slate-50/50">
                  {filteredTopQuestions.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      لا توجد أسئلة مطابقة لهذا الكتاب في السلم المحدد.
                    </div>
                  ) : (
                    <div>
                      {groupRubricQuestionsByBook(filteredTopQuestions).map(
                        (group) => (
                          <div key={group.bookName || '__general__'}>
                            {group.bookName && (
                              <div className="px-3.5 py-2 bg-emerald-50 border-b border-emerald-200 border-r-4 border-r-emerald-700 text-xs sm:text-sm font-bold text-emerald-950">
                                {group.bookName}
                              </div>
                            )}
                            <div className="divide-y divide-slate-100">
                              {group.questions.map(
                                ({ question: q, displayOrder }) => (
                                  <div
                                    key={q.id}
                                    className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs sm:text-sm bg-white/70"
                                  >
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-bold rounded bg-emerald-100 text-emerald-900">
                                          س{displayOrder}
                                        </span>
                                        <span className="font-semibold text-slate-900">
                                          <BidiText
                                            text={q.title || `السؤال ${displayOrder}`}
                                            inline
                                            forceRtl
                                          />
                                        </span>
                                      </div>
                                      {q.modelAnswer && (
                                        <div className="text-[11px] text-slate-600 line-clamp-1">
                                          الحل:{' '}
                                          <BidiText
                                            text={q.modelAnswer}
                                            inline
                                            forceRtl
                                          />
                                        </div>
                                      )}
                                    </div>
                                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-xs font-bold text-emerald-800 shrink-0 tabular-nums">
                                      {q.maxMarks} د
                                    </span>
                                  </div>
                                )
                              )}
                            </div>
                            {group.bookName && (
                              <div className="border-b-2 border-emerald-700/50" />
                            )}
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 2. Student Paper Capture & Direct Grading */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-7">
            <h1 className="font-display text-lg sm:text-xl font-bold text-slate-900 mb-1.5">
              ورقة الطالب للتصحيح
            </h1>
            <p className="text-sm text-slate-600 mb-4">
              التقط صورة ورقة امتحان الطالب أو استوردها من الاستديو، ثم اضغط على تصحيح لمقارنتها بالسلم المحدد أعلاه ووضع العلامة المناسبة.
            </p>

            {/* Student Roster (Paste or Import Excel/CSV) for 100% Accurate Name Matching */}
            <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50/80 overflow-hidden">
              <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white border-b border-slate-200/80">
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-slate-900">
                    قائمة أسماء طلاب الصف
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums border ${
                      studentRoster.length > 0
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {studentRoster.length > 0
                      ? `${studentRoster.length} طالباً`
                      : 'اختيارية'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => rosterFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>استيراد Excel / CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRosterExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                  >
                    <span>
                      {isRosterExpanded ? 'إخفاء القائمة' : 'لصق / تعديل القائمة'}
                    </span>
                    {isRosterExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>
                </div>
              </div>

              {isRosterExpanded && (
                <div className="p-3.5 sm:p-4 space-y-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    الصق أسماء طلاب الصف (كل اسم رباعي في سطر) أو استوردها من ملف Excel/CSV ليطابق التطبيق اسم الطالب المكتوب بخط اليد مع القائمة بدقة 100% دون أي أخطاء إملائية.
                  </p>
                  <textarea
                    dir="rtl"
                    rows={4}
                    value={rosterDraftText}
                    onChange={(e) => setRosterDraftText(e.target.value)}
                    placeholder={'مثال:\nعيسى ناصر عوير\nحمزة كير دوير\nمحمد أحمد العلي'}
                    className="w-full p-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg text-slate-900 leading-relaxed focus:outline-none focus:border-emerald-700"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const saved = persistStudentRoster(
                            parseStudentRosterText(rosterDraftText)
                          );
                          setBanner({
                            type: 'success',
                            text:
                              saved.length > 0
                                ? `تم حفظ قائمة الصف بنجاح (${saved.length} طالباً) للمطابقة التلقائية.`
                                : 'تم تفريغ قائمة الطلاب. سيُقرأ اسم الطالب حرفاً بحرف من الورقة.',
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                      >
                        <Save className="w-3.5 h-3.5 shrink-0" />
                        <span>حفظ القائمة</span>
                      </button>

                      {studentRoster.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            persistStudentRoster([]);
                            setBanner({
                              type: 'success',
                              text: 'تم مسح قائمة أسماء الطلاب.',
                            });
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>مسح القائمة</span>
                        </button>
                      )}
                    </div>

                    <span className="text-[11px] text-slate-500">
                      تُرسل القائمة تلقائياً عند قراءة الورقة أو تصحيحها.
                    </span>
                  </div>

                  {studentRoster.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
                      {studentRoster.map((name) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-white border border-slate-200 text-slate-800 rounded-md"
                        >
                          <span>{name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              persistStudentRoster(
                                studentRoster.filter((n) => n !== name)
                              )
                            }
                            aria-label={`حذف ${name}`}
                            className="text-slate-400 hover:text-red-600"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-5">
              <button
                type="button"
                onClick={() => setIsCameraOpen(true)}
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
                      onClick={async () => {
                        const target = studentPages[selectedPageIdx];
                        if (!target) return;
                        try {
                          const rotated = await cropAndProcessImage(
                            target.dataUrl,
                            { x: 0, y: 0, width: 1, height: 1 },
                            90
                          );
                          setStudentPages((prev) =>
                            prev.map((p, idx) =>
                              idx === selectedPageIdx
                                ? {
                                    ...p,
                                    dataUrl: rotated.dataUrl,
                                    base64: rotated.base64,
                                    mimeType: rotated.mimeType,
                                    rotation: 0,
                                  }
                                : p
                            )
                          );
                          setStudentOcrText('');
                        } catch {
                          // Ignore rotation error cleanly
                        }
                      }}
                      className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                      aria-label="تدوير 90 درجة"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentPage) return;
                        setCropSession({
                          dataUrl: currentPage.dataUrl,
                          replaceIndex: selectedPageIdx,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 rounded-md"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>قص وتحديد</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-600 tabular-nums">
                      صفحة {selectedPageIdx + 1} من {studentPages.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setStudentPages((prev) => {
                          const next = prev.filter(
                            (_, i) => i !== selectedPageIdx
                          );
                          setSelectedPageIdx((c) =>
                            Math.max(0, Math.min(c, next.length - 1))
                          );
                          return next;
                        });
                        setStudentOcrText('');
                      }}
                      className="p-1.5 text-slate-500 hover:text-red-700 rounded-md"
                      aria-label="حذف الصفحة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-4 overflow-auto flex items-center justify-center min-h-[280px]">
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
                      <img
                        src={p.dataUrl}
                        alt={`صفحة ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setIsCameraOpen(true)}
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

            {studentOcrText && (
              <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs sm:text-sm font-bold text-emerald-950">
                    النص المستخرج من خط الطالب (Gemini OCR)
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingFullOcr((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-md"
                    >
                      <PenLine className="w-3.5 h-3.5" />
                      <span>
                        {isEditingFullOcr
                          ? 'عرض النص المنسق'
                          : 'تعديل كلمة غير واضحة'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStudentOcrText('')}
                      className="px-2 py-1 text-xs text-slate-500 hover:text-red-700"
                    >
                      مسح
                    </button>
                  </div>
                </div>

                {isEditingFullOcr ? (
                  <textarea
                    dir="rtl"
                    rows={4}
                    value={studentOcrText}
                    onChange={(e) => setStudentOcrText(e.target.value)}
                    className="w-full p-3 text-sm bg-white border border-emerald-300 rounded-lg text-slate-900 leading-relaxed focus:outline-none focus:border-emerald-700"
                    placeholder="النص المستخرج من خط الطالب..."
                  />
                ) : (
                  <div className="bg-white border border-emerald-100 rounded-lg divide-y divide-slate-100 max-h-72 overflow-y-auto">
                    {studentOcrText
                      .split(/\r?\n/)
                      .map((line) => line.trim())
                      .filter(Boolean)
                      .map((line, lineIdx) => (
                        <div
                          key={`ocr-line-${lineIdx}`}
                          dir="rtl"
                          className="bidi-rtl-block px-3.5 py-2 text-xs sm:text-sm text-slate-900 leading-relaxed flex items-start gap-2.5"
                        >
                          <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded bg-emerald-100 text-emerald-900 text-[11px] font-bold shrink-0 mt-0.5 tabular-nums">
                            {lineIdx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <BidiText text={line} inline forceRtl />
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                <p className="text-[11px] text-emerald-900/80">
                  يُعتمد هذا النص مع صورة الورقة عند التصحيح، دون حسم أي درجة بسبب رداءة الخط.
                </p>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => void handleExtractStudentHandwriting()}
                disabled={
                  isExtractingStudentText || isGrading || studentPages.length === 0
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                {isExtractingStudentText ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ استخراج النص من الورقة...</span>
                  </>
                ) : (
                  <>
                    <PenLine className="w-4 h-4" />
                    <span>
                      {studentOcrText
                        ? 'إعادة استخراج النص من الصورة'
                        : 'استخراج النص فقط (للمراجعة)'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleCompareAndGrade()}
                disabled={
                  isGrading ||
                  isExtractingStudentText ||
                  (studentPages.length === 0 && !studentOcrText.trim())
                }
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                {isGrading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {studentOcrText.trim()
                        ? 'جارٍ تصحيح الإجابات المستخرجة...'
                        : 'جارٍ قراءة الورقة وتصحيحها...'}
                    </span>
                  </>
                ) : (
                  <>
                    <ScanSearch className="w-4 h-4" />
                    <span>
                      {studentOcrText.trim()
                        ? 'تصحيح النص المستخرج مقارنةً بالسلم (فوري)'
                        : 'تصحيح الورقة فوراً (قراءة + مقارنة بالسلم)'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* RESULT PHASE: Review Marks & Save */}
      {viewPhase === 'result' && (selectedRubric || editingResult) && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <div className="mb-4 pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-semibold text-emerald-900">
              السلم: {selectedRubric?.title || editingResult?.rubricTitle}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {(selectedRubric?.gradeLevel || editingResult?.gradeLevel) && (
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                  {selectedRubric?.gradeLevel || editingResult?.gradeLevel}
                </span>
              )}
              {(selectedRubric?.section || editingResult?.section) && (
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                  الشعبة: {selectedRubric?.section || editingResult?.section}
                </span>
              )}
            </div>
          </div>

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
                  onClick={() => setShowPaperPreviewInResult((v) => !v)}
                  className="text-xs font-semibold text-amber-900 underline shrink-0"
                >
                  {showPaperPreviewInResult
                    ? 'إخفاء صورة الورقة'
                    : 'معاينة صورة الورقة الآن'}
                </button>
              )}
            </div>
          )}

          {(studentPages.length > 0 || studentOcrText) && (
            <div className="mb-5 space-y-2">
              <div className="flex flex-wrap items-center justify-end gap-3">
                {studentOcrText && (
                  <button
                    type="button"
                    onClick={() => setShowFullOcrInResult((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-emerald-800 hover:underline"
                  >
                    <span>
                      {showFullOcrInResult
                        ? 'إخفاء النص الكامل المقروء (OCR)'
                        : 'عرض النص الكامل المقروء من خط الطالب'}
                    </span>
                    {showFullOcrInResult ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}

                {studentPages.length > 0 &&
                  !questionResults.some((q) => q.confidence === 'low') && (
                    <button
                      type="button"
                      onClick={() => setShowPaperPreviewInResult((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                    >
                      <span>
                        {showPaperPreviewInResult
                          ? 'إخفاء صورة ورقة الطالب'
                          : 'معاينة صورة ورقة الطالب للتدقيق'}
                      </span>
                      {showPaperPreviewInResult ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
              </div>

              {showFullOcrInResult && studentOcrText && (
                <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2">
                  <div className="text-xs font-bold text-emerald-950">
                    النص الكامل المستخرج من ورقة الطالب:
                  </div>
                  <div
                    dir="rtl"
                    className="bidi-rtl-block bg-white border border-emerald-100 rounded-lg p-3 text-xs sm:text-sm text-slate-900 leading-relaxed max-h-56 overflow-y-auto"
                  >
                    <BidiText text={studentOcrText} forceRtl />
                  </div>
                </div>
              )}

              {showPaperPreviewInResult && studentPages.length > 0 && (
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
                اسم الطالب الرباعي <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                list={studentRoster.length > 0 ? 'student-roster-options' : undefined}
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="أدخل اسم الطالب..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
              />
              {studentRoster.length > 0 && (
                <datalist id="student-roster-options">
                  {studentRoster.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              )}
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
            {questionResults.map((qr, idx) => {
              const rubricQ = selectedRubric?.questions.find(
                (rq) => rq.id === qr.questionId
              );
              const isEditingThisQ = editingQuestionOcrId === qr.questionId;

              return (
                <div key={qr.questionId} className="py-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3
                        dir="rtl"
                        className="bidi-rtl-block text-sm sm:text-base font-semibold text-slate-900"
                      >
                        <BidiText text={qr.questionTitle} inline forceRtl />
                      </h3>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                        <span>
                          السؤال {idx + 1} · من {qr.maxMarks}
                        </span>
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
                        onClick={() =>
                          updateQuestionScore(qr.questionId, qr.score - 0.5)
                        }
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
                          updateQuestionScore(
                            qr.questionId,
                            Number(e.target.value)
                          )
                        }
                        className="w-16 h-9 px-2 text-center text-sm font-bold text-slate-900 bg-white border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-emerald-700"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestionScore(qr.questionId, qr.score + 0.5)
                        }
                        className="w-8 h-9 flex items-center justify-center text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Side-by-Side Fair Comparison: Student OCR vs Rubric Model Answer */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                    <div
                      dir="rtl"
                      className={`bidi-rtl-block p-3 rounded-lg border space-y-1.5 leading-relaxed ${
                        qr.confidence === 'low'
                          ? 'bg-amber-50/70 border-amber-200'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-slate-900">
                          إجابة الطالب المقروءة (خط اليد):
                        </strong>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingQuestionOcrId(
                              isEditingThisQ ? null : qr.questionId
                            )
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:underline shrink-0"
                        >
                          <PenLine className="w-3 h-3" />
                          <span>
                            {isEditingThisQ ? 'إغلاق التعديل' : 'توضيح كلمة'}
                          </span>
                        </button>
                      </div>

                      {isEditingThisQ ? (
                        <div className="space-y-2 pt-1">
                          <textarea
                            dir="rtl"
                            rows={3}
                            value={
                              qr.ocrTranscribedText ?? qr.studentAnswerSummary
                            }
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setQuestionResults((prev) =>
                                prev.map((item) =>
                                  item.questionId === qr.questionId
                                    ? { ...item, ocrTranscribedText: nextVal }
                                    : item
                                )
                              );
                            }}
                            className="w-full p-2 text-xs bg-white border border-emerald-300 rounded-md text-slate-900 focus:outline-none focus:border-emerald-700"
                            placeholder="اكتب القراءة الصحيحة لإجابة الطالب هنا..."
                          />
                          <button
                            type="button"
                            disabled={isRegradingText}
                            onClick={() =>
                              void handleRegradeFromClarifiedText()
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-md"
                          >
                            {isRegradingText ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                            <span>إعادة مقارنة العلامة بالسلم</span>
                          </button>
                        </div>
                      ) : (
                        <div className="text-slate-800">
                          <BidiText
                            text={
                              qr.ocrTranscribedText ||
                              qr.studentAnswerSummary ||
                              'لم يتم رصد إجابة لهذا السؤال.'
                            }
                            forceRtl
                          />
                        </div>
                      )}
                    </div>

                    <div
                      dir="rtl"
                      className="bidi-rtl-block p-3 rounded-lg bg-emerald-50/50 border border-emerald-200/80 space-y-1.5 leading-relaxed"
                    >
                      <strong className="text-emerald-950 block">
                        الإجابة المعتمدة في السلم:
                      </strong>
                      <div className="text-slate-800">
                        <BidiText
                          text={
                            rubricQ?.modelAnswer?.trim() ||
                            'تُقيّم الفكرة الصحيحة وفق السؤال وضوابط المادة.'
                          }
                          forceRtl
                        />
                      </div>
                      {rubricQ?.gradingNotes?.trim() && (
                        <div className="text-[11px] text-emerald-900/85 pt-1 border-t border-emerald-200/60">
                          ضوابط التوزيع:{' '}
                          <BidiText
                            text={rubricQ.gradingNotes}
                            inline
                            forceRtl
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {(qr.aiFeedback ||
                    (qr.matchedKeywords && qr.matchedKeywords.length > 0) ||
                    (qr.missingKeywords && qr.missingKeywords.length > 0)) && (
                    <div
                      dir="rtl"
                      className="bidi-rtl-block px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5 leading-relaxed"
                    >
                      {qr.aiFeedback && (
                        <p className="text-slate-700">
                          <strong className="text-slate-900">
                            تعليل العلامة:{' '}
                          </strong>
                          <BidiText text={qr.aiFeedback} inline forceRtl />
                        </p>
                      )}
                      {((qr.matchedKeywords && qr.matchedKeywords.length > 0) ||
                        (qr.missingKeywords &&
                          qr.missingKeywords.length > 0)) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                          {qr.matchedKeywords?.slice(0, 5).map((kw) => (
                            <span
                              key={`m-${kw}`}
                              className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200"
                            >
                              ✓ {kw}
                            </span>
                          ))}
                          {qr.missingKeywords?.slice(0, 4).map((kw) => (
                            <span
                              key={`x-${kw}`}
                              className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200"
                            >
                              ناقص: {kw}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                ملاحظات المعلم
              </label>
              <input
                type="text"
                dir="rtl"
                value={teacherNotes}
                onChange={(e) => setTeacherNotes(e.target.value)}
                placeholder="ملاحظة اختيارية تحفظ مع نتيجة الطالب..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  if (editingResult) onCancelEdit();
                  setViewPhase('paper');
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <ArrowRight className="w-4 h-4" />
                <span>العودة لورقة الطالب</span>
              </button>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleSaveStudentResult(false)}
                  disabled={isSavingResult}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                >
                  <Save className="w-4 h-4" />
                  <span>حفظ وعرض السجل</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleSaveStudentResult(true)}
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

      {/* Live Camera Modal for Student Paper */}
      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="تصوير ورقة الطالب وتحديد الإجابات"
        onCapture={(captured) => {
          setIsCameraOpen(false);
          const newPage: ExamPageImage = {
            id: `cam-${Date.now()}`,
            dataUrl: captured.dataUrl,
            mimeType: captured.mimeType,
            base64: captured.base64,
            rotation: 0,
          };
          setStudentPages((prev) => {
            const next = [...prev, newPage];
            setSelectedPageIdx(next.length - 1);
            return next;
          });
          setStudentOcrText('');
        }}
      />

      {/* Crop & Focus Modal for Imported / Existing Student Paper */}
      <ImageCropModal
        isOpen={cropSession !== null}
        sourceDataUrl={cropSession?.dataUrl || null}
        title="تحديد إجابات الطالب في الورقة"
        onClose={() => setCropSession(null)}
        onConfirm={(cropped) => {
          const replaceIdx = cropSession?.replaceIndex;
          setCropSession(null);
          if (typeof replaceIdx === 'number') {
            setStudentPages((prev) =>
              prev.map((p, idx) =>
                idx === replaceIdx
                  ? {
                      ...p,
                      dataUrl: cropped.dataUrl,
                      mimeType: cropped.mimeType,
                      base64: cropped.base64,
                      rotation: 0,
                    }
                  : p
              )
            );
          } else {
            const newPage: ExamPageImage = {
              id: `spage-${Date.now()}`,
              dataUrl: cropped.dataUrl,
              mimeType: cropped.mimeType,
              base64: cropped.base64,
              rotation: 0,
            };
            setStudentPages((prev) => {
              const next = [...prev, newPage];
              setSelectedPageIdx(next.length - 1);
              return next;
            });
          }
          setStudentOcrText('');
        }}
      />
    </div>
  );
};
