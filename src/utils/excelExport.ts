import * as XLSX from 'xlsx';
import type { Rubric, StudentExamResult, TeacherProfile } from '../types';
import { CATEGORY_LABELS } from '../data/syrianPresets';

export function exportResultsToExcel(
  results: StudentExamResult[],
  rubric?: Rubric,
  profile?: TeacherProfile
): void {
  if (results.length === 0) return;

  const wb = XLSX.utils.book_new();
  wb.Workbook = {
    Views: [{ RTL: true }],
  };

  // Determine question columns from the selected rubric or the first result
  const questionHeaders = rubric
    ? rubric.questions.map((q) => ({
        id: q.id,
        label: `س${q.order}: ${q.title} (${q.maxMarks})`,
      }))
    : results[0].questionResults.map((qr, idx) => ({
        id: qr.questionId,
        label: `س${idx + 1}: ${qr.questionTitle} (${qr.maxMarks})`,
      }));

  const titleRow = [
    rubric
      ? `سجل نتائج مادة ${rubric.subject} — ${rubric.gradeLevel} — ${rubric.title}`
      : 'سجل نتائج تصحيح مادة التربية الدينية — المنهاج السوري',
  ];
  const metaRow = [
    `تاريخ التصدير: ${new Date().toLocaleDateString('ar-SY')}`,
    `عدد الطلاب: ${results.length}`,
    rubric ? `الدرجة العظمى: ${rubric.totalMarks}` : '',
    rubric ? `نسبة النجاح: ${rubric.passPercentage}%` : '',
    profile?.teacherName ? `المدرس: ${profile.teacherName}` : '',
    profile?.schoolName ? `المدرسة: ${profile.schoolName}` : '',
    profile?.governorate ? `المحافظة: ${profile.governorate}` : '',
  ].filter(Boolean);

  const tableHeader = [
    '#',
    'الرقم الامتحاني',
    'اسم الطالب',
    'الصف / الشعبة',
    ...questionHeaders.map((q) => q.label),
    'المجموع الكلي',
    'الدرجة العظمى',
    'النسبة المئوية %',
    'التقدير',
    'النتيجة',
    'ملاحظات المعلم',
    'تاريخ التصحيح',
  ];

  const dataRows = results.map((res, index) => {
    const questionScores = questionHeaders.map((qh) => {
      const found = res.questionResults.find((qr) => qr.questionId === qh.id);
      return found ? found.score : 0;
    });

    return [
      index + 1,
      res.examNumber || '—',
      res.studentName,
      res.section || '—',
      ...questionScores,
      res.totalScore,
      res.maxTotalMarks,
      Number(res.percentage.toFixed(1)),
      res.gradeLabel,
      res.passed ? 'ناجح' : 'راسب',
      res.teacherNotes || '',
      new Date(res.gradedAt).toLocaleDateString('ar-SY'),
    ];
  });

  // Summary statistics row
  const avgScore =
    results.reduce((sum, r) => sum + r.totalScore, 0) / results.length;
  const maxScore = Math.max(...results.map((r) => r.totalScore));
  const minScore = Math.min(...results.map((r) => r.totalScore));
  const passCount = results.filter((r) => r.passed).length;
  const passRate = ((passCount / results.length) * 100).toFixed(1);

  const summaryRows = [
    [],
    ['إحصائيات الشعبة / الامتحان'],
    ['المتوسط الحسابي للدرجات', Number(avgScore.toFixed(2))],
    ['أعلى علامة', maxScore],
    ['أدنى علامة', minScore],
    ['عدد الناجحين', passCount],
    ['نسبة النجاح %', Number(passRate)],
  ];

  const aoa = [titleRow, metaRow, [], tableHeader, ...dataRows, ...summaryRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ rightToLeft: true }];

  // Column widths
  ws['!cols'] = [
    { wch: 5 }, // #
    { wch: 15 }, // Exam Number
    { wch: 26 }, // Student Name
    { wch: 18 }, // Section
    ...questionHeaders.map(() => ({ wch: 22 })),
    { wch: 14 }, // Total
    { wch: 14 }, // Max
    { wch: 15 }, // Percentage
    { wch: 13 }, // Grade Label
    { wch: 11 }, // Pass/Fail
    { wch: 30 }, // Notes
    { wch: 16 }, // Date
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'نتائج الطلاب');

  // Second sheet: Rubric Details
  if (rubric) {
    const rubricHeader = [
      'رقم السؤال',
      'عنوان السؤال',
      'المجال',
      'الدرجة العظمى',
      'الإجابة النموذجية',
      'ضوابط التصحيح والحسم',
    ];
    const rubricRows = rubric.questions.map((q) => [
      q.order,
      q.title,
      CATEGORY_LABELS[q.category] || q.category,
      q.maxMarks,
      q.modelAnswer,
      q.gradingNotes,
    ]);
    const wsRubric = XLSX.utils.aoa_to_sheet([
      [`سلم التصحيح المعتمد: ${rubric.title}`],
      [`المادة: ${rubric.subject}`, `الصف: ${rubric.gradeLevel}`, `الدرجة الكلية: ${rubric.totalMarks}`],
      [],
      rubricHeader,
      ...rubricRows,
    ]);
    wsRubric['!views'] = [{ rightToLeft: true }];
    wsRubric['!cols'] = [
      { wch: 12 },
      { wch: 34 },
      { wch: 22 },
      { wch: 14 },
      { wch: 48 },
      { wch: 44 },
    ];
    XLSX.utils.book_append_sheet(wb, wsRubric, 'سلم التصحيح');
  }

  const safeTitle = (rubric?.title || 'نتائج_التربية_الدينية')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s_-]/g, '')
    .trim()
    .slice(0, 40)
    .replace(/\s+/g, '_');

  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${safeTitle}_${dateStamp}.xlsx`);
}
