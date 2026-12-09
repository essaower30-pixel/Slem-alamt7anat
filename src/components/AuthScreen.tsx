import React, { useState } from 'react';
import {
  LogIn,
  UserPlus,
  Lock,
  Mail,
  User,
  BookOpen,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { SYRIAN_SUBJECTS } from '../data/syrianPresets';
import {
  loginTeacherAccount,
  registerTeacherAccount,
  type TeacherSession,
} from '../utils/firebaseService';
import { useOnlineStatus } from './OfflineIndicator';
import { useMobileKeyboardVisibility } from '../hooks/useMobileKeyboardVisibility';
import appIconImg from '../assets/images/app_icon_sullam_1795898376129.jpg';

interface AuthScreenProps {
  onAuthenticated: (session: TeacherSession) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const isOnline = useOnlineStatus();
  const isTypingField = useMobileKeyboardVisibility();
  const [tab, setTab] = useState<'login' | 'register'>('login');

  // Shared & Register fields
  const [fullName, setFullName] = useState('');
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [subject, setSubject] = useState<string>(SYRIAN_SUBJECTS[0]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      if (tab === 'register') {
        const session = await registerTeacherAccount({
          fullName,
          contact,
          password,
          subject,
        });
        onAuthenticated(session);
      } else {
        const session = await loginTeacherAccount({
          contact,
          password,
        });
        onAuthenticated(session);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر إتمام العملية، يرجى التحقق من البيانات والمحاولة مجدداً.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="min-h-dvh w-full bg-slate-50 flex flex-col justify-between"
    >
      {/* Top Connectivity Status Strip */}
      <div className="bg-white border-b border-slate-200 px-4 py-2">
        <div className="max-w-md mx-auto flex items-center justify-between text-xs font-medium">
          <span className="font-bold text-emerald-800 truncate">
            سلم - مصحح أوراق الامتحانات
          </span>
          {isOnline ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 shrink-0">
              <span aria-hidden="true">🟢</span>
              <span>متصل</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-amber-700 shrink-0">
              <span aria-hidden="true">🟠</span>
              <span>وضع الأوفلاين - البيانات محفوظة على الهاتف</span>
            </span>
          )}
        </div>
      </div>

      <main className={`flex-1 flex items-center justify-center p-4 sm:p-6 ${isTypingField ? 'pb-[45vh] sm:pb-6' : ''}`}>
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          {/* Green Brand Header */}
          <div className="bg-emerald-700 text-white px-5 sm:px-6 py-4 sm:py-5 flex items-center gap-3.5">
            <img
              src={appIconImg}
              alt="سلم - مصحح أوراق الامتحانات"
              className="w-12 h-12 rounded-xl object-cover border border-white/25 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold leading-snug">
                سلم - مصحح أوراق الامتحانات
              </h1>
              <p className="mt-0.5 text-xs text-emerald-100 leading-relaxed">
                عيسى عوير أبو محمد · <span dir="ltr" className="font-semibold">0982215383</span>
              </p>
            </div>
          </div>

          {/* Two Tabs: Login / Register */}
          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 p-1.5 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError('');
              }}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                tab === 'login'
                  ? 'bg-white text-emerald-800 border border-emerald-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>تسجيل الدخول</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError('');
              }}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                tab === 'register'
                  ? 'bg-white text-emerald-800 border border-emerald-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>تسجيل مدرس جديد</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-start gap-2 leading-relaxed">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {tab === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  الاسم الكامل للمدرس <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مثال: أ. محمد خالد الأحمد"
                    className="w-full pr-9 pl-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-700"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                البريد الإلكتروني أو رقم الهاتف{' '}
                <span className="text-red-600">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="name@example.com / 09xxxxxxxx"
                  className="w-full pr-9 pl-3.5 py-2.5 text-sm text-right bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-700"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                كلمة المرور <span className="text-red-600">*</span>
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="أدخل كلمة المرور (أي رقم أو كلمة تناسبك)"
                  className="w-full pr-9 pl-10 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-700"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 absolute left-2 top-1/2 -translate-y-1/2"
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {tab === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  المادة الدراسية التي تدرسها{' '}
                  <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <BookOpen className="w-4 h-4 text-emerald-700 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full pr-9 pl-3.5 py-2.5 text-sm font-medium bg-emerald-50/40 border border-emerald-300 rounded-xl focus:outline-none focus:border-emerald-700"
                  >
                    {SYRIAN_SUBJECTS.map((subj) => (
                      <option key={subj} value={subj}>
                        {subj}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
                  تُختار المادة مرة واحدة فقط عند إنشاء الحساب وتُثبّت في شاشات التصحيح، ولا يمكن تغييرها إلا بتسجيل الخروج وإنشاء حساب آخر.
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-xs"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {tab === 'register'
                      ? 'جارٍ إنشاء الحساب وحفظ البيانات...'
                      : 'جارٍ تسجيل الدخول...'}
                  </span>
                </>
              ) : tab === 'register' ? (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>إنشاء الحساب والدخول</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>تسجيل الدخول</span>
                </>
              )}
            </button>

            <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-[11px] text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                تُحفظ جلستك وبياناتك تلقائياً على الهاتف لتفتح التطبيق مباشرة أوفلاين في أي وقت.
              </span>
            </div>
          </form>
        </div>
      </main>

      <footer className="py-3 text-center text-[11px] text-slate-500">
        سلم - مصحح أوراق الامتحانات · عيسى عوير أبو محمد (<span dir="ltr">0982215383</span>) · يعمل أونلاين وأوفلاين
      </footer>
    </div>
  );
};
