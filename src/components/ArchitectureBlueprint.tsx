import React from 'react';
import { Camera, Cpu, FileCheck2, FileSpreadsheet, Layers } from 'lucide-react';

export const ArchitectureBlueprint: React.FC = () => {
  const stages = [
    {
      num: '01',
      title: 'تهيئة الصورة ومعالجتها (Image Preprocessing)',
      icon: Camera,
      details:
        'تُلتقط صورة سلم العلامات أو ورقة الطالب (تصوير حي أو استديو)، ثم تُضغط وتُضبط أبعادها إلى 1800px كحد أقصى مع تدوير الاتجاه وتوحيد الخلفية البيضاء لضمان وضوح الحروف العربية المخطوطة باليد.',
    },
    {
      num: '02',
      title: 'محرك التعرف الضوئي على الخط العربي (Arabic Handwritten OCR)',
      icon: Cpu,
      details:
        'يستخرج المحرك البصري (Gemini Vision OCR) ترويسة الورقة (الاسم والرقم الامتحاني) وينسخ النص العربي المكتوب بخط يد الطالب لكل سؤال بدقة، مع دعم تعدد الصفحات وتغير ترتيب إجابات الطالب.',
    },
    {
      num: '03',
      title: 'خوارزمية التطبيع اللغوي العربي (Arabic NLP Normalization)',
      icon: Layers,
      details:
        'تُمرر النصوص المستخرجة على دالة normalizeArabicText لإزالة التشكيل والمدّة (التطويل)، وتوحيد الألف (أ/إ/آ ← ا) والتاء المربوطة (ة ← ه) والألف المقصورة (ى ← ي)، وتصفية كلمات التوقف الشائعة لعزل الجذور والمصطلحات الشرعية.',
    },
    {
      num: '04',
      title: 'خوارزمية المقارنة الموزونة بالسلم (Weighted Rubric Matching)',
      icon: FileCheck2,
      details:
        'في أسئلة القرآن الكريم والحديث: تُطبّق مقارنة صارمة للكلمات المفتاحية وتطابق المسافة التحريرية (Levenshtein Similarity ≥ 0.84) لحساب الحسم على الكلمات الناقصة. أما في العقيدة والفقه والسيرة: يُدمج تطابق المصطلحات الشرعية مع التقييم الدلالي لمنح علامات جزئية عادلة بمضاعفات 0.5.',
    },
    {
      num: '05',
      title: 'الاعتماد البشري والأرشفة (Teacher Verification & Excel Export)',
      icon: FileSpreadsheet,
      details:
        'تُعرض القراءة المستخرجة جنباً إلى جنب مع السلم والعلامة المقترحة ليعتمدها المعلم أو يعدّلها، ثم تُحفظ النتائج في قاعدة البيانات وتُصدّر بملف إكسل (.xlsx) منسّق بالاتجاه اليميني (RTL) مع تفصيل كل سؤال وإحصائيات الشعبة.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
          الهيكلية التقنية وخوارزمية التصحيح بالـ OCR
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 leading-relaxed max-w-3xl">
          تعتمد البنية الهندسية للتطبيق على مسار هجين يجمع بين الرؤية الحاسوبية لقراءة الخط اليدوي العربي وخوارزميات معالجة اللغة العربية والمطابقة الحتمية مع سلم التصحيح السوري.
        </p>
      </div>

      {/* Pipeline Visual Flow (Clean SVG/Grid, no cards-inside-cards) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="font-display text-lg font-bold text-slate-900 mb-5">
          مراحل خط المعالجة الخوارزمي (OCR Grading Pipeline)
        </h2>

        <div className="divide-y divide-slate-200">
          {stages.map((stage) => {
            const Icon = stage.icon;
            return (
              <div key={stage.num} className="py-5 first:pt-1 last:pb-1 flex items-start gap-4">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-800 shrink-0 mt-0.5">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-emerald-800 tabular-nums">
                      {stage.num}.
                    </span>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      {stage.title}
                    </h3>
                  </div>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                    {stage.details}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Algorithmic Scoring Formula */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-900">
          معادلة احتساب العلامة لكل سؤال
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <div className="font-semibold text-slate-900">
              1. أسئلة الحفظ النصي (القرآن الكريم والحديث الشريف)
            </div>
            <p className="text-slate-600 leading-relaxed">
              تعتمد الخوارزمية على مطابقة الترتيب والكلمات بعد تطبيع الهمزات وإزالة التشكيل، مع عتبة تشابه <span className="font-mono">Levenshtein ≥ 0.84</span> وتطبيق قاعدة الحسم التربوية (حسم 0.5 درجة عن الكلمة الناقصة أو المبدّلة).
            </p>
          </div>
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <div className="font-semibold text-slate-900">
              2. أسئلة الفهم والتعليل (الفقه والعقيدة والسيرة)
            </div>
            <p className="text-slate-600 leading-relaxed">
              تجمع بين نسبة تغطية المصطلحات الشرعية في الإجابة النموذجية (<span className="font-mono">Keyword Coverage</span>) والتقييم الدلالي للمعنى المراد، وتُقرّب النتيجة إلى أقرب <span className="font-mono">0.5</span> درجة ضمن المجال <span className="font-mono">[0, maxMarks]</span>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
