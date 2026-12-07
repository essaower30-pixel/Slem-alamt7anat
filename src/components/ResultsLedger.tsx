import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Search,
  CheckCircle2,
  XCircle,
  Pencil,
  Trash2,
  Eye,
  X,
  Camera,
} from 'lucide-react';
import type { Rubric, StudentExamResult, TeacherProfile } from '../types';
import { exportResultsToExcel } from '../utils/excelExport';
import { formatArabicDate } from '../utils/gradingHelpers';
import { BidiText } from './BidiText';

interface ResultsLedgerProps {
  results: StudentExamResult[];
  rubrics: Rubric[];
  activeRubricId: string;
  profile?: TeacherProfile;
  onEditResult: (result: StudentExamResult) => void;
  onDeleteResult: (id: string) => Promise<void>;
  onStartGrading: () => void;
}

export const ResultsLedger: React.FC<ResultsLedgerProps> = ({
  results,
  rubrics,
  activeRubricId,
  profile,
  onEditResult,
  onDeleteResult,
  onStartGrading,
}) => {
  const [selectedRubricFilter, setSelectedRubricFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'passed' | 'failed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [inspectingResult, setInspectingResult] = useState<StudentExamResult | null>(
    null
  );

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return results.filter((r) => {
      if (selectedRubricFilter !== 'all' && r.rubricId !== selectedRubricFilter) {
        return false;
      }
      if (statusFilter === 'passed' && !r.passed) return false;
      if (statusFilter === 'failed' && r.passed) return false;
      if (q) {
        const matchName = r.studentName.toLowerCase().includes(q);
        const matchNum = (r.examNumber || '').toLowerCase().includes(q);
        const matchSec = (r.section || '').toLowerCase().includes(q);
        if (!matchName && !matchNum && !matchSec) return false;
      }
      return true;
    });
  }, [results, selectedRubricFilter, statusFilter, searchQuery]);

  const stats = useMemo(() => {
    if (filteredResults.length === 0) {
      return { count: 0, avgPercent: 0, passRate: 0, highest: 0 };
    }
    const count = filteredResults.length;
    const avgPercent =
      filteredResults.reduce((s, r) => s + r.percentage, 0) / count;
    const passedCount = filteredResults.filter((r) => r.passed).length;
    const passRate = (passedCount / count) * 100;
    const highest = Math.max(...filteredResults.map((r) => r.totalScore));
    return { count, avgPercent, passRate, highest };
  }, [filteredResults]);

  const handleExport = () => {
    if (filteredResults.length === 0) return;
    const targetRubricId =
      selectedRubricFilter !== 'all'
        ? selectedRubricFilter
        : filteredResults[0]?.rubricId || activeRubricId;
    const rubric = rubrics.find((r) => r.id === targetRubricId);
    exportResultsToExcel(filteredResults, rubric, profile);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      {/* Header */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            سجل نتائج الطلاب المحفوظة
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            استعرض درجات الطلاب المصححة، عدّل العلامات عند الحاجة، وصدّر السجلات إلى ملف إكسل جاهز للطباعة والأرشفة.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={filteredResults.length === 0}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>تصدير ملف إكسل (.xlsx)</span>
        </button>
      </div>

      {/* 4-column Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200 mb-6">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">الأوراق المصححة</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {stats.count}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">متوسط النسبة المئوية</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {stats.avgPercent.toFixed(1)}%
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">نسبة النجاح</div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-800 tabular-nums">
            {stats.passRate.toFixed(1)}%
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">أعلى علامة مسجلة</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {stats.highest}
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-6 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث باسم الطالب أو الرقم الامتحاني..."
              className="w-full pr-9 pl-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-700"
            />
          </div>

          <select
            value={selectedRubricFilter}
            onChange={(e) => setSelectedRubricFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-700"
          >
            <option value="all">جميع سلالم التصحيح</option>
            {rubrics.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </div>

        {/* Segmented Status Filter */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto">
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'passed', label: 'الناجحون' },
              { id: 'failed', label: 'الراسبون' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Results Table or Empty State */}
      {filteredResults.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 mb-2">
            {results.length === 0
              ? 'لا توجد نتائج محفوظة بعد'
              : 'لا توجد نتائج مطابقة لمعايير البحث'}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
            {results.length === 0
              ? 'ابدأ بتصوير أو رفع ورقة امتحان الطالب في صفحة التصحيح، ثم اضغط على حفظ النتيجة لتظهر هنا وتصبح جاهزة للتصدير إلى إكسل.'
              : 'جرّب تغيير نص البحث أو اختيار سلم تصحيح آخر لعرض السجلات المحفوظة.'}
          </p>
          {results.length === 0 && (
            <button
              type="button"
              onClick={onStartGrading}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
            >
              <Camera className="w-4 h-4" />
              <span>تصحيح أول ورقة امتحان</span>
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">الرقم</th>
                  <th className="py-3 px-4 whitespace-nowrap">اسم الطالب</th>
                  <th className="py-3 px-4 whitespace-nowrap">الشعبة</th>
                  <th className="py-3 px-4">علامات الأسئلة</th>
                  <th className="py-3 px-4 whitespace-nowrap">المجموع</th>
                  <th className="py-3 px-4 whitespace-nowrap">النسبة</th>
                  <th className="py-3 px-4 whitespace-nowrap">النتيجة</th>
                  <th className="py-3 px-4 whitespace-nowrap">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredResults.map((res) => (
                  <tr
                    key={res.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                      {res.examNumber || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">
                        {res.studentName}
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[220px]">
                        {res.rubricTitle}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {res.section || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 tabular-nums">
                        {res.questionResults.map((qr, i) => (
                          <span key={qr.questionId}>
                            س{i + 1}: <strong className="text-slate-900">{qr.score}</strong>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {res.totalScore} / {res.maxTotalMarks}
                    </td>
                    <td className="py-3 px-4 text-slate-700 tabular-nums whitespace-nowrap">
                      {res.percentage.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          res.passed ? 'text-emerald-800' : 'text-red-700'
                        }`}
                      >
                        {res.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {res.gradeLabel} ({res.passed ? 'ناجح' : 'راسب'})
                        </span>
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {confirmDeleteId === res.id ? (
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteResult(res.id);
                              setConfirmDeleteId(null);
                            }}
                            className="text-red-700 font-semibold hover:underline"
                          >
                            تأكيد
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-slate-500 hover:text-slate-800"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectingResult(res)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                            title="معاينة التفاصيل"
                            aria-label="معاينة تفاصيل الورقة"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditResult(res)}
                            className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md"
                            title="تعديل العلامات"
                            aria-label="تعديل علامات الطالب"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(res.id)}
                            className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                            title="حذف النتيجة"
                            aria-label="حذف نتيجة الطالب"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Inspect Result Modal */}
      {inspectingResult && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {inspectingResult.studentName}
                </h3>
                <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  الرقم الامتحاني: {inspectingResult.examNumber || '—'} ·{' '}
                  {formatArabicDate(inspectingResult.gradedAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectingResult(null)}
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                aria-label="إغلاق المعاينة"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {inspectingResult.paperThumbnail && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <img
                    src={inspectingResult.paperThumbnail}
                    alt={`صورة ورقة ${inspectingResult.studentName}`}
                    className="max-h-56 mx-auto object-contain rounded"
                  />
                </div>
              )}

              <div className="flex items-center justify-between p-4 rounded-lg bg-slate-50 border border-slate-200 tabular-nums">
                <div>
                  <span className="text-xs text-slate-500 block">المجموع النهائي</span>
                  <span className="font-display text-xl font-bold text-slate-900">
                    {inspectingResult.totalScore} / {inspectingResult.maxTotalMarks}
                  </span>
                </div>
                <div className="text-left">
                  <span className="text-xs text-slate-500 block">التقدير</span>
                  <span
                    className={`font-semibold text-sm ${
                      inspectingResult.passed ? 'text-emerald-800' : 'text-red-700'
                    }`}
                  >
                    {inspectingResult.gradeLabel} ({inspectingResult.percentage.toFixed(1)}%)
                  </span>
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {inspectingResult.questionResults.map((qr) => (
                  <div key={qr.questionId} dir="rtl" className="bidi-rtl-block py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        <BidiText text={qr.questionTitle} inline forceRtl />
                      </span>
                      <span className="text-sm font-bold text-emerald-800 tabular-nums shrink-0">
                        {qr.score} / {qr.maxMarks}
                      </span>
                    </div>
                    {(qr.ocrTranscribedText || qr.studentAnswerSummary) && (
                      <div className="text-xs text-slate-700 space-y-0.5 leading-relaxed">
                        <strong className="block">إجابة الطالب:</strong>
                        <BidiText
                          text={qr.ocrTranscribedText || qr.studentAnswerSummary}
                          forceRtl
                        />
                      </div>
                    )}
                    {qr.aiFeedback && (
                      <p className="text-xs text-slate-600 leading-relaxed">
                        <strong>ملاحظة التصحيح: </strong>
                        <BidiText text={qr.aiFeedback} inline forceRtl />
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {inspectingResult.teacherNotes && (
                <div
                  dir="rtl"
                  className="bidi-rtl-block p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                >
                  <strong>ملاحظات المعلم: </strong>
                  <BidiText text={inspectingResult.teacherNotes} inline forceRtl />
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  const target = inspectingResult;
                  setInspectingResult(null);
                  onEditResult(target);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
              >
                <Pencil className="w-4 h-4" />
                <span>تعديل العلامات</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectingResult(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
