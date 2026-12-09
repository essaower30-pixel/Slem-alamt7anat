import React from 'react';
import { FileSpreadsheet, BookOpen, User } from 'lucide-react';

interface BottomToolbarProps {
  resultsCount: number;
  onExportExcel: () => void;
  onOpenGuide: () => void;
  onOpenAccount: () => void;
  hiddenWhileTyping?: boolean;
}

export const BottomToolbar: React.FC<BottomToolbarProps> = ({
  resultsCount,
  onExportExcel,
  onOpenGuide,
  onOpenAccount,
  hiddenWhileTyping = false,
}) => {
  return (
    <nav
      aria-label="شريط الأدوات السفلي"
      className={`fixed bottom-0 inset-x-0 z-30 h-14 bg-white/95 backdrop-blur-sm border-t border-slate-200 transition-transform duration-150 ${
        hiddenWhileTyping
          ? 'translate-y-full opacity-0 pointer-events-none lg:translate-y-0 lg:opacity-100 lg:pointer-events-auto'
          : 'translate-y-0 opacity-100'
      }`}
    >
      <div className="max-w-5xl mx-auto h-full px-3 sm:px-6 grid grid-cols-3 gap-2 items-center">
        <button
          type="button"
          onClick={onExportExcel}
          className="h-11 flex items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-medium text-emerald-800 hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-emerald-700"
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" />
          <span>إكسل ({resultsCount})</span>
        </button>

        <button
          type="button"
          onClick={onOpenGuide}
          className="h-11 flex items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-700"
        >
          <BookOpen className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>دليل المدرس</span>
        </button>

        <button
          type="button"
          onClick={onOpenAccount}
          className="h-11 flex items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-700"
        >
          <User className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>حسابي</span>
        </button>
      </div>
    </nav>
  );
};
