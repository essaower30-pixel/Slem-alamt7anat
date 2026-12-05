import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Download, Link2, QrCode, Share2 } from 'lucide-react';

interface AppQrShareBoxProps {
  compact?: boolean;
}

export const AppQrShareBox: React.FC<AppQrShareBoxProps> = ({ compact = false }) => {
  const browserOrigin =
    typeof window !== 'undefined' ? window.location.origin : '';
  const initialShared = browserOrigin.includes('ais-dev-')
    ? browserOrigin.replace('ais-dev-', 'ais-pre-')
    : browserOrigin;

  const [directUrl, setDirectUrl] = useState<string>(browserOrigin);
  const [sharedUrl, setSharedUrl] = useState<string>(initialShared);
  const [mode, setMode] = useState<'shared' | 'direct'>('shared');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/app-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { appUrl?: string; sharedUrl?: string } | null) => {
        if (cancelled || !data) return;
        const resolvedDirect =
          data.appUrl && !browserOrigin.includes('localhost')
            ? data.appUrl
            : browserOrigin || data.appUrl || '';
        const resolvedShared =
          data.sharedUrl ||
          (resolvedDirect.includes('ais-dev-')
            ? resolvedDirect.replace('ais-dev-', 'ais-pre-')
            : resolvedDirect);
        if (resolvedDirect) setDirectUrl(resolvedDirect);
        if (resolvedShared) setSharedUrl(resolvedShared);
      })
      .catch(() => {
        // Ignore network error; browserOrigin fallback already active
      });
    return () => {
      cancelled = true;
    };
  }, [browserOrigin]);

  const hasSeparateShared = Boolean(sharedUrl && directUrl && sharedUrl !== directUrl);
  const activeUrl =
    mode === 'shared' && sharedUrl ? sharedUrl : directUrl || sharedUrl;

  useEffect(() => {
    if (!activeUrl) return;
    let cancelled = false;
    QRCode.toDataURL(activeUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeUrl]);

  const handleCopy = async () => {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback via temporary textarea
      const el = document.createElement('textarea');
      el.value = activeUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleShare = async () => {
    if (!activeUrl) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'سلم - مصحح أوراق الامتحانات',
          text: 'رابط فتح وتثبيت تطبيق سلم - مصحح أوراق الامتحانات (عيسى عوير أبو محمد · 0982215383):',
          url: activeUrl,
        });
        return;
      } catch {
        // User cancelled or share unsupported; fall back to copy
      }
    }
    await handleCopy();
  };

  return (
    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <QrCode className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>رابط التطبيق وباركود التثبيت</span>
        </div>

        {hasSeparateShared && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setMode('shared')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                mode === 'shared'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              رابط المشاركة
            </button>
            <button
              type="button"
              onClick={() => setMode('direct')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                mode === 'direct'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الرابط المباشر
            </button>
          </div>
        )}
      </div>

      <div
        className={`flex ${
          compact ? 'flex-col items-center' : 'flex-col sm:flex-row items-center'
        } gap-4`}
      >
        {/* Scannable QR Code Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col items-center shrink-0">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="باركود تثبيت تطبيق سلم - مصحح أوراق الامتحانات - عيسى عوير أبو محمد 0982215383"
              className="w-36 h-36 sm:w-40 sm:h-40 object-contain block"
            />
          ) : (
            <div className="w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center text-xs text-slate-400">
              جارٍ توليد الباركود...
            </div>
          )}
          <span className="mt-1.5 text-[11px] font-semibold text-emerald-800 text-center">
            سلم - مصحح أوراق الامتحانات
          </span>
          <span className="text-[10px] text-slate-600 text-center">
            عيسى عوير أبو محمد · <span dir="ltr">0982215383</span>
          </span>
        </div>

        {/* Link + Actions */}
        <div className="flex-1 w-full min-w-0 space-y-2.5">
          <p className="text-xs text-slate-600 leading-relaxed">
            امسح الباركود بكاميرا الهاتف أو انسخ الرابط لفتح تطبيق{' '}
            <strong className="text-slate-900">«سلم - مصحح أوراق الامتحانات»</strong>{' '}
            بإشراف <strong className="text-slate-900">عيسى عوير أبو محمد (0982215383)</strong>.
          </p>

          <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-2">
            <Link2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <input
              type="text"
              readOnly
              dir="ltr"
              value={activeUrl}
              onClick={(e) => e.currentTarget.select()}
              aria-label="رابط التطبيق"
              className="w-full min-w-0 bg-transparent text-[11px] sm:text-xs font-mono text-slate-800 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>تم نسخ الرابط</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>نسخ الرابط</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
              <span>مشاركة</span>
            </button>

            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download="sullam-exam-grader-qr.png"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>حفظ الباركود</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
