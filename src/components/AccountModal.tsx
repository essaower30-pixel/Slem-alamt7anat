import React, { useEffect, useState } from 'react';
import { X, Save, CheckCircle2, AlertTriangle, Lock, LogOut } from 'lucide-react';
import type { TeacherProfile } from '../types';
import { SYRIAN_SUBJECTS } from '../data/syrianPresets';
import { AppQrShareBox } from './AppQrShareBox';
import { PWAInstallButton } from './PWAInstallButton';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: TeacherProfile;
  onSaveProfile: (profile: TeacherProfile) => Promise<void>;
  rubricsCount: number;
  resultsCount: number;
  lockedSubject?: string;
  onLogout?: () => Promise<void> | void;
}

const SYRIAN_GOVERNORATES = [
  'دمشق',
  'ريف دمشق',
  'حلب',
  'حمص',
  'حماة',
  'اللاذقية',
  'طرطوس',
  'درعا',
  'السويداء',
  'القنيطرة',
  'إدلب',
  'دير الزور',
  'الحسكة',
  'الرقة',
];

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  onClose,
  profile,
  onSaveProfile,
  rubricsCount,
  resultsCount,
  lockedSubject,
  onLogout,
}) => {
  const [draft, setDraft] = useState<TeacherProfile>(profile);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft({
        ...profile,
        defaultSubject: lockedSubject || profile.defaultSubject,
      });
      setStatus(null);
    }
  }, [isOpen, profile, lockedSubject]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setStatus(null);
    try {
      await onSaveProfile({
        ...draft,
        defaultSubject: lockedSubject || draft.defaultSubject,
      });
      setStatus({
        type: 'success',
        text: 'تم حفظ بيانات حساب المدرس بنجاح، وستظهر تلقائياً في ملفات الإكسل المصدّرة.',
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذر حفظ بيانات الحساب.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="حسابي - بيانات المدرس"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-slate-900">
            حسابي — بيانات المدرس
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            aria-label="إغلاق نافذة الحساب"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 pb-36 sm:pb-6 overflow-y-auto space-y-4">
          {status && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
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

          {/* Account Summary Strip */}
          <div className="grid grid-cols-2 bg-slate-50 border border-slate-200 rounded-lg divide-x divide-x-reverse divide-slate-200 tabular-nums">
            <div className="p-3 text-center">
              <div className="text-xs text-slate-500">الأوراق المصححة</div>
              <div className="font-display text-xl font-bold text-slate-900">
                {resultsCount}
              </div>
            </div>
            <div className="p-3 text-center">
              <div className="text-xs text-slate-500">السلالم المحفوظة</div>
              <div className="font-display text-xl font-bold text-slate-900">
                {rubricsCount}
              </div>
            </div>
          </div>

          {/* App Install, Offline Engine & QR Code inside My Account */}
          <PWAInstallButton />
          <AppQrShareBox />

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              اسم المدرس
            </label>
            <input
              type="text"
              value={draft.teacherName}
              onChange={(e) => setDraft({ ...draft, teacherName: e.target.value })}
              placeholder="مثال: أ. عبد الرحمن الحسن"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              اسم المدرسة
            </label>
            <input
              type="text"
              value={draft.schoolName}
              onChange={(e) => setDraft({ ...draft, schoolName: e.target.value })}
              placeholder="مثال: ثانوية الشهيد زكريا..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                المحافظة
              </label>
              <select
                value={draft.governorate}
                onChange={(e) => setDraft({ ...draft, governorate: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
              >
                {SYRIAN_GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1">
                <span>المادة الدراسية</span>
                {lockedSubject && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                    <Lock className="w-2.5 h-2.5" />
                    مقفلة
                  </span>
                )}
              </label>
              <select
                value={lockedSubject || draft.defaultSubject}
                disabled={Boolean(lockedSubject)}
                onChange={(e) =>
                  setDraft({ ...draft, defaultSubject: e.target.value })
                }
                className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none ${
                  lockedSubject
                    ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-white border-slate-300 focus:border-emerald-700'
                }`}
              >
                {SYRIAN_SUBJECTS.map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            {onLogout ? (
              <button
                type="button"
                onClick={async () => {
                  onClose();
                  await onLogout();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>تسجيل الخروج</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900"
              >
                إغلاق
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ البيانات'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

