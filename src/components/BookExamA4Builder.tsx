import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  ImagePlus,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Crop,
  ArrowLeft,
  Save,
  FilePlus2,
  ArrowUpDown,
  Lock,
  PenLine,
  Calendar,
} from 'lucide-react';
import type {
  ExamDocumentData,
  ExamHeaderData,
  ExamPageImage,
  ExamParagraphData,
  ExamParagraphQuestionData,
  Rubric,
  RubricQuestion,
  TeacherProfile,
} from '../types';
import {
  SUBJECT_BOOK_SUGGESTIONS,
  SYRIAN_GRADE_LEVELS,
  SYRIAN_SUBJECTS,
} from '../data/syrianPresets';
import {
  clampScore,
  processImageFile,
  safeReadApiJson,
} from '../utils/gradingHelpers';
import { formatExamDateDisplay } from '../utils/rubricExportShare';
import { isRemovedTargetTitle } from '../utils/offlineStore';
import { CameraModal } from './CameraModal';
import { ImageCropModal } from './ImageCropPanel';
import { ExamPreviewScreen } from './ExamPreviewScreen';

interface BookExamA4BuilderProps {
  profile?: TeacherProfile;
  initialPages?: ExamPageImage[];
  defaultSubject?: string;
  lockedSubject?: string;
  savedRubrics?: Rubric[];
  activeRubricId?: string;
  onSelectRubric?: (id: string) => void;
  onDeleteRubric?: (id: string) => Promise<void>;
  onGoToGrading?: () => void;
  startBlank?: boolean;
  onSaveAsRubric?: (
    rubric: Rubric,
    options?: { stayInBuilder?: boolean }
  ) => Promise<void>;
}

function deriveBookSlotsFromRubric(rubric?: Rubric): string[] {
  const fromRubric = Array.isArray(rubric?.books)
    ? rubric.books.map((b) => b.trim()).filter(Boolean)
    : [];
  const fromQuestions = rubric
    ? Array.from(
        new Set(
          rubric.questions
            .map((q) => (q.bookName || '').trim())
            .filter(Boolean)
        )
      )
    : [];
  const combined = Array.from(new Set([...fromRubric, ...fromQuestions]));
  if (combined.length >= 2) return combined;
  if (combined.length === 1) return [combined[0], ''];
  return ['', ''];
}

function convertRubricToParagraphs(rubric: Rubric): ExamParagraphData[] {
  const groups: Array<{
    key: string;
    title: string;
    passageText: string;
    bookName?: string;
    questions: ExamParagraphQuestionData[];
  }> = [];

  const groupMap = new Map<string, number>();

  rubric.questions.forEach((q, idx) => {
    const pText = (q.passageText || '').trim();
    const pTitle = (q.passageTitle || '').trim();
    const qBook = (q.bookName || '').trim() || undefined;
    const key = pText
      ? `passage:${pTitle}::${pText}`
      : `direct:${qBook || 'general'}`;

    if (groupMap.has(key)) {
      const gIdx = groupMap.get(key)!;
      groups[gIdx].questions.push({
        id: q.id || `pq-${idx + 1}`,
        question_text: q.title,
        marks: Number(q.maxMarks) || 2,
        model_answer: q.modelAnswer || '',
        bookName: qBook,
      });
    } else {
      groupMap.set(key, groups.length);
      groups.push({
        key,
        title:
          pTitle ||
          (qBook
            ? `أسئلة كتاب ${qBook}`
            : pText
              ? `الفقرة ${groups.length + 1}`
              : 'الأسئلة المباشرة'),
        passageText: pText,
        bookName: qBook,
        questions: [
          {
            id: q.id || `pq-${idx + 1}`,
            question_text: q.title,
            marks: Number(q.maxMarks) || 2,
            model_answer: q.modelAnswer || '',
            bookName: qBook,
          },
        ],
      });
    }
  });

  if (groups.length === 0) {
    return [
      {
        id: `para-${Date.now()}-1`,
        paragraph_id: 1,
        title: 'الفقرة 1',
        extracted_text: '',
        direction: 'auto',
        questions: [
          {
            id: `pq-${Date.now()}-1`,
            question_text: '',
            marks: 5,
            model_answer: '',
          },
        ],
      },
    ];
  }

  return groups.map((g, idx) => ({
    id: `para-r-${Date.now()}-${idx + 1}`,
    paragraph_id: idx + 1,
    title: g.title,
    bookName: g.bookName,
    extracted_text: g.passageText,
    direction: 'auto',
    questions: g.questions,
  }));
}

export const BookExamA4Builder: React.FC<BookExamA4BuilderProps> = ({
  profile,
  initialPages,
  defaultSubject,
  lockedSubject,
  savedRubrics = [],
  activeRubricId,
  onSelectRubric,
  onDeleteRubric,
  onGoToGrading,
  startBlank = false,
  onSaveAsRubric,
}) => {
  const DRAFT_KEY = 'sullam_a4_exam_draft_v1';

  const customOnlyRubrics = useMemo(
    () =>
      savedRubrics.filter(
        (r) =>
          !r.id.startsWith('preset-') &&
          (!lockedSubject || r.subject === lockedSubject)
      ),
    [savedRubrics, lockedSubject]
  );

  const initialSelectedRubric = useMemo(() => {
    if (customOnlyRubrics.length === 0) return undefined;
    return (
      customOnlyRubrics.find((r) => r.id === activeRubricId) ||
      customOnlyRubrics[0]
    );
  }, [customOnlyRubrics, activeRubricId]);

  const loadInitialDraft = (): Partial<{
    viewMode: 'editor' | 'preview';
    editingRubricId: string | null;
    schoolName: string;
    subject: string;
    grade: string;
    section: string;
    examTitle: string;
    examDate: string;
    duration: string;
    bookSlots: string[];
    paragraphs: ExamParagraphData[];
  }> => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (
        parsed?.editingRubricId?.startsWith?.('preset-') ||
        (lockedSubject && parsed?.subject && parsed.subject !== lockedSubject) ||
        isRemovedTargetTitle(parsed?.examTitle)
      ) {
        if (isRemovedTargetTitle(parsed?.examTitle)) {
          try {
            localStorage.removeItem(DRAFT_KEY);
          } catch {
            // Ignore storage errors
          }
        }
        return {};
      }
      if (Array.isArray(parsed?.paragraphs) && parsed.paragraphs.length > 0) {
        const cleaned = (parsed.paragraphs as ExamParagraphData[])
          .filter((p, idx) => {
            if (idx === 0) return true;
            const hasText = Boolean(p.extracted_text?.trim());
            const hasImg = Boolean(p.sourceImageUrl);
            const hasFilledQ =
              Array.isArray(p.questions) &&
              p.questions.some(
                (q) => q.question_text?.trim() || q.model_answer?.trim()
              );
            return hasText || hasImg || hasFilledQ;
          })
          .map((p, idx) => {
            const rawQs = Array.isArray(p.questions) ? p.questions : [];
            const filledQs = rawQs.filter(
              (q) => q.question_text?.trim() || q.model_answer?.trim()
            );
            return {
              ...p,
              paragraph_id: idx + 1,
              questions:
                filledQs.length > 0
                  ? filledQs
                  : rawQs.slice(0, 1).length > 0
                    ? rawQs.slice(0, 1)
                    : [
                        {
                          id: `pq-init-${Date.now()}-${idx + 1}`,
                          question_text: '',
                          marks: 2,
                          model_answer: '',
                        },
                      ],
            };
          });
        parsed.paragraphs = cleaned;
      }
      return parsed || {};
    } catch {
      return {};
    }
  };

  const [initialDraft] = useState(() =>
    startBlank ? {} : loadInitialDraft()
  );
  const [viewMode, setViewMode] = useState<'editor' | 'preview'>(() =>
    !startBlank && initialDraft.viewMode === 'preview' ? 'preview' : 'editor'
  );

  const [editingRubricId, setEditingRubricId] = useState<string | null>(() => {
    if (startBlank) return null;
    if (initialDraft.editingRubricId !== undefined) {
      return initialDraft.editingRubricId;
    }
    return initialSelectedRubric?.id || null;
  });

  const [schoolName, setSchoolName] = useState(
    initialDraft.schoolName ?? profile?.schoolName ?? ''
  );
  const [subject, setSubject] = useState(
    lockedSubject ||
      initialDraft.subject ||
      defaultSubject ||
      profile?.defaultSubject ||
      SYRIAN_SUBJECTS[0]
  );
  const [grade, setGrade] = useState(
    initialDraft.grade ||
      (!startBlank ? initialSelectedRubric?.gradeLevel : undefined) ||
      SYRIAN_GRADE_LEVELS[2]
  );
  const [section, setSection] = useState(
    initialDraft.section ??
      (!startBlank ? initialSelectedRubric?.section : undefined) ??
      ''
  );
  const [examTitle, setExamTitle] = useState(() => {
    if (startBlank) {
      const subj =
        lockedSubject ||
        defaultSubject ||
        profile?.defaultSubject ||
        SYRIAN_SUBJECTS[0];
      return `سلم تصحيح ${subj}`;
    }
    return (
      initialDraft.examTitle ||
      initialSelectedRubric?.title ||
      'سلم تصحيح - امتحان فصلي'
    );
  });
  const [examDate, setExamDate] = useState<string>(
    initialDraft.examDate ??
      (!startBlank ? initialSelectedRubric?.examDate : undefined) ??
      ''
  );
  const [duration, setDuration] = useState(initialDraft.duration || 'ساعة واحدة');

  const [bookSlots, setBookSlots] = useState<string[]>(() => {
    if (startBlank) {
      const subj =
        lockedSubject ||
        defaultSubject ||
        profile?.defaultSubject ||
        SYRIAN_SUBJECTS[0];
      const suggested = SUBJECT_BOOK_SUGGESTIONS[subj];
      return suggested && suggested.length >= 2 ? [...suggested] : ['', ''];
    }
    if (Array.isArray(initialDraft.bookSlots) && initialDraft.bookSlots.length >= 2) {
      return initialDraft.bookSlots;
    }
    return deriveBookSlotsFromRubric(initialSelectedRubric);
  });

  const [paragraphs, setParagraphs] = useState<ExamParagraphData[]>(() => {
    if (
      !startBlank &&
      Array.isArray(initialDraft.paragraphs) &&
      initialDraft.paragraphs.length > 0
    ) {
      return initialDraft.paragraphs;
    }
    if (!startBlank && initialSelectedRubric) {
      return convertRubricToParagraphs(initialSelectedRubric);
    }
    const subj =
      lockedSubject ||
      defaultSubject ||
      profile?.defaultSubject ||
      SYRIAN_SUBJECTS[0];
    const suggestedBook = startBlank
      ? SUBJECT_BOOK_SUGGESTIONS[subj]?.[0] || undefined
      : undefined;
    return [
      {
        id: `para-${Date.now()}-1`,
        paragraph_id: 1,
        title: startBlank ? 'القسم الأول' : 'الفقرة 1',
        bookName: suggestedBook,
        extracted_text: '',
        direction: 'auto',
        questions: [
          {
            id: `pq-${Date.now()}-1`,
            question_text: '',
            marks: 5,
            model_answer: '',
            bookName: suggestedBook,
          },
        ],
      },
    ];
  });

  const [bookFilter, setBookFilter] = useState<string>('ALL');
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSavingRubric, setIsSavingRubric] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cropSession, setCropSession] = useState<{
    dataUrl: string;
    replaceParaId?: string;
    isRecrop?: boolean;
  } | null>(null);
  const [captureTargetParaId, setCaptureTargetParaId] = useState<string | null>(
    null
  );
  const captureTargetParaIdRef = useRef<string | null>(null);
  const setCaptureTarget = (target: string | null) => {
    captureTargetParaIdRef.current = target;
    setCaptureTargetParaId(target);
  };
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [failedPages, setFailedPages] = useState<ExamPageImage[]>([]);
  const [failedTargetParaId, setFailedTargetParaId] = useState<string | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoImportedRef = useRef(false);

  const effectiveSubject = lockedSubject || subject;

  const activeBookNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...bookSlots.map((b) => b.trim()).filter(Boolean),
          ...paragraphs.map((p) => (p.bookName || '').trim()).filter(Boolean),
          ...paragraphs.flatMap((p) =>
            p.questions.map((q) => (q.bookName || '').trim()).filter(Boolean)
          ),
        ])
      ),
    [bookSlots, paragraphs]
  );

  const renumberParagraphs = (list: ExamParagraphData[]): ExamParagraphData[] =>
    list.map((p, idx) => ({ ...p, paragraph_id: idx + 1 }));

  useEffect(() => {
    try {
      const compactParagraphs = paragraphs.map((p) => ({
        ...p,
        sourceImageUrl: undefined,
      }));
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          viewMode,
          editingRubricId,
          schoolName,
          subject: effectiveSubject,
          grade,
          section,
          examTitle,
          examDate,
          duration,
          bookSlots,
          paragraphs: compactParagraphs,
        })
      );
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [
    viewMode,
    editingRubricId,
    schoolName,
    effectiveSubject,
    grade,
    section,
    examTitle,
    examDate,
    duration,
    bookSlots,
    paragraphs,
  ]);

  // Guard against any cached draft/tab retaining the deleted 'سلم التاريخ جديد' header title
  useEffect(() => {
    if (isRemovedTargetTitle(examTitle)) {
      setEditingRubricId(null);
      setExamTitle(
        initialSelectedRubric?.title || `سلم تصحيح ${effectiveSubject}`
      );
    }
    if (
      editingRubricId &&
      !customOnlyRubrics.some((r) => r.id === editingRubricId)
    ) {
      setEditingRubricId(null);
      if (isRemovedTargetTitle(examTitle)) {
        setExamTitle(`سلم تصحيح ${effectiveSubject}`);
      }
    }
  }, [
    examTitle,
    editingRubricId,
    customOnlyRubrics,
    effectiveSubject,
    initialSelectedRubric,
  ]);

  const loadRubricIntoEditor = (rubric: Rubric) => {
    setEditingRubricId(rubric.id);
    setExamTitle(rubric.title);
    setGrade(rubric.gradeLevel || SYRIAN_GRADE_LEVELS[2]);
    setSection(rubric.section || '');
    setExamDate(rubric.examDate || '');
    if (!lockedSubject && rubric.subject) {
      setSubject(rubric.subject);
    }
    setBookSlots(deriveBookSlotsFromRubric(rubric));
    setParagraphs(convertRubricToParagraphs(rubric));
    setBookFilter('ALL');
    onSelectRubric?.(rubric.id);
    setStatus({
      type: 'success',
      text: `تم فتح سلم «${rubric.title}» (${rubric.questions.length} أسئلة · ${rubric.totalMarks} درجة) للتعديل أو الفرز حسب الكتاب.`,
    });
  };

  const handleStartNewRubric = () => {
    const baseTime = Date.now();
    setEditingRubricId(null);
    setExamTitle(`سلم تصحيح ${effectiveSubject}`);
    setSection('');
    setExamDate('');
    setBookFilter('ALL');
    const suggested = SUBJECT_BOOK_SUGGESTIONS[effectiveSubject];
    setBookSlots(suggested && suggested.length >= 2 ? [...suggested] : ['', '']);
    setParagraphs([
      {
        id: `para-new-${baseTime}-1`,
        paragraph_id: 1,
        title: 'القسم الأول',
        bookName: suggested?.[0] || undefined,
        extracted_text: '',
        direction: 'auto',
        questions: [
          {
            id: `pq-new-${baseTime}-1`,
            question_text: '',
            marks: 5,
            model_answer: '',
            bookName: suggested?.[0] || undefined,
          },
        ],
      },
    ]);
    setViewMode('editor');
    setStatus({
      type: 'success',
      text: 'تم فتح نموذج سلم تصحيح جديد فارغ. أدخل أسماء الكتب والأسئلة وعلاماتها ثم اضغط «حفظ السلم».',
    });
  };

  const extractPassageFromImages = async (
    pages: ExamPageImage[],
    explicitTargetParaId?: string | null
  ) => {
    if (pages.length === 0) return;
    setIsExtracting(true);
    setStatus(null);
    setFailedPages([]);
    let targetUsedForFirstPage = false;
    let resolvedTargetNum = 1;

    try {
      for (let idx = 0; idx < pages.length; idx++) {
        const page = pages[idx];
        if (idx > 0) {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }

        const res = await fetch('/api/extract-book-passage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subject: effectiveSubject,
            gradeLevel: grade,
            image: {
              mimeType: page.mimeType,
              base64: page.base64,
            },
          }),
        });
        const data = await safeReadApiJson<{
          extracted_text?: string;
          has_text?: boolean;
          passage: {
            title?: string;
            bodyText?: string;
            isArabic?: boolean;
          };
        }>(res);
        const passagePayload = {
          ...data.passage,
          extracted_text: data.extracted_text,
        };

        const isAr = passagePayload.isArabic !== false;
        const extractedText = (
          passagePayload.bodyText ||
          passagePayload.extracted_text ||
          ''
        ).trim();

        const defaultFilterBook =
          bookFilter !== 'ALL' && bookFilter !== '__NONE__'
            ? bookFilter
            : activeBookNames[0] || undefined;

        setParagraphs((prev) => {
          let targetIdx = -1;
          if (!targetUsedForFirstPage) {
            if (explicitTargetParaId && explicitTargetParaId !== '__NEW__') {
              targetIdx = prev.findIndex((p) => p.id === explicitTargetParaId);
            } else if (explicitTargetParaId !== '__NEW__') {
              targetIdx = prev.findIndex(
                (p) => !p.extracted_text.trim() && !p.sourceImageUrl
              );
            }
            targetUsedForFirstPage = true;
          }

          if (targetIdx !== -1) {
            const existing = prev[targetIdx];
            resolvedTargetNum = existing.paragraph_id;
            const combinedText = existing.extracted_text.trim()
              ? `${existing.extracted_text.trim()}\n${extractedText}`
              : extractedText;
            const hasDefaultTitle =
              !existing.title?.trim() ||
              /^(الفقرة|السؤال \/ الفقرة|القسم الأول)\s*\d*$/.test(
                existing.title.trim()
              );
            const nextTitle = hasDefaultTitle
              ? (passagePayload.title || '').trim() || existing.title
              : existing.title;

            return renumberParagraphs(
              prev.map((p, i) =>
                i === targetIdx
                  ? {
                      ...p,
                      title: nextTitle,
                      extracted_text: combinedText,
                      sourceImageUrl: page.dataUrl,
                      direction: isAr ? 'rtl' : 'ltr',
                    }
                  : p
              )
            );
          }

          const nextNum = prev.length + 1;
          resolvedTargetNum = nextNum;
          const newCard: ExamParagraphData = {
            id: `para-${Date.now()}-${nextNum}`,
            paragraph_id: nextNum,
            title: (passagePayload.title || '').trim() || `الفقرة ${nextNum}`,
            bookName: defaultFilterBook,
            extracted_text: extractedText,
            sourceImageUrl: page.dataUrl,
            direction: isAr ? 'rtl' : 'ltr',
            questions: [
              {
                id: `pq-${Date.now()}-${nextNum}-1`,
                question_text: '',
                marks: 2,
                model_answer: '',
                bookName: defaultFilterBook,
              },
            ],
          };
          return renumberParagraphs([...prev, newCard]);
        });
      }

      setStatus({
        type: 'success',
        text: `تم استخراج النص وإضافته إلى الفقرة (${resolvedTargetNum}) عبر Gemini بنجاح. أضف أسئلتك وعلاماتها تحته ثم اضغط «حفظ وإضافة للتصحيح».`,
      });
    } catch (err) {
      setFailedPages(pages);
      setFailedTargetParaId(explicitTargetParaId ?? null);
      setStatus({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء استخراج النص من الصورة.',
      });
    } finally {
      setIsExtracting(false);
    }
  };

  useEffect(() => {
    if (
      initialPages &&
      initialPages.length > 0 &&
      !autoImportedRef.current
    ) {
      autoImportedRef.current = true;
      void extractPassageFromImages(initialPages);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPages]);

  const handleFilesSelected = async (files: FileList) => {
    const targetAtSelection = captureTargetParaIdRef.current;
    const imgFiles = Array.from(files).filter((f) =>
      f.type.startsWith('image/')
    );
    if (imgFiles.length === 0) {
      setStatus({ type: 'error', text: 'يرجى اختيار صور صالحة.' });
      return;
    }
    try {
      if (imgFiles.length === 1) {
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(imgFiles[0]);
        });
        setCropSession({
          dataUrl: rawDataUrl,
          replaceParaId:
            targetAtSelection && targetAtSelection !== '__NEW__'
              ? targetAtSelection
              : undefined,
          isRecrop: false,
        });
        return;
      }

      const processed = await Promise.all(
        imgFiles.map((f) => processImageFile(f))
      );
      const added: ExamPageImage[] = processed.map((p, idx) => ({
        id: `bk-${Date.now()}-${idx}`,
        dataUrl: p.dataUrl,
        mimeType: p.mimeType,
        base64: p.base64,
        rotation: 0,
      }));
      await extractPassageFromImages(added, targetAtSelection);
      setCaptureTarget(null);
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر قراءة الصورة.',
      });
    }
  };

  const activeFilterDefaultBook =
    bookFilter !== 'ALL' && bookFilter !== '__NONE__'
      ? bookFilter
      : activeBookNames[0] || undefined;

  const addEmptyParagraph = () => {
    setParagraphs((prev) =>
      renumberParagraphs([
        ...prev,
        {
          id: `para-${Date.now()}-${prev.length + 1}`,
          paragraph_id: prev.length + 1,
          title: `الفقرة ${prev.length + 1}`,
          bookName: activeFilterDefaultBook,
          extracted_text: '',
          direction: 'auto',
          questions: [
            {
              id: `pq-${Date.now()}-1`,
              question_text: '',
              marks: 2,
              model_answer: '',
              bookName: activeFilterDefaultBook,
            },
          ],
        },
      ])
    );
  };

  const addManualQuestionsSection = (
    questionCount = 2,
    replaceBlankFirst = false
  ) => {
    const baseTime = Date.now();
    setParagraphs((prev) => {
      const canReplaceBlankFirst =
        replaceBlankFirst &&
        prev.length === 1 &&
        !prev[0].extracted_text.trim() &&
        !prev[0].sourceImageUrl &&
        prev[0].questions.every((q) => !q.question_text.trim());

      if (canReplaceBlankFirst) {
        const first = prev[0];
        return [
          {
            ...first,
            paragraph_id: 1,
            questions: Array.from({ length: questionCount }, (_, idx) => ({
              id: `pq-${baseTime}-${idx + 1}`,
              question_text: '',
              marks: 2,
              model_answer: '',
              bookName: first.bookName || activeFilterDefaultBook,
            })),
          },
        ];
      }

      return renumberParagraphs([
        ...prev,
        {
          id: `para-q-${baseTime}-${prev.length + 1}`,
          paragraph_id: prev.length + 1,
          title: `القسم (${prev.length + 1})`,
          bookName: activeFilterDefaultBook,
          extracted_text: '',
          direction: 'auto',
          questions: Array.from({ length: questionCount }, (_, idx) => ({
            id: `pq-${baseTime}-${idx + 1}`,
            question_text: '',
            marks: 2,
            model_answer: '',
            bookName: activeFilterDefaultBook,
          })),
        },
      ]);
    });
    setStatus({
      type: 'success',
      text: replaceBlankFirst
        ? 'تم فتح خانات كتابة الأسئلة مباشرة بدون الحاجة لتصوير أو استيراد أي صورة.'
        : 'تمت إضافة قسم جديد اختياري. يمكنك كتابة الأسئلة أو تصوير فقرة داخله.',
    });
  };

  const updateParagraph = (
    paraId: string,
    patch: Partial<ExamParagraphData>
  ) => {
    setParagraphs((prev) =>
      prev.map((p) => (p.id === paraId ? { ...p, ...patch } : p))
    );
  };

  const removeParagraph = (paraId: string) => {
    setParagraphs((prev) => {
      const remaining = prev.filter((p) => p.id !== paraId);
      if (remaining.length === 0) {
        const now = Date.now();
        return [
          {
            id: `para-${now}-1`,
            paragraph_id: 1,
            title: 'القسم الأول',
            bookName: activeFilterDefaultBook,
            extracted_text: '',
            direction: 'auto',
            questions: [
              {
                id: `pq-${now}-1`,
                question_text: '',
                marks: 2,
                model_answer: '',
                bookName: activeFilterDefaultBook,
              },
            ],
          },
        ];
      }
      return renumberParagraphs(remaining);
    });
  };

  const addQuestionToParagraph = (paraId: string, count = 1) => {
    const baseTime = Date.now();
    setParagraphs((prev) =>
      prev.map((p) =>
        p.id === paraId
          ? {
              ...p,
              questions: [
                ...p.questions,
                ...Array.from({ length: count }, (_, idx) => ({
                  id: `pq-${baseTime}-${p.questions.length + idx + 1}`,
                  question_text: '',
                  marks: 2,
                  model_answer: '',
                  bookName: p.bookName || activeFilterDefaultBook,
                })),
              ],
            }
          : p
      )
    );
  };

  const updateQuestion = (
    paraId: string,
    qId: string,
    patch: Partial<ExamParagraphQuestionData>
  ) => {
    setParagraphs((prev) =>
      prev.map((p) =>
        p.id === paraId
          ? {
              ...p,
              questions: p.questions.map((q) =>
                q.id === qId ? { ...q, ...patch } : q
              ),
            }
          : p
      )
    );
  };

  const removeQuestion = (paraId: string, qId: string) => {
    setParagraphs((prev) =>
      prev.map((p) =>
        p.id === paraId
          ? {
              ...p,
              questions: p.questions.filter((q) => q.id !== qId),
            }
          : p
      )
    );
  };

  const handleSortParagraphsByBook = () => {
    if (activeBookNames.length === 0) return;
    const orderMap = new Map<string, number>();
    activeBookNames.forEach((b, i) => orderMap.set(b, i));

    setParagraphs((prev) => {
      const sorted = prev
        .map((p) => {
          const sortedQs = [...p.questions].sort((qa, qb) => {
            const ba = (qa.bookName || p.bookName || '').trim();
            const bb = (qb.bookName || p.bookName || '').trim();
            const ia = ba && orderMap.has(ba) ? orderMap.get(ba)! : 999;
            const ib = bb && orderMap.has(bb) ? orderMap.get(bb)! : 999;
            return ia - ib;
          });
          return { ...p, questions: sortedQs };
        })
        .sort((pa, pb) => {
          const ba = (
            pa.bookName ||
            pa.questions[0]?.bookName ||
            ''
          ).trim();
          const bb = (
            pb.bookName ||
            pb.questions[0]?.bookName ||
            ''
          ).trim();
          const ia = ba && orderMap.has(ba) ? orderMap.get(ba)! : 999;
          const ib = bb && orderMap.has(bb) ? orderMap.get(bb)! : 999;
          if (ia !== ib) return ia - ib;
          return pa.paragraph_id - pb.paragraph_id;
        });
      return renumberParagraphs(sorted);
    });
    setStatus({
      type: 'success',
      text: 'تم ترتيب وتجميع الفقرات والأسئلة حسب ترتيب الكتب بنجاح.',
    });
  };

  // Live auto-computed total marks across written questions only
  const totalMarks = paragraphs.reduce(
    (sum, p) =>
      sum +
      p.questions
        .filter((q) => q.question_text.trim().length > 0)
        .reduce((qs, q) => qs + Number(q.marks || 0), 0),
    0
  );

  const totalQuestionsCount = paragraphs.reduce(
    (sum, p) => sum + p.questions.filter((q) => q.question_text.trim()).length,
    0
  );

  const examDoc: ExamDocumentData = {
    exam_header: {
      school_name: schoolName,
      subject: effectiveSubject,
      grade,
      exam_title: examTitle,
      exam_date: examDate,
      duration,
      total_marks: totalMarks,
    },
    paragraphs,
  };

  const handleUpdateHeader = (patch: Partial<ExamHeaderData>) => {
    if (patch.school_name !== undefined) setSchoolName(patch.school_name);
    if (patch.subject !== undefined && !lockedSubject) setSubject(patch.subject);
    if (patch.grade !== undefined) setGrade(patch.grade);
    if (patch.exam_title !== undefined) setExamTitle(patch.exam_title);
    if (patch.exam_date !== undefined) setExamDate(patch.exam_date);
    if (patch.duration !== undefined) setDuration(patch.duration);
  };

  const handleSaveRubricToStore = async (stayInBuilder = true) => {
    if (!onSaveAsRubric || paragraphs.length === 0) return;
    const assembledQuestions: RubricQuestion[] = [];
    paragraphs.forEach((p, secIdx) => {
      const meaningfulQs = p.questions.filter(
        (q) =>
          q.question_text.trim().length > 0 ||
          (q.model_answer || '').trim().length > 0
      );

      if (meaningfulQs.length > 0) {
        meaningfulQs.forEach((q, qIdx) => {
          const cleanTitle =
            q.question_text.trim() ||
            p.title?.trim() ||
            `السؤال ${assembledQuestions.length + 1}`;
          const qBook = (q.bookName || p.bookName || '').trim();
          assembledQuestions.push({
            id: `q-a4-${Date.now()}-${secIdx}-${qIdx}`,
            order: assembledQuestions.length + 1,
            title: cleanTitle,
            category: 'essay',
            maxMarks: Math.max(0.5, Number(q.marks) || 2),
            modelAnswer:
              (q.model_answer || '').trim() ||
              (p.extracted_text.trim()
                ? `بناءً على الفقرة (${p.paragraph_id}): ${p.extracted_text.slice(0, 240)}`
                : cleanTitle),
            gradingNotes: p.extracted_text.trim()
              ? `من نص الفقرة: ${p.title || p.paragraph_id}`
              : 'سؤال تحريري مباشر',
            ...(qBook ? { bookName: qBook } : {}),
            ...(p.title?.trim() ? { passageTitle: p.title.trim() } : {}),
            ...(p.extracted_text.trim()
              ? { passageText: p.extracted_text.trim() }
              : {}),
          });
        });
      } else if (p.extracted_text.trim().length > 0) {
        const qBook = (p.bookName || '').trim();
        const fallbackMarks = Math.max(0.5, Number(p.questions[0]?.marks) || 5);
        assembledQuestions.push({
          id: `q-a4-${Date.now()}-${secIdx}-0`,
          order: assembledQuestions.length + 1,
          title: p.title?.trim() || `أسئلة الفقرة ${p.paragraph_id}`,
          category: 'essay',
          maxMarks: fallbackMarks,
          modelAnswer: p.extracted_text.trim(),
          gradingNotes: `من نص الفقرة: ${p.title || p.paragraph_id}`,
          ...(qBook ? { bookName: qBook } : {}),
          ...(p.title?.trim() ? { passageTitle: p.title.trim() } : {}),
          passageText: p.extracted_text.trim(),
        });
      }
    });

    if (assembledQuestions.length === 0) {
      setStatus({
        type: 'error',
        text: 'يرجى كتابة نص سؤال واحد أو إجابة نموذجية واحدة على الأقل قبل حفظ السلم.',
      });
      return;
    }

    setIsSavingRubric(true);
    setStatus(null);
    try {
      const now = new Date().toISOString();
      const existingCustom =
        editingRubricId && !editingRubricId.startsWith('preset-')
          ? savedRubrics.find((r) => r.id === editingRubricId)
          : undefined;
      const targetId = existingCustom
        ? existingCustom.id
        : `rubric-a4-${Date.now()}`;
      const cleanBooks = activeBookNames.slice(0, 10);

      const rubric: Rubric = {
        id: targetId,
        title:
          examTitle.trim() ||
          `${effectiveSubject} (${grade})${cleanBooks.length > 0 ? ` — ${cleanBooks.join(' و')}` : ''}`,
        gradeLevel: grade,
        ...(section.trim() ? { section: section.trim() } : {}),
        ...(examDate.trim() ? { examDate: examDate.trim() } : {}),
        subject: effectiveSubject,
        ...(cleanBooks.length > 0 ? { books: cleanBooks } : {}),
        totalMarks: assembledQuestions.reduce((s, q) => s + q.maxMarks, 0),
        passPercentage: existingCustom?.passPercentage ?? 40,
        createdAt: existingCustom?.createdAt || now,
        updatedAt: now,
        questions: assembledQuestions,
      };

      await onSaveAsRubric(rubric, { stayInBuilder });
      setEditingRubricId(rubric.id);
      onSelectRubric?.(rubric.id);
      setStatus({
        type: 'success',
        text: `تم حفظ السلم «${rubric.title}» (${rubric.questions.length} أسئلة · ${rubric.totalMarks} علامة). يمكنك الآن إنشاء سلم آخر أو الانتقال إلى صفحة التصحيح.`,
      });
    } finally {
      setIsSavingRubric(false);
    }
  };

  // Book filtering helpers
  const allQuestionsFlat = paragraphs.flatMap((p) =>
    p.questions.map((q) => ({
      paraBook: (p.bookName || '').trim(),
      qBook: (q.bookName || p.bookName || '').trim(),
      marks: Number(q.marks || 0),
      hasText: q.question_text.trim().length > 0,
    }))
  );
  const hasUnassignedQuestions = allQuestionsFlat.some((x) => !x.qBook);

  const visibleParagraphs = paragraphs.filter((para) => {
    if (bookFilter === 'ALL') return true;
    const paraBook = (para.bookName || '').trim();
    if (bookFilter === '__NONE__') {
      return !paraBook || para.questions.some((q) => !(q.bookName || para.bookName || '').trim());
    }
    return (
      paraBook === bookFilter ||
      para.questions.some((q) => (q.bookName || para.bookName || '').trim() === bookFilter)
    );
  });

  const subjectSuggestions = SUBJECT_BOOK_SUGGESTIONS[effectiveSubject] || [
    'الجبر',
    'الهندسة',
  ];

  // Saved rubrics list strictly for the logged-in teacher & subject (no demo presets)
  const canDeleteCurrent =
    Boolean(onDeleteRubric) &&
    Boolean(editingRubricId) &&
    !editingRubricId!.startsWith('preset-') &&
    customOnlyRubrics.length > 0;

  return (
    <div className="space-y-5">
      {/* Sub-navigation between Step 1 (Editor) and Step 2 (Final Exam Preview & Export) */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-2 gap-1.5 print:hidden">
        <button
          type="button"
          onClick={() => setViewMode('editor')}
          className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 ${
            viewMode === 'editor'
              ? 'bg-emerald-700 text-white'
              : 'text-slate-700 hover:bg-slate-50'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span>1. إعداد الأسئلة والكتب ({paragraphs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('preview')}
          className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 ${
            viewMode === 'preview'
              ? 'bg-emerald-700 text-white'
              : 'text-emerald-900 bg-emerald-50 hover:bg-emerald-100'
          }`}
        >
          <Eye className="w-4 h-4 shrink-0" />
          <span>2. معاينة السلم والطباعة A4 ({totalMarks} علامة)</span>
        </button>
      </div>

      {viewMode === 'preview' ? (
        <ExamPreviewScreen
          examDoc={examDoc}
          profile={profile}
          onUpdateHeader={handleUpdateHeader}
          onBackToEditor={() => setViewMode('editor')}
          onAddFromCamera={() => {
            setViewMode('editor');
            setIsCameraOpen(true);
          }}
          onAddFromGallery={() => {
            setViewMode('editor');
            setTimeout(() => fileInputRef.current?.click(), 50);
          }}
          onAddManualParagraph={() => {
            addEmptyParagraph();
            setViewMode('editor');
          }}
          onConvertToRubric={
            onSaveAsRubric ? () => handleSaveRubricToStore(false) : undefined
          }
        />
      ) : (
        <>
          {/* Top Saved Rubrics & Quick Save Strip */}
          <section className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
              <span className="text-xs font-bold text-emerald-950 shrink-0">
                السلالم المحفوظة ({customOnlyRubrics.length}):
              </span>
              {customOnlyRubrics.length > 0 ? (
                <select
                  value={editingRubricId || ''}
                  onChange={(e) => {
                    const found = customOnlyRubrics.find(
                      (r) => r.id === e.target.value
                    );
                    if (found) loadRubricIntoEditor(found);
                  }}
                  aria-label="السلالم المحفوظة"
                  className="flex-1 min-w-[180px] max-w-md px-2.5 py-1.5 text-xs font-semibold bg-white border border-emerald-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-700"
                >
                  {!editingRubricId && (
                    <option value="">سلم جديد (غير محفوظ بعد)</option>
                  )}
                  {customOnlyRubrics.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} ({r.questions.length} أسئلة · {r.totalMarks} علامة)
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs text-emerald-900/85">
                  أدخل الأسئلة والدرجات ثم اضغط «حفظ وإضافة للتصحيح» ليظهر السلم تلقائياً في صفحة التصحيح.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onSaveAsRubric && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleSaveRubricToStore(false)}
                    disabled={isSavingRubric}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg transition-colors"
                  >
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isSavingRubric ? 'جارٍ الحفظ...' : 'حفظ وإضافة للتصحيح'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveRubricToStore(true)}
                    disabled={isSavingRubric}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-900 bg-white hover:bg-emerald-50 border border-emerald-300 rounded-lg transition-colors"
                  >
                    <span>حفظ فقط</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleStartNewRubric}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>+ جديد</span>
              </button>
            </div>
          </section>

          {/* Header Metadata + Multi-Book Inputs + Capture Controls */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-7 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-emerald-700 shrink-0" />
                  <span>إعداد سلم التصحيح وأسماء الكتب</span>
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  أدخل عنوان السلم وأسماء الكتب (إذا كانت المادة تتضمن أكثر من كتاب مثل الجبر والهندسة)، ثم اكتب الأسئلة يدوياً أو صوّرها وافرزها حسب الكتاب، واحفظ السلم لاستخدامه في صفحة التصحيح.
                </p>
              </div>
            </div>

            {/* Official Syrian Rubric Header Preview Bar */}
            <div className="rounded-xl border border-emerald-200 bg-slate-50/90 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="border-r-4 border-emerald-700 pr-3 space-y-0.5">
                <div className="text-xs sm:text-sm font-bold text-slate-900">
                  الجمهورية العربية السورية
                </div>
                <div className="text-xs font-bold text-emerald-800">
                  مديرية التربية
                </div>
                <div className="text-[11px] sm:text-xs text-slate-700 font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
                  <span>{schoolName.trim() || profile?.schoolName || 'المدرسة'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{effectiveSubject}</span>
                  <span aria-hidden="true">·</span>
                  <span>{grade}</span>
                  {section.trim() && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>الشعبة: {section.trim()}</span>
                    </>
                  )}
                  {duration.trim() && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>المدة: {duration.trim()}</span>
                    </>
                  )}
                  {examDate.trim() && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-emerald-900 tabular-nums">
                        التاريخ: {formatExamDateDisplay(examDate)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                <div className="px-3 py-1.5 rounded-lg bg-white border border-emerald-200 text-center tabular-nums">
                  <div className="text-[10px] font-semibold text-emerald-800">
                    عنوان السلم
                  </div>
                  <div className="text-xs font-bold text-slate-900 max-w-[180px] truncate">
                    {examTitle.trim() || `سلم ${effectiveSubject}`}
                  </div>
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-center tabular-nums">
                  <div className="text-[10px] text-emerald-100">المجموع</div>
                  <div className="text-sm font-bold leading-tight">
                    {totalMarks} درجة
                  </div>
                </div>
              </div>
            </div>

            {/* Structured exam_header Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  اسم المدرسة
                </label>
                <input
                  type="text"
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  placeholder="اسم المدرسة..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  الصف (السابع – البكالوريا)
                </label>
                <select
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                >
                  {SYRIAN_GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  الشعبة (اختياري)
                </label>
                <input
                  type="text"
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  placeholder="مثال: الأولى / أ..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-xs font-medium text-slate-600 mb-1">
                  <span>المادة الدراسية</span>
                  {lockedSubject && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800">
                      <Lock className="w-3 h-3" />
                      <span>مقفلة</span>
                    </span>
                  )}
                </label>
                <select
                  value={effectiveSubject}
                  disabled={Boolean(lockedSubject)}
                  onChange={(e) => {
                    if (!lockedSubject) setSubject(e.target.value);
                  }}
                  className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none ${
                    lockedSubject
                      ? 'bg-slate-100 border-slate-200 text-slate-700 font-semibold cursor-not-allowed'
                      : 'bg-white border-slate-300 focus:border-emerald-700'
                  }`}
                >
                  {SYRIAN_SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 lg:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  اسم / عنوان السلم
                </label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="مثال: سلم امتحان الفصل الأول..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  مدة الامتحان
                </label>
                <input
                  type="text"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="ساعة واحدة..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div className="sm:col-span-1 lg:col-span-2">
                <label
                  htmlFor="builder-exam-date"
                  className="flex items-center justify-between text-xs font-medium text-slate-600 mb-1"
                >
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>تاريخ الامتحان (اختيار من التقويم)</span>
                  </span>
                  {examDate && (
                    <button
                      type="button"
                      onClick={() => setExamDate('')}
                      className="text-[11px] font-semibold text-slate-500 hover:text-red-700 transition-colors"
                    >
                      مسح
                    </button>
                  )}
                </label>
                <input
                  id="builder-exam-date"
                  type="date"
                  dir="ltr"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700 text-right tabular-nums"
                />
              </div>
            </div>

            {/* Multi-Book Name Boxes */}
            <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs sm:text-sm font-bold text-emerald-950 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>أسماء الكتب في المادة (للمواد التي تتضمن أكثر من كتاب)</span>
                  </div>
                  <p className="text-[11px] text-emerald-900/80 mt-0.5">
                    أدخل اسم كل كتاب في مربعه (مثال: المربع الأول «الجبر»، المربع الثاني «الهندسة») لفرز الأسئلة حسب الكتاب.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBookSlots([...subjectSuggestions])}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-emerald-900 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors"
                  >
                    اقتراح كتب ({subjectSuggestions.join(' + ')})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setBookSlots((prev) => (prev.length < 8 ? [...prev, ''] : prev))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>إضافة مربع كتاب آخر</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {bookSlots.map((bookVal, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <div className="flex-1">
                      <label className="block text-[11px] font-semibold text-emerald-900 mb-1">
                        مربع اسم الكتاب ({idx + 1})
                      </label>
                      <input
                        type="text"
                        value={bookVal}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setBookSlots((prev) =>
                            prev.map((item, i) => (i === idx ? nextVal : item))
                          );
                        }}
                        placeholder={
                          idx === 0
                            ? `مثال: ${subjectSuggestions[0] || 'الجبر'}`
                            : idx === 1
                              ? `مثال: ${subjectSuggestions[1] || 'الهندسة'}`
                              : `اسم الكتاب ${idx + 1}...`
                        }
                        className="w-full px-3 py-2 text-sm bg-white border border-emerald-300 rounded-lg focus:outline-none focus:border-emerald-700"
                      />
                    </div>
                    {bookSlots.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setBookSlots((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="mt-5 p-2 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg"
                        aria-label="حذف مربع الكتاب"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />

            {/* Compact 4-Button Capture & Manual Entry Row */}
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setCaptureTarget(null);
                  setIsCameraOpen(true);
                }}
                disabled={isExtracting}
                title="تصوير فقرة أو مسألة"
                className="py-2 px-1.5 sm:py-2.5 sm:px-3 rounded-lg border border-emerald-700 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] sm:text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight disabled:opacity-60 transition-colors"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>تصوير حي</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCaptureTarget(null);
                  fileInputRef.current?.click();
                }}
                disabled={isExtracting}
                title="استيراد صورة من الاستديو"
                className="py-2 px-1.5 sm:py-2.5 sm:px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-[11px] sm:text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight disabled:opacity-60 transition-colors"
              >
                <ImagePlus className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>استيراد صورة</span>
              </button>

              <button
                type="button"
                onClick={addEmptyParagraph}
                disabled={isExtracting}
                title="إضافة فقرة نصية يدوياً"
                className="py-2 px-1.5 sm:py-2.5 sm:px-3 rounded-lg border border-dashed border-emerald-600 bg-emerald-50/60 hover:bg-emerald-100/70 text-emerald-900 text-[11px] sm:text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-colors"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>إضافة فقرة</span>
              </button>

              <button
                type="button"
                onClick={() => addManualQuestionsSection(1, true)}
                disabled={isExtracting}
                title="كتابة أسئلة بدون تصوير"
                className="py-2 px-1.5 sm:py-2.5 sm:px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-950 text-[11px] sm:text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 text-center leading-tight transition-colors"
              >
                <PenLine className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>كتابة أسئلة</span>
              </button>
            </div>

            {isExtracting && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-3 text-sm text-emerald-950">
                <Loader2 className="w-5 h-5 animate-spin text-emerald-700 shrink-0" />
                <span>جارٍ تفريغ النص بدقة من الصورة...</span>
              </div>
            )}

            {status && (
              <div
                className={`p-3.5 rounded-lg border text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  status.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {status.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  )}
                  <span className="leading-relaxed">{status.text}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {status.type === 'success' && onGoToGrading && (
                    <button
                      type="button"
                      onClick={onGoToGrading}
                      className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 rounded-md"
                    >
                      الانتقال للتصحيح بهذا السلم
                    </button>
                  )}
                  {status.type === 'error' &&
                    failedPages.length > 0 &&
                    !isExtracting && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void extractPassageFromImages(
                              failedPages,
                              failedTargetParaId
                            )
                          }
                          className="px-3 py-1.5 text-xs font-semibold bg-red-700 text-white hover:bg-red-800 rounded-md"
                        >
                          إعادة المحاولة
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setParagraphs((prev) => {
                              let usedFirstTarget = false;
                              const nextList = [...prev];
                              failedPages.forEach((fp, idx) => {
                                if (!usedFirstTarget) {
                                  usedFirstTarget = true;
                                  const tIdx =
                                    failedTargetParaId &&
                                    failedTargetParaId !== '__NEW__'
                                      ? nextList.findIndex(
                                          (p) => p.id === failedTargetParaId
                                        )
                                      : failedTargetParaId !== '__NEW__'
                                        ? nextList.findIndex(
                                            (p) =>
                                              !p.extracted_text.trim() &&
                                              !p.sourceImageUrl
                                          )
                                        : -1;
                                  if (tIdx !== -1) {
                                    nextList[tIdx] = {
                                      ...nextList[tIdx],
                                      sourceImageUrl: fp.dataUrl,
                                    };
                                    return;
                                  }
                                }
                                const n = nextList.length + 1;
                                nextList.push({
                                  id: `para-man-${Date.now()}-${idx}`,
                                  paragraph_id: n,
                                  title: `الفقرة ${n}`,
                                  bookName: activeFilterDefaultBook,
                                  extracted_text: '',
                                  sourceImageUrl: fp.dataUrl,
                                  direction: 'auto',
                                  questions: [
                                    {
                                      id: `pq-man-${Date.now()}-${idx}`,
                                      question_text: '',
                                      marks: 2,
                                      model_answer: '',
                                      bookName: activeFilterDefaultBook,
                                    },
                                  ],
                                });
                              });
                              return renumberParagraphs(nextList);
                            });
                            setFailedPages([]);
                            setFailedTargetParaId(null);
                            setStatus({
                              type: 'success',
                              text: 'تمت إضافة الصورة المحددة أدناه لكتابة النص أو تعديله يدوياً ومتابعة إعداد السلم.',
                            });
                          }}
                          className="px-3 py-1.5 text-xs font-semibold bg-white text-red-900 border border-red-300 hover:bg-red-100 rounded-md"
                        >
                          كتابة النص يدوياً أمام الصورة
                        </button>
                      </>
                    )}
                </div>
              </div>
            )}
          </section>

          {/* Book Filter & Sort Bar (فرز الأسئلة حسب الكتاب) */}
          {activeBookNames.length > 0 && paragraphs.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-slate-800 ml-1">
                  فرز الأسئلة حسب الكتاب:
                </span>
                <button
                  type="button"
                  onClick={() => setBookFilter('ALL')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors tabular-nums ${
                    bookFilter === 'ALL'
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  الكل ({allQuestionsFlat.length} سؤال)
                </button>
                {activeBookNames.map((bk) => {
                  const matching = allQuestionsFlat.filter((x) => x.qBook === bk);
                  const bkMarks = matching.reduce((s, x) => s + x.marks, 0);
                  return (
                    <button
                      key={bk}
                      type="button"
                      onClick={() => setBookFilter(bk)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors tabular-nums ${
                        bookFilter === bk
                          ? 'bg-emerald-700 border-emerald-700 text-white'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                      }`}
                    >
                      {bk} ({matching.length} · {bkMarks} علامة)
                    </button>
                  );
                })}
                {hasUnassignedQuestions && (
                  <button
                    type="button"
                    onClick={() => setBookFilter('__NONE__')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                      bookFilter === '__NONE__'
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    غير مصنف
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleSortParagraphsByBook}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>ترتيب وتجميع الأسئلة حسب الكتاب</span>
              </button>
            </section>
          )}

          {/* Extracted Paragraphs + Teacher Questions */}
          {visibleParagraphs.map((para) => {
            const visibleQs = para.questions.filter((q) => {
              if (bookFilter === 'ALL') return true;
              const effBook = (q.bookName || para.bookName || '').trim();
              if (bookFilter === '__NONE__') return !effBook;
              return effBook === bookFilter;
            });
            const qsToRender = visibleQs.length > 0 ? visibleQs : para.questions;

            return (
              <section
                key={para.id}
                className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                    <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold shrink-0 tabular-nums">
                      فقرة {para.paragraph_id}
                    </span>
                    <input
                      type="text"
                      dir="auto"
                      value={para.title || ''}
                      onChange={(e) =>
                        updateParagraph(para.id, { title: e.target.value })
                      }
                      placeholder="عنوان الفقرة أو القسم..."
                      className="w-full min-w-0 px-3 py-1.5 text-sm font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-700"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeBookNames.length > 0 && (
                      <select
                        value={(para.bookName || '').trim()}
                        onChange={(e) => {
                          const chosen = e.target.value || undefined;
                          setParagraphs((prev) =>
                            prev.map((p) =>
                              p.id === para.id
                                ? {
                                    ...p,
                                    bookName: chosen,
                                    questions: p.questions.map((q) => ({
                                      ...q,
                                      bookName: chosen,
                                    })),
                                  }
                                : p
                            )
                          );
                        }}
                        aria-label="الكتاب التابع له هذا القسم"
                        className="px-2.5 py-1.5 text-xs font-semibold bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-lg focus:outline-none focus:border-emerald-700"
                      >
                        <option value="">عام (كل الكتب)</option>
                        {activeBookNames.map((bk) => (
                          <option key={bk} value={bk}>
                            كتاب: {bk}
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="flex items-center gap-0.5 bg-slate-50 border border-slate-200 rounded-lg p-0.5 text-[11px]">
                      {(
                        [
                          { id: 'auto', label: 'تلقائي' },
                          { id: 'rtl', label: 'عربي' },
                          { id: 'ltr', label: 'إنكليزي/علمي' },
                        ] as const
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() =>
                            updateParagraph(para.id, { direction: d.id })
                          }
                          className={`px-2 py-1 rounded-md font-medium ${
                            para.direction === d.id
                              ? 'bg-emerald-700 text-white'
                              : 'text-slate-600'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeParagraph(para.id)}
                      className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg"
                      title="حذف الفقرة"
                      aria-label="حذف الفقرة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                  {para.sourceImageUrl && (
                    <div className="md:col-span-3 rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-2">
                      <img
                        src={para.sourceImageUrl}
                        alt={`صورة الفقرة ${para.paragraph_id}`}
                        className="w-full max-h-48 object-contain rounded bg-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCropSession({
                            dataUrl: para.sourceImageUrl!,
                            replaceParaId: para.id,
                            isRecrop: true,
                          })
                        }
                        className="w-full py-1.5 px-2 text-[11px] font-semibold text-emerald-800 bg-white hover:bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-center gap-1"
                      >
                        <Crop className="w-3 h-3 shrink-0" />
                        <span>تحديد وقص الفقرة فقط</span>
                      </button>
                    </div>
                  )}

                  <div
                    className={
                      para.sourceImageUrl ? 'md:col-span-9' : 'md:col-span-12'
                    }
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-medium text-slate-600">
                        نص الفقرة ({para.paragraph_id}) (اختياري — اتركه فارغاً للأسئلة المباشرة بدون نص):
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isExtracting}
                          onClick={() => {
                            setCaptureTarget(para.id);
                            setIsCameraOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md disabled:opacity-50"
                        >
                          <Camera className="w-3 h-3 shrink-0" />
                          <span>تصوير نص للفقرة ({para.paragraph_id})</span>
                        </button>
                        <button
                          type="button"
                          disabled={isExtracting}
                          onClick={() => {
                            setCaptureTarget(para.id);
                            fileInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md disabled:opacity-50"
                        >
                          <ImagePlus className="w-3 h-3 text-emerald-700 shrink-0" />
                          <span>استيراد صورة للفقرة ({para.paragraph_id})</span>
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={para.extracted_text ? 5 : 2}
                      dir={para.direction === 'ltr' ? 'ltr' : 'rtl'}
                      value={para.extracted_text}
                      onChange={(e) =>
                        updateParagraph(para.id, {
                          extracted_text: e.target.value,
                        })
                      }
                      placeholder="اكتب نص الفقرة يدوياً هنا أو صوّرها/استوردها باستخدام الأزرار أعلاه، أو اتركه فارغاً واكتب الأسئلة مباشرة أدناه..."
                      className="w-full p-3.5 text-sm leading-relaxed text-slate-900 bg-slate-50/70 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-emerald-700"
                    />
                  </div>
                </div>

                {/* Questions beneath this paragraph */}
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                      أسئلة السلم في القسم ({para.paragraph_id}) — ({qsToRender.length} أسئلة):
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => addQuestionToParagraph(para.id, 1)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>إضافة سؤال</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => addManualQuestionsSection(1, false)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-white hover:bg-emerald-50 border border-emerald-300 rounded-lg"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                        <span>إضافة قسم</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {qsToRender.map((q, qIdx) => (
                      <div
                        key={q.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <span className="w-7 h-7 rounded-md bg-white border border-slate-200 text-emerald-800 text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                              س{qIdx + 1}
                            </span>
                            <input
                              type="text"
                              dir="auto"
                              value={q.question_text}
                              onChange={(e) =>
                                updateQuestion(para.id, q.id, {
                                  question_text: e.target.value,
                                })
                              }
                              placeholder="اكتب نص السؤال..."
                              className="w-full min-w-0 px-3 py-1.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                            {activeBookNames.length > 0 &&
                              (!(para.bookName || '').trim() ||
                                ((q.bookName || '').trim() !== '' &&
                                  (q.bookName || '').trim() !==
                                    (para.bookName || '').trim())) && (
                                <select
                                  value={(q.bookName || para.bookName || '').trim()}
                                  onChange={(e) =>
                                    updateQuestion(para.id, q.id, {
                                      bookName: e.target.value || undefined,
                                    })
                                  }
                                  aria-label="كتاب السؤال"
                                  className="h-8 px-2 text-xs font-semibold bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-md"
                                >
                                  <option value="">عام</option>
                                  {activeBookNames.map((bk) => (
                                    <option key={bk} value={bk}>
                                      {bk}
                                    </option>
                                  ))}
                                </select>
                              )}

                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(para.id, q.id, {
                                  marks:
                                    clampScore(Number(q.marks) - 0.5, 500) || 0.5,
                                })
                              }
                              className="w-7 h-8 bg-white border border-slate-200 hover:bg-slate-100 rounded-md text-sm font-semibold"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min={0.5}
                              max={500}
                              step={0.5}
                              value={q.marks}
                              onChange={(e) =>
                                updateQuestion(para.id, q.id, {
                                  marks: Math.max(
                                    0.5,
                                    Number(e.target.value) || 0.5
                                  ),
                                })
                              }
                              className="w-16 h-8 text-center text-sm font-bold text-emerald-900 bg-white border border-slate-300 rounded-md tabular-nums"
                              aria-label="علامة السؤال"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(para.id, q.id, {
                                  marks: Math.min(500, Number(q.marks) + 0.5),
                                })
                              }
                              className="w-7 h-8 bg-white border border-slate-200 hover:bg-slate-100 rounded-md text-sm font-semibold"
                            >
                              +
                            </button>
                            <span className="text-xs text-slate-500">علامة</span>

                            {para.questions.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeQuestion(para.id, q.id)}
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded-md"
                                aria-label="حذف السؤال"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        <input
                          type="text"
                          dir="auto"
                          value={q.model_answer || ''}
                          onChange={(e) =>
                            updateQuestion(para.id, q.id, {
                              model_answer: e.target.value,
                            })
                          }
                          placeholder="الإجابة النموذجية المعتمدة في السلم (اختياري)..."
                          className="w-full px-3 py-1.5 text-xs text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-700"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            );
          })}

          {/* Bottom Save Rubric, Preview, New & Delete Actions */}
          {paragraphs.length > 0 && (
            <section className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs sm:text-sm text-emerald-950 tabular-nums">
                <div className="font-bold">
                  ملخص السلم الحالي: {examTitle || effectiveSubject}
                </div>
                <div className="text-emerald-900">
                  الأسئلة:{' '}
                  <strong>
                    {totalQuestionsCount ||
                      paragraphs.reduce((s, p) => s + p.questions.length, 0)}
                  </strong>{' '}
                  · مجموع العلامات الكلي: <strong>{totalMarks} علامة</strong>
                  {activeBookNames.length > 0 && (
                    <span> · الكتب: {activeBookNames.join('، ')}</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onSaveAsRubric && (
                  <button
                    type="button"
                    onClick={() => void handleSaveRubricToStore(false)}
                    disabled={isSavingRubric}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-xl transition-colors"
                  >
                    <Save className="w-4 h-4 shrink-0" />
                    <span>
                      {isSavingRubric ? 'جارٍ الحفظ...' : 'حفظ وإضافة للتصحيح'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-emerald-900 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-xl transition-colors"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  <span>معاينة وطباعة A4</span>
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={handleStartNewRubric}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-emerald-900 bg-white hover:bg-emerald-50 border border-emerald-300 rounded-xl transition-colors"
                >
                  <FilePlus2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>+ سلم جديد</span>
                </button>

                {canDeleteCurrent && onDeleteRubric && editingRubricId && (
                  <button
                    type="button"
                    onClick={async () => {
                      const deletedId = editingRubricId;
                      await onDeleteRubric(deletedId);
                      const remaining = customOnlyRubrics.filter(
                        (r) => r.id !== deletedId
                      );
                      if (remaining[0]) {
                        loadRubricIntoEditor(remaining[0]);
                      } else {
                        handleStartNewRubric();
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl transition-colors"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>حذف السلم</span>
                  </button>
                )}
              </div>
            </section>
          )}
        </>
      )}

      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => {
          setCaptureTarget(null);
          setIsCameraOpen(false);
        }}
        title={
          captureTargetParaId && captureTargetParaId !== '__NEW__'
            ? `تصوير نص للفقرة (${
                paragraphs.find((p) => p.id === captureTargetParaId)
                  ?.paragraph_id ?? 1
              })`
            : 'تصوير فقرة أو مسألة وتحديد النص فقط'
        }
        onCapture={async (captured) => {
          const currentTarget = captureTargetParaIdRef.current;
          setCaptureTarget(null);
          setIsCameraOpen(false);
          const page: ExamPageImage = {
            id: `bk-cam-${Date.now()}`,
            dataUrl: captured.dataUrl,
            mimeType: captured.mimeType,
            base64: captured.base64,
            rotation: 0,
          };
          await extractPassageFromImages([page], currentTarget);
        }}
      />

      <ImageCropModal
        isOpen={cropSession !== null}
        sourceDataUrl={cropSession?.dataUrl || null}
        title={
          cropSession?.replaceParaId
            ? `تحديد النص المراد استخراجه للفقرة (${
                paragraphs.find((p) => p.id === cropSession.replaceParaId)
                  ?.paragraph_id ?? 1
              })`
            : 'تحديد النص المراد استخراجه فقط'
        }
        onClose={() => {
          setCaptureTarget(null);
          setCropSession(null);
        }}
        onConfirm={async (cropped) => {
          const replaceParaId = cropSession?.replaceParaId;
          const isRecrop = cropSession?.isRecrop;
          const pendingTarget = captureTargetParaIdRef.current;
          setCaptureTarget(null);
          setCropSession(null);

          if (replaceParaId && isRecrop) {
            setIsExtracting(true);
            setStatus(null);
            try {
              const res = await fetch('/api/extract-book-passage', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  subject: effectiveSubject,
                  gradeLevel: grade,
                  image: {
                    mimeType: cropped.mimeType,
                    base64: cropped.base64,
                  },
                }),
              });
              const data = await safeReadApiJson<{
                extracted_text?: string;
                passage: {
                  title?: string;
                  bodyText?: string;
                  isArabic?: boolean;
                };
              }>(res);
              const nextTitle = (data.passage.title || '').trim() || undefined;
              const nextBody = (
                data.passage.bodyText ||
                data.extracted_text ||
                ''
              ).trim();
              const nextIsAr = data.passage.isArabic !== false;

              updateParagraph(replaceParaId, {
                sourceImageUrl: cropped.dataUrl,
                title: nextTitle,
                extracted_text: nextBody,
                direction: nextIsAr ? 'rtl' : 'ltr',
              });
              setStatus({
                type: 'success',
                text: 'تم قص النص وإعادة تفريغه بنجاح.',
              });
            } catch (err) {
              setStatus({
                type: 'error',
                text:
                  err instanceof Error
                    ? err.message
                    : 'تعذر استخراج النص بعد القص.',
              });
            } finally {
              setIsExtracting(false);
            }
          } else {
            const page: ExamPageImage = {
              id: `bk-crop-${Date.now()}`,
              dataUrl: cropped.dataUrl,
              mimeType: cropped.mimeType,
              base64: cropped.base64,
              rotation: 0,
            };
            await extractPassageFromImages(
              [page],
              replaceParaId ?? pendingTarget
            );
          }
        }}
      />
    </div>
  );
};
