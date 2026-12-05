import React from 'react';
import { X, Camera, CheckCircle2, FileSpreadsheet, AlertTriangle } from 'lucide-react';

interface TeacherGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TeacherGuideModal: React.FC<TeacherGuideModalProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  const steps = [
    {
      num: '1',
      title: 'اختيار الصف والشعبة',
      text: 'حدّد الصف الدراسي (من السابع حتى البكالوريا) والشعبة والمادة ليُحفظ كل امتحان باسم صفه الصحيح.',
    },
    {
      num: '2',
      title: 'إدخال سلم العلامات',
      text: 'صوّر ورقة سلم التصحيح بالتصوير الحي أو استوردها من الاستديو، أو اختر من السلالم الجاهزة للصف المحدد.',
    },
    {
      num: '3',
      title: 'تصوير أوراق الطلاب',
      text: 'صوّر ورقة الطالب (أو أضف صفحة ثانية إذا كانت الإجابة على وجهين). يُفضّل التصوير بإضاءة واضحة وبشكل عمودي.',
    },
    {
      num: '4',
      title: 'مراجعة العلامات والحفظ والتصدير',
      text: 'يقارن النظام إجابة الطالب بالسلم ويضع العلامة المستحقة. راجع أي سؤال عليه تنبيه «خط غير واضح»، ثم احفظ النتيجة وصدّر السجل بملف إكسل.',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="دليل استخدام المدرس"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-slate-900">
            دليل استخدام المدرس
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            aria-label="إغلاق الدليل"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <div className="divide-y divide-slate-200">
            {steps.map((s) => (
              <div key={s.num} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  {s.num}
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{s.title}</h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{s.text}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-700 leading-relaxed">
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>نصائح للحصول على أدق قراءة لخط الطلاب:</span>
            </div>
            <ul className="space-y-1.5 pr-1">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                <span>احرص على أن تكون الإضاءة متساوية دون ظلّ الهاتف فوق كتابة الطالب.</span>
              </li>
              <li className="flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>عند ظهور تنبيه «يحتاج مراجعة المعلم»، افتح معاينة الورقة مباشرة وتأكد من الخط يدوياً.</span>
              </li>
              <li className="flex items-start gap-2">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                <span>أكمل بيانات «حسابي» ليظهر اسمك واسم المدرسة تلقائياً في ترويسة ملف الإكسل المصدّر.</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
          >
            فهمت
          </button>
        </div>
      </div>
    </div>
  );
};
