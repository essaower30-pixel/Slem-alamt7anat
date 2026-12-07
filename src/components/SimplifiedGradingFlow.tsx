import React, { useMemo, useRef, useState } from 'react';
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
  getConfidenceLabel,
  getSyrianGradeLabel,
  processImageFile,
  safeReadApiJson,
} from '../utils/gradingHelpers';
import appIconImg from '../assets/images/app_icon_sullam_1795898376129.jpg';
import heroBannerImg from '../assets/images/hero_islamic_grading_1795898377780.jpg';
import { CameraModal } from './CameraModal';
import { groupRubricQuestionsByBook } from '../utils/rubricExportShare';
import { BidiText } from './BidiText';

interface SimplifiedGradingFlowProps {
  rubrics: Rubric[];
  activeRubricId: string;
  lockedSubject?: string;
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
  const studentFileInputRef = useRef<HTMLInputElement | null>(null);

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

  const handleStudentFilesAdded = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) =>
      f.type.startsWith('image/')
    );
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
        text:
          err instanceof Error ? err.message : 'تعذر معالجة صور ورقة الطالب.',
      });
    }
  };

  // Compare Student Paper directly against the Selected Teacher Rubric
  const handleCompareAndGrade = async () => {
    if (!selectedRubric) {
      setBanner({
        type: 'error',
        text: 'يرجى إنشاء سلم تصحيح وحفظه من صفحة «السلم» أولاً.',
      });
      return;
    }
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
      type GradingResponse = {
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

      const res = await fetch('/api/grade-paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rubric: selectedRubric,
          images: studentPages.map((p) => ({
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
      setViewPhase('result');
      setBanner({
        type: 'success',
        text: 'تم استخراج خط الطالب ومقارنته بالسلم المحفوظ وحساب العلامة المستحقة عبر Gemini.',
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
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 w-full overflow-x-hidden">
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
              لا توجد سلالم تصحيح محفوظة لمادة {lockedSubject || 'التدريس'} بعد
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              تظهر هنا فقط السلالم التي تقوم بإنشائها وحفظها في مادتك. انتقل إلى صفحة «السلم» لإضافة سلم التصحيح وحفظه ثم عد هنا لتصحيح أوراق الطلاب.
            </p>
          </div>
          {onOpenRubricsPage && (
            <button
              type="button"
              onClick={() => onOpenRubricsPage(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>إنشاء سلم تصحيح جديد</span>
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
                <div className="flex items-center gap-2 min-w-0">
                  <FileCheck2 className="w-5 h-5 text-emerald-700 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-emerald-800">
                      السلم المعتمد للتصحيح
                    </div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                      {selectedRubric.title}
                    </h2>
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
            <p className="text-sm text-slate-600 mb-5">
              التقط صورة ورقة امتحان الطالب أو استوردها من الاستديو، ثم اضغط على تصحيح لمقارنتها بالسلم المحدد أعلاه ووضع العلامة المناسبة.
            </p>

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
                          const next = prev.filter(
                            (_, i) => i !== selectedPageIdx
                          );
                          setSelectedPageIdx((c) =>
                            Math.max(0, Math.min(c, next.length - 1))
                          );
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

            <div className="pt-4 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => void handleCompareAndGrade()}
                disabled={isGrading || studentPages.length === 0}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg transition-colors"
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

          {studentPages.length > 0 && (
            <div className="mb-5">
              {!questionResults.some((q) => q.confidence === 'low') && (
                <div className="flex justify-end mb-2">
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
                </div>
              )}

              {showPaperPreviewInResult && (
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

                {(qr.ocrTranscribedText ||
                  qr.studentAnswerSummary ||
                  qr.aiFeedback) && (
                  <div
                    dir="rtl"
                    className="bidi-rtl-block p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2 leading-relaxed"
                  >
                    {(qr.ocrTranscribedText || qr.studentAnswerSummary) && (
                      <div className="text-slate-700 space-y-1">
                        <strong className="text-slate-900 block">
                          إجابة الطالب (OCR):
                        </strong>
                        <BidiText
                          text={qr.ocrTranscribedText || qr.studentAnswerSummary}
                          forceRtl
                        />
                      </div>
                    )}
                    {qr.aiFeedback && (
                      <p className="text-slate-600">
                        <strong className="text-slate-800">سبب العلامة: </strong>
                        <BidiText text={qr.aiFeedback} inline forceRtl />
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
        }}
      />
    </div>
  );
};
