import React from 'react';
import { FileSpreadsheet, LogOut, Lock } from 'lucide-react';
import appIconImg from '../assets/images/app_icon_sullam_1795898376129.jpg';
import { useOnlineStatus } from './OfflineIndicator';

export type AppView = 'flow' | 'print' | 'results' | 'architecture';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  resultsCount: number;
  onQuickExport: () => void;
  teacherName?: string;
  lockedSubject?: string;
  onLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeView,
  onNavigate,
  resultsCount,
  onQuickExport,
  teacherName,
  lockedSubject,
  onLogout,
}) => {
  const isOnline = useOnlineStatus();

  const navItems: Array<{ id: AppView; label: string }> = [
    { id: 'flow', label: 'التصحيح' },
    { id: 'print', label: 'ورقة A4' },
    { id: 'results', label: `النتائج (${resultsCount})` },
    { id: 'architecture', label: 'الخوارزمية' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      {/* Slim Top Connectivity & Teacher Session Strip */}
      <div
        className={`border-b px-3 sm:px-6 py-1.5 text-[11px] sm:text-xs ${
          isOnline
            ? 'bg-emerald-50/80 border-emerald-200/80 text-emerald-950'
            : 'bg-amber-50 border-amber-200 text-amber-950'
        }`}
      >
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            {isOnline ? (
              <>
                <span aria-hidden="true">🟢</span>
                <span>متصل</span>
              </>
            ) : (
              <>
                <span aria-hidden="true">🟠</span>
                <span>وضع الأوفلاين - البيانات محفوظة على الهاتف</span>
              </>
            )}
          </div>

          {teacherName && (
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <span className="truncate font-medium text-slate-800 max-w-[140px] sm:max-w-xs">
                {teacherName}
              </span>
              {lockedSubject && (
                <span className="hidden xs:inline-flex sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-emerald-800 font-semibold shrink-0">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>{lockedSubject}</span>
                </span>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-red-50 text-slate-700 hover:text-red-700 border border-slate-200 hover:border-red-200 font-semibold transition-colors shrink-0"
                >
                  <LogOut className="w-3 h-3 shrink-0" />
                  <span>خروج</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-8">
        {/* Zone 1: Brand icon + wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('flow')}
          title="سلم - مصحح أوراق الامتحانات"
          className="inline-flex items-center gap-2 font-display text-xs sm:text-base font-bold tracking-tight text-slate-900 min-w-0 shrink hover:text-emerald-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700"
        >
          <img
            src={appIconImg}
            alt="أيقونة سلم - مصحح أوراق الامتحانات"
            referrerPolicy="no-referrer"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg object-cover shrink-0 border border-slate-200"
          />
          <span className="truncate max-w-[125px] sm:max-w-none">
            سلم - مصحح أوراق الامتحانات
          </span>
        </button>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav aria-label="التنقل الرئيسي" className="flex items-center gap-2.5 sm:gap-6 overflow-x-auto no-scrollbar">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`py-4 sm:py-5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors tabular-nums focus-visible:outline-2 focus-visible:outline-emerald-700 ${
                  isActive
                    ? 'border-emerald-700 text-emerald-800 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onQuickExport}
            disabled={resultsCount === 0}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">تصدير إكسل</span>
            <span className="sm:hidden">إكسل</span>
          </button>
        </div>
      </div>
    </header>
  );
};
