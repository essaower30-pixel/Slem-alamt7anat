import React, { useEffect, useState } from 'react';
import {
  Download,
  Share,
  X,
  CheckCircle2,
  QrCode,
  HardDriveDownload,
  Loader2,
} from 'lucide-react';
import { AppQrShareBox } from './AppQrShareBox';
import { isOfflineOcrCached, prewarmOfflineOcr } from '../utils/localOcr';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function getIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

function getIsIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as Window & { MSStream?: unknown }).MSStream
  );
}

export const PWAInstallButton: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(getIsStandalone);
  const [showInstructionsModal, setShowInstructionsModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [isIOS] = useState<boolean>(getIsIOS);
  const [offlineReady, setOfflineReady] = useState<boolean>(isOfflineOcrCached);
  const [isPreparingOffline, setIsPreparingOffline] = useState(false);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowInstructionsModal(false);
    };

    const handleOfflineReady = () => {
      setOfflineReady(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('sullam:offline-ocr-ready', handleOfflineReady);

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('sullam:offline-ocr-ready', handleOfflineReady);
    };
  }, []);

  const handlePrepareOffline = async () => {
    if (isPreparingOffline) return;
    setIsPreparingOffline(true);
    try {
      const ok = await prewarmOfflineOcr();
      if (ok) {
        setOfflineReady(true);
      }
    } finally {
      setIsPreparingOffline(false);
    }
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setShowInstructionsModal(true);
  };

  return (
    <>
      <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
            alt="أيقونة سلم - مصحح أوراق الامتحانات"
            className="w-8 h-8 rounded-lg border border-slate-200 object-cover shrink-0"
          />
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
              {isInstalled
                ? 'التطبيق مثبّت ويعمل بدون إنترنت'
                : 'تثبيت «سلم - مصحح أوراق الامتحانات» والعمل أوفلاين'}
            </div>
            <div className="text-[11px] sm:text-xs text-slate-600 truncate">
              {offlineReady
                ? 'محرك القراءة العربي والإنجليزي جاهز بدون إنترنت على هذا الجهاز'
                : 'احفظ التطبيق للعمل الكامل بدون إنترنت · '}
              {!offlineReady && (
                <strong className="text-emerald-800">
                  عيسى عوير أبو محمد · <span dir="ltr">0982215383</span>
                </strong>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePrepareOffline}
            disabled={isPreparingOffline}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors shrink-0 ${
              offlineReady
                ? 'text-emerald-900 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                : 'text-slate-700 bg-slate-50 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {isPreparingOffline ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700 shrink-0" />
                <span>جارٍ التجهيز أوفلاين...</span>
              </>
            ) : offlineReady ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>جاهز بدون إنترنت</span>
              </>
            ) : (
              <>
                <HardDriveDownload className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>تجهيز للعمل أوفلاين</span>
              </>
            )}
          </button>

          {!isInstalled && (
            <>
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors shrink-0"
              >
                <QrCode className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                <span>باركود التثبيت</span>
              </button>

              <button
                type="button"
                onClick={handleInstallClick}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors shrink-0"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>تثبيت التطبيق</span>
              </button>
            </>
          )}
        </div>
      </div>

      {showQrModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="باركود تثبيت التطبيق"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                باركود ورابط تثبيت «سلم - مصحح أوراق الامتحانات»
              </h3>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5">
              <AppQrShareBox />
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {showInstructionsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تثبيت التطبيق على الشاشة الرئيسية"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                تثبيت «سلم - مصحح أوراق الامتحانات»
              </h3>
              <button
                type="button"
                onClick={() => setShowInstructionsModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-sm text-slate-700">
              <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                <img
                  src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
                  alt="سلم - مصحح أوراق الامتحانات"
                  className="w-12 h-12 rounded-xl border border-slate-200 shrink-0"
                />
                <div>
                  <div className="font-bold text-slate-900">سلم - مصحح أوراق الامتحانات</div>
                  <div className="text-xs text-slate-600">
                    عيسى عوير أبو محمد · <span dir="ltr">0982215383</span> — سيظهر على الشاشة الرئيسية باسم <strong>سلم - مصحح</strong>
                  </div>
                </div>
              </div>

              {isIOS ? (
                <ol className="space-y-2 text-xs sm:text-sm leading-relaxed list-decimal pr-5">
                  <li>
                    اضغط على أيقونة المشاركة{' '}
                    <Share className="w-3.5 h-3.5 inline text-emerald-700" /> في شريط متصفح Safari.
                  </li>
                  <li>اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</li>
                  <li>
                    سيظهر اسم <strong>سلم - مصحح</strong> تلقائياً، ثم اضغط «إضافة».
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2 text-xs sm:text-sm leading-relaxed list-decimal pr-5">
                  <li>افتح قائمة المتصفح (النقاط الثلاث أعلى الشاشة).</li>
                  <li>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</li>
                  <li>
                    أكّد التثبيت ليظهر التطبيق بأيقونته واسم <strong>سلم - مصحح</strong>.
                  </li>
                </ol>
              )}

              <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>يعمل التطبيق بملء الشاشة ويدعم حفظ السلالم والنتائج بسهولة.</span>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setShowInstructionsModal(false)}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                حسناً
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
