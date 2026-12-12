import React, { useState } from 'react';
import {
  ArrowRight,
  Download,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Briefcase,
  Printer,
  Share2,
  CheckCircle2,
  AlertTriangle,
  LayoutGrid,
  School,
  Clock,
  Calendar,
  Award,
  Camera,
  ImagePlus,
  Plus,
} from 'lucide-react';
import type {
  ExamDocumentData,
  ExamHeaderData,
  TeacherProfile,
} from '../types';
import { SYRIAN_GRADE_LEVELS, SYRIAN_SUBJECTS } from '../data/syrianPresets';
import {
  downloadA4ExamImageFile,
  downloadA4ExamPdfFile,
  formatA4ExamAsText,
  formatExamDateDisplay,
  generateA4ExamImageFile,
  generateA4ExamPdfFile,
  getWhatsAppTextShareUrl,
  groupExamSectionsByBook,
  resolveSheetIsRtl,
  shareOrDownloadFile,
  type A4ExamSheetInput,
} from '../utils/rubricExportShare';
import { BidiText } from './BidiText';

interface ExamPreviewScreenProps {
  examDoc: ExamDocumentData;
  profile?: TeacherProfile;
  onUpdateHeader: (patch: Partial<ExamHeaderData>) => void;
  onBackToEditor: () => void;
  onAddFromCamera?: () => void;
  onAddFromGallery?: () => void;
  onAddManualParagraph?: () => void;
  onEnsureSixParagraphs?: () => void;
  onConvertToRubric?: () => Promise<void>;
}

const EXAM_TITLE_PRESETS = [
  'امتحان فصلي',
  'اختبار شهري',
  'مذاكرة صفية',
  'امتحان تجريبي للبكالوريا',
];

const DURATION_PRESETS = ['45 دقيقة', 'ساعة واحدة', 'ساعة ونصف', 'ساعتان'];

export const ExamPreviewScreen: React.FC<ExamPreviewScreenProps> = ({
  examDoc,
  profile,
  onUpdateHeader,
  onBackToEditor,
  onAddFromCamera,
  onAddFromGallery,
  onAddManualParagraph,
  onEnsureSixParagraphs,
  onConvertToRubric,
}) => {
  const [sheetDirection, setSheetDirection] = useState<'auto' | 'rtl' | 'ltr'>(
    'auto'
  );
  const [busyAction, setBusyAction] = useState<
    'pdf' | 'image' | 'share_pdf' | 'share_img' | 'rubric' | null
  >(null);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const { exam_header, paragraphs } = examDoc;

  const sheetInput: A4ExamSheetInput = {
    schoolName: exam_header.school_name,
    examTitle: exam_header.exam_title,
    subject: exam_header.subject,
    gradeLevel: exam_header.grade,
    examDate: exam_header.exam_date,
    duration: exam_header.duration,
    sheetDirection,
    sections: paragraphs.map((p) => ({
      id: p.id,
      paragraphNumber: p.paragraph_id,
      title: p.title || `الفقرة ${p.paragraph_id}`,
      bookName: p.bookName,
      bodyText: p.extracted_text,
      direction: p.direction,
      questions: p.questions
        .filter((q) => q.question_text.trim() || q.marks > 0)
        .map((q, idx) => ({
          id: q.id,
          title: q.question_text.trim() || `السؤال ${idx + 1}`,
          maxMarks: Number(q.marks || 0),
          modelAnswer: q.model_answer,
          bookName: q.bookName || p.bookName,
        })),
    })),
  };

  const bookGroups = groupExamSectionsByBook(sheetInput.sections);
  const sheetIsRtl = resolveSheetIsRtl(sheetInput);
  const formattedText = formatA4ExamAsText(sheetInput, profile);

  const handleExportPdf = async () => {
    setBusyAction('pdf');
    setStatus(null);
    try {
      await downloadA4ExamPdfFile(sheetInput, profile);
      setStatus({
        type: 'success',
        text: 'تم تصدير ورقة الامتحان A4 كملف PDF جاهز للطباعة.',
      });
    } catch {
      setStatus({ type: 'error', text: 'تعذر تصدير ملف PDF.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveImage = async () => {
    setBusyAction('image');
    setStatus(null);
    try {
      await downloadA4ExamImageFile(sheetInput, profile);
      setStatus({
        type: 'success',
        text: 'تم حفظ ورقة الامتحان A4 كصورة PNG في جهازك.',
      });
    } catch {
      setStatus({ type: 'error', text: 'تعذر حفظ ورقة الامتحان كصورة.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareViaWebShare = async (kind: 'pdf' | 'image') => {
    setBusyAction(kind === 'pdf' ? 'share_pdf' : 'share_img');
    setStatus(null);
    try {
      const file =
        kind === 'pdf'
          ? await generateA4ExamPdfFile(sheetInput, profile)
          : (await generateA4ExamImageFile(sheetInput, profile)).file;

      const outcome = await shareOrDownloadFile(
        file,
        `${exam_header.exam_title} - ${exam_header.subject}`
      );
      setStatus({
        type: 'success',
        text:
          outcome === 'shared'
            ? 'اختر تطبيق واتساب أو واتساب الأعمال لإرسال ورقة الامتحان مباشرة.'
            : 'تم تنزيل الملف على جهازك — يمكنك إرفاقه مباشرة في واتساب أو واتساب الأعمال.',
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setStatus({ type: 'error', text: 'تعذر مشاركة ورقة الامتحان.' });
    } finally {
      setBusyAction(null);
    }
  };

  let runningQuestionNum = 0;

  return (
    <div className="space-y-5">
      {/* Top Bar + Quick Add More Paragraphs */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onBackToEditor}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 bg-slate-100 border border-slate-300 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <ArrowRight className="w-4 h-4 shrink-0" />
            <span>تعديل وإضافة أسئلة للفقرات ({paragraphs.length})</span>
          </button>

          <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold text-emerald-900 tabular-nums">
            <Award className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>مجموع العلامات الكلي: {exam_header.total_marks} علامة</span>
          </div>
        </div>

        {(onAddFromCamera || onAddFromGallery || onAddManualParagraph) && (
          <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 ml-1">
              لإكمال الامتحان (حتى 6 فقرات أو أكثر):
            </span>
            {onAddFromCamera && (
              <button
                type="button"
                onClick={onAddFromCamera}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>+ تصوير فقرة ({paragraphs.length + 1})</span>
              </button>
            )}
            {onAddFromGallery && (
              <button
                type="button"
                onClick={onAddFromGallery}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
              >
                <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                <span>+ استيراد صورة فقرة</span>
              </button>
            )}
            {onAddManualParagraph && (
              <button
                type="button"
                onClick={onAddManualParagraph}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                <span>+ فقرة يدوياً</span>
              </button>
            )}
            {onEnsureSixParagraphs && paragraphs.length < 6 && (
              <button
                type="button"
                onClick={onEnsureSixParagraphs}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                <span>تجهيز {6 - paragraphs.length} فقرات متبقية</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Editable Exam Header Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
              معاينة الامتحان النهائي والتصدير (A4)
            </h2>
            <p className="text-xs text-slate-600">
              عدّل بيانات الترويسة أدناه وتأكّد من شكل الورقة قبل التصدير بصيغة PDF أو صورة أو المشاركة عبر واتساب.
            </p>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg p-1 text-xs">
            {(
              [
                { id: 'auto', label: 'اتجاه تلقائي' },
                { id: 'rtl', label: 'عربي (RTL)' },
                { id: 'ltr', label: 'أجنبي (LTR)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSheetDirection(opt.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  sheetDirection === opt.id
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1 flex items-center gap-1">
              <School className="w-3.5 h-3.5 text-emerald-700" />
              <span>اسم المدرسة</span>
            </label>
            <input
              type="text"
              value={exam_header.school_name}
              onChange={(e) => onUpdateHeader({ school_name: e.target.value })}
              placeholder="مثال: ثانوية الباسل للمتفوقين"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              الصف (من السابع إلى البكالوريا)
            </label>
            <select
              value={exam_header.grade}
              onChange={(e) => onUpdateHeader({ grade: e.target.value })}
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
              المادة الدراسية
            </label>
            <select
              value={exam_header.subject}
              onChange={(e) => onUpdateHeader({ subject: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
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
              عنوان الامتحان
            </label>
            <input
              type="text"
              value={exam_header.exam_title}
              onChange={(e) => onUpdateHeader({ exam_title: e.target.value })}
              placeholder="مثال: امتحان فصلي / اختبار شهري"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700 mb-1.5"
            />
            <div className="flex flex-wrap gap-1.5">
              {EXAM_TITLE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onUpdateHeader({ exam_title: preset })}
                  className={`px-2 py-0.5 text-[11px] rounded border transition-colors ${
                    exam_header.exam_title === preset
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-emerald-700" />
              <span>مدة الامتحان</span>
            </label>
            <input
              type="text"
              value={exam_header.duration}
              onChange={(e) => onUpdateHeader({ duration: e.target.value })}
              placeholder="مثال: ساعة واحدة"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700 mb-1.5"
            />
            <div className="flex flex-wrap gap-1.5">
              {DURATION_PRESETS.map((dur) => (
                <button
                  key={dur}
                  type="button"
                  onClick={() => onUpdateHeader({ duration: dur })}
                  className={`px-2 py-0.5 text-[11px] rounded border transition-colors ${
                    exam_header.duration === dur
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {dur}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="preview-exam-date"
              className="flex items-center justify-between text-xs font-medium text-slate-600 mb-1"
            >
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>تاريخ الامتحان</span>
              </span>
              {exam_header.exam_date && (
                <button
                  type="button"
                  onClick={() => onUpdateHeader({ exam_date: '' })}
                  className="text-[11px] font-semibold text-slate-500 hover:text-red-700 transition-colors"
                >
                  مسح
                </button>
              )}
            </label>
            <input
              id="preview-exam-date"
              type="date"
              dir="ltr"
              value={exam_header.exam_date || ''}
              onChange={(e) => onUpdateHeader({ exam_date: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700 text-right tabular-nums"
            />
          </div>
        </div>

        {/* Export & WhatsApp Share Toolbar */}
        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg transition-colors"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>
              {busyAction === 'pdf' ? 'جارٍ التجهيز...' : 'تصدير كملف PDF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveImage()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 disabled:opacity-60 rounded-lg transition-colors"
          >
            <ImageIcon className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{busyAction === 'image' ? 'جارٍ الحفظ...' : 'حفظ كصورة'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShareViaWebShare('pdf')}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 disabled:opacity-60 rounded-lg transition-colors"
          >
            <Share2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              {busyAction === 'share_pdf'
                ? 'جارٍ التحضير...'
                : 'مشاركة عبر واتساب (PDF)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleShareViaWebShare('image')}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-60 rounded-lg transition-colors"
          >
            <FileText className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>مشاركة كصورة للواتساب</span>
          </button>

          <a
            href={getWhatsAppTextShareUrl(formattedText, 'standard')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>واتساب نصي</span>
          </a>

          <a
            href={getWhatsAppTextShareUrl(formattedText, 'business')}
            onClick={() => {
              navigator.clipboard?.writeText(formattedText).catch(() => {});
              setStatus({
                type: 'success',
                text: 'تم فتح واتساب الأعمال ونسخ نص الامتحان للحافظة.',
              });
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors"
          >
            <Briefcase className="w-4 h-4 shrink-0" />
            <span>واتساب الأعمال</span>
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
          >
            <Printer className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>طباعة A4</span>
          </button>

          {onConvertToRubric && (
            <button
              type="button"
              onClick={() => void onConvertToRubric()}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-amber-950 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors"
            >
              <LayoutGrid className="w-4 h-4 text-amber-700 shrink-0" />
              <span>اعتماد كسلم تصحيح</span>
            </button>
          )}
        </div>

        {status && (
          <div
            className={`p-3 rounded-lg border text-xs sm:text-sm flex items-center gap-2 ${
              status.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {status.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <span>{status.text}</span>
          </div>
        )}
      </section>

      {/* WYSIWYG A4 Exam Paper Sheet (also serves as #a4-exam-print-sheet) */}
      <div className="bg-slate-200/70 border border-slate-300 rounded-xl p-3 sm:p-6 overflow-x-auto">
        <article
          id="a4-exam-print-sheet"
          dir={sheetIsRtl ? 'rtl' : 'ltr'}
          className="bg-white text-slate-900 w-full max-w-[794px] min-h-[1040px] mx-auto border border-slate-300 shadow-sm p-6 sm:p-10 space-y-6 print:border-0 print:shadow-none print:p-6"
        >
          {/* Official Exam / Rubric Header */}
          <header className="border-b-2 border-emerald-700 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-2 flex-1">
              <div className="border-r-4 border-emerald-700 pr-3 space-y-0.5">
                <div className="text-sm sm:text-base font-bold text-slate-900">
                  الجمهورية العربية السورية
                </div>
                <div className="text-xs sm:text-sm font-bold text-emerald-800">
                  مديرية التربية
                </div>
                <div className="text-xs sm:text-sm font-semibold text-slate-700 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pt-0.5">
                  <span>
                    {exam_header.school_name.trim() ||
                      profile?.schoolName ||
                      'المدرسة'}
                  </span>
                  {profile?.teacherName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>المدرس: {profile.teacherName}</span>
                    </>
                  )}
                </div>
              </div>

              <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 pt-1">
                {exam_header.exam_title.trim() ||
                  `ورقة امتحان — ${exam_header.subject}`}
              </h1>

              <div className="text-xs sm:text-sm text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  <strong>المادة:</strong> {exam_header.subject}
                </span>
                <span aria-hidden="true">|</span>
                <span>
                  <strong>الصف:</strong> {exam_header.grade}
                </span>
                <span aria-hidden="true">|</span>
                <span>
                  <strong>مدة الامتحان:</strong>{' '}
                  {exam_header.duration.trim() || 'ساعة واحدة'}
                </span>
                <span aria-hidden="true">|</span>
                <span className="tabular-nums">
                  <strong>{sheetIsRtl ? 'التاريخ:' : 'Date:'}</strong>{' '}
                  {formatExamDateDisplay(exam_header.exam_date) || '.... / .... / 202'}
                </span>
              </div>

              <div className="pt-1 text-xs sm:text-sm text-slate-600">
                {sheetIsRtl
                  ? 'اسم الطالب: ........................................    الشعبة: ........    الرقم الامتحاني: ................'
                  : 'Student Name: ....................................   Section: ......   Exam No: ..............'}
              </div>
            </div>

            <div className="shrink-0 border-2 border-emerald-700 bg-emerald-50/70 rounded-xl px-5 py-2.5 text-center self-start">
              <div className="text-[11px] font-semibold text-emerald-900">
                مجموع العلامات
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-emerald-800 tabular-nums leading-tight">
                {exam_header.total_marks}
              </div>
              <div className="text-[11px] font-medium text-emerald-800">
                علامة
              </div>
            </div>
          </header>

          {/* Paragraphs & Questions Grouped by Book */}
          {paragraphs.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 border border-dashed border-slate-300 rounded-xl">
              لم تتم إضافة فقرات بعد. عد لإضافة نص أو فقرة مصورة مع أسئلتها.
            </div>
          ) : (
            <div className="space-y-6">
              {bookGroups.map((group) => (
                <div key={group.bookName || '__general__'} className="space-y-4">
                  {group.bookName && (
                    <div className="rounded-lg bg-emerald-50/90 border border-emerald-200 border-r-4 border-r-emerald-700 px-4 py-2.5">
                      <h2 className="font-display text-base sm:text-lg font-bold text-emerald-950">
                        {group.bookName}
                      </h2>
                    </div>
                  )}

                  {group.entries.map((entry) => (
                    <section
                      key={entry.id}
                      className="space-y-3 break-inside-avoid"
                    >
                      {entry.bodyText.trim() && (
                        <div
                          dir={entry.direction || 'auto'}
                          className="rounded-xl border border-slate-300 bg-slate-50/70 p-4 space-y-1.5"
                        >
                          <div className="text-xs sm:text-sm font-bold text-emerald-800 border-b border-slate-200 pb-1.5">
                            <span>
                              {entry.title?.trim()
                                ? `${entry.paragraphIndex}. ${entry.title}`
                                : sheetIsRtl
                                  ? `النص (${entry.paragraphIndex}):`
                                  : `Passage (${entry.paragraphIndex}):`}
                            </span>
                          </div>
                          <div className="text-sm sm:text-[15px] leading-relaxed text-slate-900">
                            <BidiText
                              text={entry.bodyText}
                              direction={
                                entry.direction === 'ltr'
                                  ? 'ltr'
                                  : sheetIsRtl
                                    ? 'rtl'
                                    : 'auto'
                              }
                              forceRtl={sheetIsRtl && entry.direction !== 'ltr'}
                            />
                          </div>
                        </div>
                      )}

                      {entry.questions.length > 0 && (
                        <div className="space-y-2 px-1">
                          {entry.questions.map((q) => {
                            runningQuestionNum += 1;
                            return (
                              <div
                                key={q.id}
                                dir={sheetIsRtl ? 'rtl' : 'ltr'}
                                className="flex items-start justify-between gap-3 border-b border-slate-200 pb-2 text-sm leading-relaxed"
                              >
                                <div className="font-medium text-slate-900 flex-1">
                                  <span className="font-bold text-emerald-800 ml-1.5 mr-1.5 tabular-nums">
                                    {sheetIsRtl
                                      ? `س${runningQuestionNum}:`
                                      : `${runningQuestionNum}.`}
                                  </span>
                                  <span>
                                    <BidiText
                                      text={
                                        q.title.trim() ||
                                        `السؤال ${runningQuestionNum}`
                                      }
                                      inline
                                      direction={sheetIsRtl ? 'rtl' : 'ltr'}
                                      forceRtl={sheetIsRtl}
                                    />
                                  </span>{' '}
                                  <span
                                    dir="rtl"
                                    className="inline-block font-bold text-emerald-800 tabular-nums"
                                  >
                                    ({q.maxMarks} علامة)
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  ))}

                  {group.bookName && (
                    <div className="pt-1 pb-1" aria-hidden="true">
                      <hr className="border-t-2 border-emerald-700/50" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Paper Footer */}
          <footer className="pt-4 border-t border-dashed border-slate-300 text-center text-sm sm:text-base font-bold text-emerald-900">
            <span>انتهت الأسئلة بالتوفيق للجميع</span>
          </footer>
        </article>
      </div>
    </div>
  );
};
