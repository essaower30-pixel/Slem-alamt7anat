import React, { useEffect, useState } from 'react';
import {
  X,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Briefcase,
  Copy,
  Check,
  Download,
  Share2,
  Loader2,
} from 'lucide-react';
import type { Rubric, TeacherProfile } from '../types';
import {
  formatRubricAsWhatsAppText,
  generateRubricImageFile,
  generateRubricPdfFile,
  getWhatsAppTextShareUrl,
  shareOrDownloadFile,
} from '../utils/rubricExportShare';

interface RubricShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  rubric: Rubric;
  profile?: TeacherProfile;
}

export const RubricShareModal: React.FC<RubricShareModalProps> = ({
  isOpen,
  onClose,
  rubric,
  profile,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [busyFormat, setBusyFormat] = useState<'pdf' | 'image' | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [feedback, setFeedback] = useState<string>('');

  const formattedText = formatRubricAsWhatsAppText(rubric, profile);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setFeedback('');
    generateRubricImageFile(rubric, profile)
      .then(({ previewUrl: url }) => {
        if (!cancelled) setPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, rubric, profile]);

  if (!isOpen) return null;

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(formattedText);
      setCopiedText(true);
      setFeedback('تم نسخ نص سلم التصحيح — يمكنك لصقه مباشرة في واتساب العادي أو واتساب الأعمال.');
      setTimeout(() => setCopiedText(false), 2500);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = formattedText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedText(true);
      setFeedback('تم نسخ نص سلم التصحيح.');
      setTimeout(() => setCopiedText(false), 2500);
    }
  };

  const handleNativeTextShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: rubric.title || 'سلم التصحيح',
          text: formattedText,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyText();
  };

  const handlePdfAction = async (mode: 'share' | 'download') => {
    setBusyFormat('pdf');
    setFeedback('');
    try {
      const file = await generateRubricPdfFile(rubric, profile);
      if (mode === 'share') {
        const result = await shareOrDownloadFile(
          file,
          `سلم التصحيح: ${rubric.title || rubric.subject}`
        );
        setFeedback(
          result === 'shared'
            ? 'اختر واتساب العادي أو واتساب الأعمال لإرسال ملف PDF.'
            : 'تم تنزيل ملف PDF — يمكنك الآن إرساله كمرفق عبر واتساب العادي أو الأعمال.'
        );
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setFeedback('تم حفظ ملف سلم التصحيح بصيغة PDF.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setFeedback('تعذر إنشاء ملف PDF للسلم.');
    } finally {
      setBusyFormat(null);
    }
  };

  const handleImageAction = async (mode: 'share' | 'download') => {
    setBusyFormat('image');
    setFeedback('');
    try {
      const { file } = await generateRubricImageFile(rubric, profile);
      if (mode === 'share') {
        const result = await shareOrDownloadFile(
          file,
          `سلم التصحيح: ${rubric.title || rubric.subject}`
        );
        setFeedback(
          result === 'shared'
            ? 'اختر واتساب العادي أو واتساب الأعمال لإرسال صورة السلم.'
            : 'تم تنزيل صورة السلم — يمكنك إرفاقها الآن في واتساب العادي أو الأعمال.'
        );
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setFeedback('تم حفظ صورة سلم التصحيح بنجاح.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setFeedback('تعذر إنشاء صورة السلم.');
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="مشاركة سلم التصحيح عبر واتساب"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-slate-900">
            مشاركة سلم التصحيح (واتساب العادي والأعمال)
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 pb-20 sm:pb-5 overflow-y-auto space-y-5">
          {feedback && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              {feedback}
            </div>
          )}

          {/* 1. PDF Share Section */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FileText className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>ملف PDF جاهز للطباعة والإرسال</span>
              </div>
              <span className="text-[11px] text-slate-500">A4 عربي منسّق</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handlePdfAction('share')}
                disabled={busyFormat !== null}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors"
              >
                {busyFormat === 'pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>مشاركة PDF (واتساب / الأعمال)</span>
              </button>

              <button
                type="button"
                onClick={() => handlePdfAction('download')}
                disabled={busyFormat !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                <span>تنزيل PDF</span>
              </button>
            </div>
          </div>

          {/* 2. Image Share Section */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ImageIcon className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>صورة عالية الدقة (PNG)</span>
              </div>
              <span className="text-[11px] text-slate-500">عرض واضح على الجوال</span>
            </div>

            {previewUrl && (
              <div className="rounded-lg border border-slate-200 bg-white p-2 max-h-48 overflow-y-auto">
                <img
                  src={previewUrl}
                  alt="معاينة صورة سلم التصحيح"
                  className="w-full h-auto object-contain rounded"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleImageAction('share')}
                disabled={busyFormat !== null}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors"
              >
                {busyFormat === 'image' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>مشاركة صورة (واتساب / الأعمال)</span>
              </button>

              <button
                type="button"
                onClick={() => handleImageAction('download')}
                disabled={busyFormat !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                <span>حفظ الصورة</span>
              </button>
            </div>
          </div>

          {/* 3. Formatted Text Share (WhatsApp Standard & WhatsApp Business) */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <MessageCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>مشاركة كنص منسّق للواتساب</span>
              </div>
            </div>

            <textarea
              readOnly
              rows={5}
              value={formattedText}
              onClick={(e) => e.currentTarget.select()}
              className="w-full p-3 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg leading-relaxed focus:outline-none focus:border-emerald-700"
            />

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={getWhatsAppTextShareUrl(formattedText, 'standard')}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>واتساب العادي</span>
              </a>

              <a
                href={getWhatsAppTextShareUrl(formattedText, 'business')}
                onClick={() => {
                  // Also copy text automatically so if desktop lacks scheme handler user can paste immediately
                  navigator.clipboard?.writeText(formattedText).catch(() => {});
                  setFeedback(
                    'تم تجهيز النص لواتساب الأعمال (ونسخه للحافظة كاحتياط على الحاسوب).'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors"
              >
                <Briefcase className="w-3.5 h-3.5 shrink-0" />
                <span>واتساب الأعمال</span>
              </a>

              <button
                type="button"
                onClick={handleNativeTextShare}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>اختيار تطبيق المشاركة</span>
              </button>

              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
              >
                {copiedText ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                    <span>نسخ النص</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-300 rounded-lg"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
