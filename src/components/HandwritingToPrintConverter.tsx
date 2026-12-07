import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  Type as TypeIcon,
  Copy,
  Check,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Briefcase,
  Loader2,
  Trash2,
  Download,
  Share2,
  LayoutGrid,
  AlertTriangle,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';
import type { ExamPageImage, Rubric, RubricQuestion, TeacherProfile } from '../types';
import {
  processImageFile,
  safeReadApiJson,
} from '../utils/gradingHelpers';
import {
  generatePrintedSheetImageFile,
  generatePrintedSheetPdfFile,
  getWhatsAppTextShareUrl,
  shareOrDownloadFile,
} from '../utils/rubricExportShare';
import { CameraModal } from './CameraModal';
import { ImageCropModal } from './ImageCropPanel';
import { BookExamA4Builder } from './BookExamA4Builder';
import { BidiText } from './BidiText';

export interface PrintedItem {
  number: string;
  text: string;
  isArabic: boolean;
}

interface HandwritingToPrintConverterProps {
  profile?: TeacherProfile;
  sharedSourcePages?: ExamPageImage[];
  initialSubMode?: 'handwriting' | 'book_a4';
  onSubModeChange?: (mode: 'handwriting' | 'book_a4') => void;
  lockedSubject?: string;
  savedRubrics?: Rubric[];
  activeRubricId?: string;
  onSelectRubric?: (id: string) => void;
  onDeleteRubric?: (id: string) => Promise<void>;
  onGoToGrading?: () => void;
  startBlankKey?: number;
  onConvertItemsToRubric?: (title: string, items: PrintedItem[]) => void;
  onSaveBookRubric?: (
    rubric: Rubric,
    options?: { stayInBuilder?: boolean }
  ) => Promise<void>;
}

export const HandwritingToPrintConverter: React.FC<
  HandwritingToPrintConverterProps
> = ({
  profile,
  sharedSourcePages,
  initialSubMode = 'book_a4',
  onSubModeChange,
  lockedSubject,
  savedRubrics,
  activeRubricId,
  onSelectRubric,
  onDeleteRubric,
  onGoToGrading,
  startBlankKey = 0,
  onConvertItemsToRubric,
  onSaveBookRubric,
}) => {
  const [subMode, setSubMode] = useState<'handwriting' | 'book_a4'>(
    initialSubMode
  );
  const [pages, setPages] = useState<ExamPageImage[]>(sharedSourcePages || []);
  const [languageHint, setLanguageHint] = useState<'auto' | 'ar' | 'en' | 'math'>(
    'auto'
  );
  const [title, setTitle] = useState('نص محوّل إلى خط طباعة');
  const [printedText, setPrintedText] = useState('');
  const [items, setItems] = useState<PrintedItem[]>([]);
  const [textDirection, setTextDirection] = useState<'auto' | 'rtl' | 'ltr'>(
    'rtl'
  );
  const [resultViewMode, setResultViewMode] = useState<'formatted' | 'edit'>(
    'formatted'
  );
  const [isConverting, setIsConverting] = useState(false);
  const [busyExport, setBusyExport] = useState<'pdf' | 'image' | null>(null);
  const [copied, setCopied] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [pendingCropUrl, setPendingCropUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoTriggeredRef = useRef(false);

  const runConversion = async (targetPages: ExamPageImage[]) => {
    if (targetPages.length === 0) return;
    setIsConverting(true);
    setStatus(null);
    try {
      const res = await fetch('/api/handwriting-to-print', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          languageHint,
          images: targetPages.map((p) => ({
            mimeType: p.mimeType,
            base64: p.base64,
          })),
        }),
      });
      const data = await safeReadApiJson<{
        result: {
          title?: string;
          detectedLanguage?: 'ar' | 'en' | 'mixed';
          printedText?: string;
          items?: PrintedItem[];
        };
      }>(res);
      const r = data.result;
      setTitle(r.title || 'نص محوّل إلى خط طباعة');
      setPrintedText(r.printedText || '');
      setItems(Array.isArray(r.items) ? r.items : []);
      setTextDirection(r.detectedLanguage === 'en' ? 'ltr' : 'rtl');
      setResultViewMode('formatted');
      setStatus({
        type: 'success',
        text: 'تم استخراج النص من الصورة عبر Gemini بنجاح. يمكنك التعديل والنسخ أو المشاركة عبر واتساب وPDF.',
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'حدث خطأ أثناء تحويل الخط اليدوي.',
      });
    } finally {
      setIsConverting(false);
    }
  };

  useEffect(() => {
    if (
      sharedSourcePages &&
      sharedSourcePages.length > 0 &&
      !autoTriggeredRef.current
    ) {
      autoTriggeredRef.current = true;
      setPages(sharedSourcePages);
      void runConversion(sharedSourcePages);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedSourcePages]);

  const handleFilesSelected = async (fileList: FileList) => {
    const imgFiles = Array.from(fileList).filter((f) =>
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
        setPendingCropUrl(rawDataUrl);
        return;
      }

      const processed = await Promise.all(
        imgFiles.map((f) => processImageFile(f))
      );
      const added: ExamPageImage[] = processed.map((p, idx) => ({
        id: `hw-${Date.now()}-${idx}`,
        dataUrl: p.dataUrl,
        mimeType: p.mimeType,
        base64: p.base64,
        rotation: 0,
      }));
      const next = [...pages, ...added];
      setPages(next);
      await runConversion(next);
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر قراءة الصورة.',
      });
    }
  };

  const handleCopy = async () => {
    if (!printedText.trim()) return;
    try {
      await navigator.clipboard.writeText(printedText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = printedText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setStatus({ type: 'success', text: 'تم نسخ النص المطبوع إلى الحافظة.' });
    setTimeout(() => setCopied(false), 2200);
  };

  const handlePdf = async (mode: 'share' | 'download') => {
    if (!printedText.trim()) return;
    setBusyExport('pdf');
    setStatus(null);
    try {
      const file = await generatePrintedSheetPdfFile(title, printedText, profile);
      if (mode === 'share') {
        const res = await shareOrDownloadFile(file, title);
        setStatus({
          type: 'success',
          text:
            res === 'shared'
              ? 'اختر واتساب العادي أو واتساب الأعمال لإرسال ملف PDF.'
              : 'تم تنزيل ملف PDF — يمكنك إرساله كمرفق عبر واتساب العادي أو الأعمال.',
        });
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setStatus({ type: 'success', text: 'تم حفظ الورقة بصيغة PDF.' });
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setStatus({ type: 'error', text: 'تعذر إنشاء ملف PDF.' });
    } finally {
      setBusyExport(null);
    }
  };

  const handleImage = async (mode: 'share' | 'download') => {
    if (!printedText.trim()) return;
    setBusyExport('image');
    setStatus(null);
    try {
      const { file } = await generatePrintedSheetImageFile(
        title,
        printedText,
        profile
      );
      if (mode === 'share') {
        const res = await shareOrDownloadFile(file, title);
        setStatus({
          type: 'success',
          text:
            res === 'shared'
              ? 'اختر واتساب العادي أو واتساب الأعمال لإرسال الصورة المطبوعة.'
              : 'تم تنزيل الصورة المطبوعة — يمكنك إرسالها عبر واتساب العادي أو الأعمال.',
        });
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setStatus({ type: 'success', text: 'تم حفظ الصورة المطبوعة بنجاح.' });
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setStatus({ type: 'error', text: 'تعذر إنشاء الصورة.' });
    } finally {
      setBusyExport(null);
    }
  };

  const handleSendToRubric = () => {
    if (!onConvertItemsToRubric) return;
    let derivedItems = items;
    if (derivedItems.length === 0 && printedText.trim()) {
      derivedItems = printedText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, i) => ({
          number: String(i + 1),
          text: line,
          isArabic: /[\u0600-\u06FF]/.test(line),
        }));
    }
    if (derivedItems.length === 0) return;
    onConvertItemsToRubric(title, derivedItems);
  };

  // Helper so unused RubricQuestion import check isn't needed
  const _previewCount: number = (items as unknown as RubricQuestion[]).length;
  void _previewCount;

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 py-5 sm:py-7 w-full space-y-5">
      {/* Mode Switcher: Book Paragraph -> A4 Exam vs Handwriting -> Print */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => {
            setSubMode('book_a4');
            onSubModeChange?.('book_a4');
          }}
          className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
            subMode === 'book_a4'
              ? 'bg-emerald-700 text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span>إعداد وحفظ السلم (A4 والكتب)</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubMode('handwriting');
            onSubModeChange?.('handwriting');
          }}
          className={`py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
            subMode === 'handwriting'
              ? 'bg-emerald-700 text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <TypeIcon className="w-4 h-4 shrink-0" />
          <span>تحويل الخط اليدوي لطباعة</span>
        </button>
      </div>

      {subMode === 'book_a4' ? (
        <BookExamA4Builder
          key={startBlankKey ? `blank-${startBlankKey}` : 'builder'}
          profile={profile}
          initialPages={sharedSourcePages}
          defaultSubject={profile?.defaultSubject}
          lockedSubject={lockedSubject}
          savedRubrics={savedRubrics}
          activeRubricId={activeRubricId}
          onSelectRubric={onSelectRubric}
          onDeleteRubric={onDeleteRubric}
          onGoToGrading={onGoToGrading}
          startBlank={Boolean(startBlankKey)}
          onSaveAsRubric={onSaveBookRubric}
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-7 space-y-5">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
            <TypeIcon className="w-5 h-5 text-emerald-700 shrink-0" />
            <span>تحويل الخط اليدوي إلى خط طباعة</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            صوّر أي ورقة مكتوبة بخط اليد (عربي، إنكليزي، فرنسي، أو معادلات واختيارات) ليحوّلها التطبيق فوراً إلى نص مطبوع منظّم قابل للتعديل والنسخ والمشاركة عبر واتساب وPDF وصورة.
          </p>
        </div>

        {/* Language / Script Hint */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { id: 'auto', label: 'تلقائي (مختلط)' },
              { id: 'ar', label: 'خط يد عربي' },
              { id: 'en', label: 'إنكليزي / فرنسي' },
              { id: 'math', label: 'معادلات ورموز' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setLanguageHint(opt.id)}
              className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                languageHint === opt.id
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setIsCameraOpen(true)}
            disabled={isConverting}
            className="p-4 rounded-xl border border-emerald-700 bg-emerald-700 hover:bg-emerald-800 text-white text-sm sm:text-base font-semibold flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors"
          >
            <Camera className="w-5 h-5 shrink-0" />
            <span>التصوير الحي للورقة</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isConverting}
            className="p-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm sm:text-base font-semibold flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors"
          >
            <ImagePlus className="w-5 h-5 text-emerald-700 shrink-0" />
            <span>استيراد صورة من الاستديو</span>
          </button>
        </div>

        {/* Captured Pages */}
        {pages.length > 0 && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 tabular-nums">
                الصور المحددة ({pages.length} صفحة)
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void runConversion(pages)}
                  disabled={isConverting}
                  className="font-semibold text-emerald-800 hover:underline disabled:opacity-50"
                >
                  إعادة التحويل الآن
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPages([]);
                    setPrintedText('');
                    setItems([]);
                    setStatus(null);
                  }}
                  className="text-red-700 hover:underline inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>مسح</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {pages.map((p, i) => (
                <div
                  key={p.id}
                  className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                >
                  <img
                    src={p.dataUrl}
                    alt={`صفحة ${i + 1}`}
                    className="w-full h-32 object-contain bg-white"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {isConverting && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-3 text-sm text-emerald-950">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-700 shrink-0" />
            <span>جارٍ قراءة الخط اليدوي بدقة وتحويله إلى خط طباعة منظّم...</span>
          </div>
        )}

        {status && (
          <div
            className={`p-3.5 rounded-lg border text-xs sm:text-sm flex items-center gap-2.5 ${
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

        {/* Converted Printed Text Sheet */}
        {printedText && !isConverting && (
          <div className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <input
                type="text"
                dir="rtl"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="عنوان الورقة المطبوعة"
                className="font-display text-sm sm:text-base font-bold text-slate-900 bg-transparent border-b border-transparent focus:border-emerald-700 focus:outline-none min-w-[180px] flex-1"
              />

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 text-[11px] bg-white border border-slate-200 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setResultViewMode('formatted')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      resultViewMode === 'formatted'
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    عرض منسّق
                  </button>
                  <button
                    type="button"
                    onClick={() => setResultViewMode('edit')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      resultViewMode === 'edit'
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    تعديل النص
                  </button>
                </div>

                <div className="flex items-center gap-1 text-[11px] bg-white border border-slate-200 rounded-lg p-0.5">
                  {(
                    [
                      { id: 'rtl', label: 'يمين ← يسار' },
                      { id: 'auto', label: 'تلقائي' },
                      { id: 'ltr', label: 'يسار → يمين' },
                    ] as const
                  ).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setTextDirection(d.id)}
                      className={`px-2 py-1 rounded-md font-medium transition-colors ${
                        textDirection === d.id
                          ? 'bg-emerald-700 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-4 space-y-4">
              {resultViewMode === 'formatted' ? (
                <div
                  dir={textDirection === 'ltr' ? 'ltr' : 'rtl'}
                  className="w-full min-h-[240px] p-4 sm:p-5 text-sm sm:text-base leading-relaxed font-sans text-slate-900 bg-slate-50/50 border border-slate-200 rounded-xl"
                >
                  <BidiText
                    text={printedText}
                    direction={textDirection}
                    forceRtl={textDirection === 'rtl'}
                  />
                </div>
              ) : (
                <textarea
                  rows={12}
                  dir={textDirection}
                  value={printedText}
                  onChange={(e) => setPrintedText(e.target.value)}
                  className="w-full p-4 text-sm sm:text-base leading-relaxed font-sans text-slate-900 bg-slate-50/50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-emerald-700"
                />
              )}

              {/* Export & WhatsApp Actions */}
              <div className="pt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                      <span>نسخ النص المطبوع</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handlePdf('share')}
                  disabled={busyExport !== null}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                  <span>مشاركة PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handlePdf('download')}
                  disabled={busyExport !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
                >
                  <Download className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                  <span>تنزيل PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleImage('share')}
                  disabled={busyExport !== null}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                >
                  <ImageIcon className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                  <span>مشاركة صورة</span>
                </button>

                <a
                  href={getWhatsAppTextShareUrl(printedText, 'standard')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>واتساب</span>
                </a>

                <a
                  href={getWhatsAppTextShareUrl(printedText, 'business')}
                  onClick={() => {
                    navigator.clipboard?.writeText(printedText).catch(() => {});
                    setStatus({
                      type: 'success',
                      text: 'تم فتح واتساب الأعمال ونسخ النص المطبوع للحافظة.',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors"
                >
                  <Briefcase className="w-3.5 h-3.5 shrink-0" />
                  <span>واتساب الأعمال</span>
                </a>

                {typeof navigator !== 'undefined' && 'share' in navigator && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.share({ title, text: printedText });
                      } catch {
                        // Cancelled
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                    <span>مشاركة</span>
                  </button>
                )}

                {onConvertItemsToRubric && (
                  <button
                    type="button"
                    onClick={handleSendToRubric}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-950 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                    <span>تحويل البنود إلى مربعات سلم التصحيح</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        </section>
      )}

      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="تصوير الخط اليدوي وتحديد النص"
        onCapture={async (captured) => {
          setIsCameraOpen(false);
          const added: ExamPageImage = {
            id: `hw-cam-${Date.now()}`,
            dataUrl: captured.dataUrl,
            mimeType: captured.mimeType,
            base64: captured.base64,
            rotation: 0,
          };
          const next = [...pages, added];
          setPages(next);
          await runConversion(next);
        }}
      />

      <ImageCropModal
        isOpen={pendingCropUrl !== null}
        sourceDataUrl={pendingCropUrl}
        title="تحديد النص المكتوب بخط اليد فقط"
        onClose={() => setPendingCropUrl(null)}
        onConfirm={async (cropped) => {
          setPendingCropUrl(null);
          const added: ExamPageImage = {
            id: `hw-crop-${Date.now()}`,
            dataUrl: cropped.dataUrl,
            mimeType: cropped.mimeType,
            base64: cropped.base64,
            rotation: 0,
          };
          const next = [...pages, added];
          setPages(next);
          await runConversion(next);
        }}
      />
    </div>
  );
};
