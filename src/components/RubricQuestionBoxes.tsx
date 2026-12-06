import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  Scale,
  Save,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Share2,
  BookOpen,
  ArrowUpDown,
} from 'lucide-react';
import type { Rubric, RubricQuestion } from '../types';
import { SUBJECT_BOOK_SUGGESTIONS } from '../data/syrianPresets';
import { clampScore } from '../utils/gradingHelpers';
import { groupRubricQuestionsByBook } from '../utils/rubricExportShare';

interface RubricQuestionBoxesProps {
  rubric: Rubric;
  onChangeRubric: (updated: Rubric) => void;
  onPersistRubric: (updated: Rubric) => Promise<void>;
  onOpenShare: () => void;
}

const TARGET_TOTAL_PRESETS = [20, 40, 60, 100, 200];

export const RubricQuestionBoxes: React.FC<RubricQuestionBoxesProps> = ({
  rubric,
  onChangeRubric,
  onPersistRubric,
  onOpenShare,
}) => {
  const [targetTotal, setTargetTotal] = useState<number>(
    rubric.totalMarks || 100
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [bookFilter, setBookFilter] = useState<string>('ALL');
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const rawBooks =
    rubric.books && rubric.books.length >= 2
      ? rubric.books
      : rubric.books && rubric.books.length === 1
        ? [rubric.books[0], '']
        : ['', ''];

  const activeBookNames = Array.from(
    new Set([
      ...rawBooks.map((b) => b.trim()).filter(Boolean),
      ...rubric.questions.map((q) => (q.bookName || '').trim()).filter(Boolean),
    ])
  );

  const currentSum = rubric.questions.reduce(
    (sum, q) => sum + Number(q.maxMarks || 0),
    0
  );

  const updateBookSlots = (nextSlots: string[]) => {
    setSavedNotice(false);
    const cleaned = nextSlots.map((b) => b.trim()).filter(Boolean);
    onChangeRubric({
      ...rubric,
      books: cleaned.length > 0 ? nextSlots : undefined,
      updatedAt: new Date().toISOString(),
    });
  };

  const updateQuestions = (nextQuestions: RubricQuestion[]) => {
    const reordered = nextQuestions.map((q, idx) => ({
      ...q,
      order: idx + 1,
    }));
    const nextSum = reordered.reduce(
      (sum, q) => sum + Number(q.maxMarks || 0),
      0
    );
    setSavedNotice(false);
    onChangeRubric({
      ...rubric,
      questions: reordered,
      totalMarks: nextSum,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddQuestionBox = () => {
    const nextOrder = rubric.questions.length + 1;
    const newId = `q-box-${Date.now()}-${nextOrder}`;
    const defaultBook =
      bookFilter !== 'ALL' && bookFilter !== '__NONE__'
        ? bookFilter
        : activeBookNames[0] || undefined;
    const newQ: RubricQuestion = {
      id: newId,
      order: nextOrder,
      title: `السؤال ${nextOrder}: `,
      category: 'essay',
      maxMarks: 10,
      modelAnswer: '',
      gradingNotes: '',
      ...(defaultBook ? { bookName: defaultBook } : {}),
    };
    setExpandedIds((prev) => ({ ...prev, [newId]: true }));
    updateQuestions([...rubric.questions, newQ]);
  };

  const handleRemoveQuestion = (id: string) => {
    if (rubric.questions.length <= 1) return;
    updateQuestions(rubric.questions.filter((q) => q.id !== id));
  };

  const handleFieldChange = (
    id: string,
    patch: Partial<RubricQuestion>
  ) => {
    updateQuestions(
      rubric.questions.map((q) => (q.id === id ? { ...q, ...patch } : q))
    );
  };

  const handleSortByBook = () => {
    if (activeBookNames.length === 0) return;
    const orderMap = new Map<string, number>();
    activeBookNames.forEach((b, i) => orderMap.set(b, i));
    const sorted = [...rubric.questions].sort((a, b) => {
      const aBook = (a.bookName || '').trim();
      const bBook = (b.bookName || '').trim();
      const aIdx = aBook && orderMap.has(aBook) ? orderMap.get(aBook)! : 999;
      const bIdx = bBook && orderMap.has(bBook) ? orderMap.get(bBook)! : 999;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return a.order - b.order;
    });
    updateQuestions(sorted);
  };

  const handleDistributeEvenly = () => {
    const count = rubric.questions.length;
    if (count === 0) return;
    const safeTotal = Math.max(1, Number(targetTotal) || 100);
    const halfUnitsTotal = Math.round(safeTotal * 2);
    const baseHalfUnits = Math.floor(halfUnitsTotal / count);
    const remainderHalfUnits = halfUnitsTotal - baseHalfUnits * count;

    const distributed = rubric.questions.map((q, idx) => {
      const units = baseHalfUnits + (idx < remainderHalfUnits ? 1 : 0);
      return {
        ...q,
        maxMarks: Math.max(0.5, units / 2),
      };
    });
    updateQuestions(distributed);
  };

  const handleSaveChanges = async () => {
    setIsSaving(true);
    setSavedNotice(false);
    try {
      const cleanBooks = (rubric.books || [])
        .map((b) => b.trim())
        .filter(Boolean);
      const payload: Rubric = {
        ...rubric,
        books: cleanBooks.length > 0 ? cleanBooks : undefined,
        totalMarks: currentSum,
        updatedAt: new Date().toISOString(),
      };
      await onPersistRubric(payload);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  const suggestedBooks = SUBJECT_BOOK_SUGGESTIONS[rubric.subject] || ['الجبر', 'الهندسة'];
  const hasUnassigned = rubric.questions.some((q) => !(q.bookName || '').trim());
  const visibleQuestions = rubric.questions.filter((q) => {
    if (bookFilter === 'ALL') return true;
    if (bookFilter === '__NONE__') return !(q.bookName || '').trim();
    return (q.bookName || '').trim() === bookFilter;
  });

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
      {/* Header + Mark Distribution Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
            مربعات الأسئلة وتوزيع العلامات
          </h2>
          <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
            عدد الأسئلة: <strong className="text-slate-900">{rubric.questions.length}</strong> · مجموع العلامات الحالي:{' '}
            <strong className="text-emerald-800">{currentSum} درجة</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenShare}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>مشاركة السلم (واتساب / PDF / صورة)</span>
          </button>

          <button
            type="button"
            onClick={handleSaveChanges}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg transition-colors"
          >
            {savedNotice ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>تم الحفظ</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5 shrink-0" />
                <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ السلم'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Multi-Book Input Boxes & Book Filtering */}
      <div className="p-3.5 rounded-lg bg-white border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>كتب المادة (في حال تضمنت المادة أكثر من كتاب):</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateBookSlots([...suggestedBooks])}
              className="px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md"
            >
              تعبئة مثال ({suggestedBooks.join(' + ')})
            </button>
            <button
              type="button"
              onClick={() => updateBookSlots([...rawBooks, ''])}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md"
            >
              <Plus className="w-3 h-3" />
              <span>إضافة كتاب</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {rawBooks.map((bookVal, bIdx) => (
            <div key={bIdx} className="flex items-center gap-1.5">
              <input
                type="text"
                value={bookVal}
                onChange={(e) => {
                  const next = [...rawBooks];
                  next[bIdx] = e.target.value;
                  updateBookSlots(next);
                }}
                placeholder={
                  bIdx === 0
                    ? `اسم الكتاب 1 (مثال: ${suggestedBooks[0] || 'الجبر'})`
                    : bIdx === 1
                      ? `اسم الكتاب 2 (مثال: ${suggestedBooks[1] || 'الهندسة'})`
                      : `اسم الكتاب ${bIdx + 1}`
                }
                className="w-full px-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-700"
              />
              {rawBooks.length > 2 && (
                <button
                  type="button"
                  onClick={() => updateBookSlots(rawBooks.filter((_, i) => i !== bIdx))}
                  className="p-1.5 text-slate-400 hover:text-red-700 rounded-md"
                  aria-label="حذف خانة الكتاب"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        {activeBookNames.length > 0 && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-600 ml-1">
                فرز الأسئلة حسب الكتاب:
              </span>
              <button
                type="button"
                onClick={() => setBookFilter('ALL')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                  bookFilter === 'ALL'
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                الكل ({rubric.questions.length})
              </button>
              {activeBookNames.map((bk) => {
                const bkQs = rubric.questions.filter(
                  (q) => (q.bookName || '').trim() === bk
                );
                const bkMarks = bkQs.reduce((s, q) => s + Number(q.maxMarks || 0), 0);
                return (
                  <button
                    key={bk}
                    type="button"
                    onClick={() => setBookFilter(bk)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors tabular-nums ${
                      bookFilter === bk
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-emerald-50/70 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                    }`}
                  >
                    {bk} ({bkQs.length} · {bkMarks} د)
                  </button>
                );
              })}
              {hasUnassigned && (
                <button
                  type="button"
                  onClick={() => setBookFilter('__NONE__')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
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
              onClick={handleSortByBook}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
            >
              <ArrowUpDown className="w-3 h-3 text-emerald-700" />
              <span>تجميع الأسئلة حسب الكتاب</span>
            </button>
          </div>
        )}
      </div>

      {/* Automatic Mark Distribution Controls */}
      <div className="p-3 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-700 inline-flex items-center gap-1">
            <Scale className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>الدرجة الكلية المستهدفة:</span>
          </span>

          <div className="flex flex-wrap items-center gap-1">
            {TARGET_TOTAL_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setTargetTotal(preset)}
                className={`px-2.5 py-1 rounded-md border text-xs font-medium tabular-nums transition-colors ${
                  targetTotal === preset
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {preset}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={1000}
              value={targetTotal}
              onChange={(e) => setTargetTotal(Math.max(1, Number(e.target.value)))}
              aria-label="الدرجة الكلية المخصصة"
              className="w-16 px-2 py-1 text-xs text-center border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-emerald-700"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleDistributeEvenly}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors"
        >
          <Scale className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>توزيع العلامات بالتساوي ({targetTotal})</span>
        </button>
      </div>

      {/* Question Boxes Grouped by Book */}
      <div className="space-y-4">
        {groupRubricQuestionsByBook(visibleQuestions).map((group) => (
          <div key={group.bookName || '__general__'} className="space-y-2.5">
            {group.bookName && (
              <div className="px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 border-r-4 border-r-emerald-700 flex items-center justify-between">
                <span className="text-xs sm:text-sm font-bold text-emerald-950">
                  {group.bookName}
                </span>
                <span className="text-[11px] font-semibold text-emerald-800 tabular-nums">
                  {group.questions.length} أسئلة
                </span>
              </div>
            )}

            {group.questions.map(({ question: q }) => {
              const originalIdx = rubric.questions.findIndex((item) => item.id === q.id);
              const isExpanded = Boolean(expandedIds[q.id]);
              const sharePercent =
                currentSum > 0 ? Math.round((Number(q.maxMarks) / currentSum) * 100) : 0;

              return (
                <div
                  key={q.id}
                  className="rounded-xl bg-white border border-slate-200 p-3.5 sm:p-4 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                        س{originalIdx + 1}
                      </span>
                      <input
                        type="text"
                        value={q.title}
                        onChange={(e) =>
                          handleFieldChange(q.id, { title: e.target.value })
                        }
                        placeholder={`نص أو عنوان السؤال ${originalIdx + 1}...`}
                        className="w-full min-w-0 px-3 py-1.5 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-700"
                      />
                    </div>

                    {/* Book selector + Mark Stepper + Direct Input */}
                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                      {activeBookNames.length > 0 && (
                        <select
                          value={(q.bookName || '').trim()}
                          onChange={(e) =>
                            handleFieldChange(q.id, {
                              bookName: e.target.value || undefined,
                            })
                          }
                          aria-label="الكتاب الخاص بالسؤال"
                          className="h-8 px-2 text-xs font-semibold bg-slate-50 text-slate-700 border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
                        >
                          <option value="">عام (كل الكتب)</option>
                          {activeBookNames.map((bk) => (
                            <option key={bk} value={bk}>
                              {bk}
                            </option>
                          ))}
                        </select>
                      )}

                      <span className="text-[11px] text-slate-500 tabular-nums">
                        ({sharePercent}%)
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleFieldChange(q.id, {
                              maxMarks: clampScore(Number(q.maxMarks) - 0.5, 1000) || 0.5,
                            })
                          }
                          className="w-7 h-8 flex items-center justify-center text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                          aria-label="إنقاص نصف علامة"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={0.5}
                          max={1000}
                          step={0.5}
                          value={q.maxMarks}
                          onChange={(e) =>
                            handleFieldChange(q.id, {
                              maxMarks: Math.max(0.5, Number(e.target.value) || 0.5),
                            })
                          }
                          aria-label={`علامة السؤال ${originalIdx + 1}`}
                          className="w-16 h-8 px-1.5 text-center text-sm font-bold text-emerald-900 bg-white border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-emerald-700"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleFieldChange(q.id, {
                              maxMarks: Math.min(1000, Number(q.maxMarks) + 0.5),
                            })
                          }
                          className="w-7 h-8 flex items-center justify-center text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                          aria-label="زيادة نصف علامة"
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({
                            ...prev,
                            [q.id]: !prev[q.id],
                          }))
                        }
                        className="p-1.5 text-slate-500 hover:text-emerald-800 hover:bg-emerald-50 rounded-md"
                        title="الإجابة النموذجية والضوابط"
                        aria-label="عرض وتعديل الإجابة النموذجية"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>

                      {rubric.questions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveQuestion(q.id)}
                          className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md"
                          title="حذف مربع السؤال"
                          aria-label="حذف السؤال"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-2.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          الإجابة النموذجية
                        </label>
                        <textarea
                          rows={2}
                          value={q.modelAnswer}
                          onChange={(e) =>
                            handleFieldChange(q.id, { modelAnswer: e.target.value })
                          }
                          placeholder="اكتب الإجابة النموذجية المعتمدة في السلم..."
                          className="w-full px-3 py-2 text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          ضوابط الحسم وتوزيع العلامة الجزئية
                        </label>
                        <textarea
                          rows={2}
                          value={q.gradingNotes}
                          onChange={(e) =>
                            handleFieldChange(q.id, { gradingNotes: e.target.value })
                          }
                          placeholder="مثال: نصف درجة لكل فكرة، يحسم نصف درجة للخطأ الإملائي..."
                          className="w-full px-3 py-2 text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-700"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {group.bookName && (
              <div className="pt-1" aria-hidden="true">
                <hr className="border-t-2 border-emerald-700/45" />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Add Question Box Button */}
      <button
        type="button"
        onClick={handleAddQuestionBox}
        className="w-full py-2.5 px-4 rounded-xl border border-dashed border-emerald-600 bg-white hover:bg-emerald-50 text-emerald-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
      >
        <Plus className="w-4 h-4 shrink-0" />
        <span>إضافة مربع سؤال جديد إلى السلم</span>
      </button>
    </div>
  );
};
