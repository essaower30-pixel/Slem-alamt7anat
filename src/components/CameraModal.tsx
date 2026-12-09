import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut,
  Flashlight,
  Crop,
} from 'lucide-react';
import { ImageCropPanel } from './ImageCropPanel';

interface CameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  onCapture: (captured: {
    dataUrl: string;
    base64: string;
    mimeType: string;
  }) => void;
}

interface ExtendedMediaTrackCapabilities extends MediaTrackCapabilities {
  zoom?: { min: number; max: number; step?: number };
  torch?: boolean;
}

export const CameraModal: React.FC<CameraModalProps> = ({
  isOpen,
  onClose,
  title = 'تصوير واضح وتحديد النص المطلوب فقط',
  onCapture,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string>('');
  const [isReady, setIsReady] = useState(false);

  // Zoom & Torch capabilities
  const [zoomLevel, setZoomLevel] = useState<number>(1.3);
  const [hwZoomRange, setHwZoomRange] = useState<{ min: number; max: number } | null>(
    null
  );
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  // Captured snapshot awaiting crop ("تحديد النص المراد تصويره فقط")
  const [snappedDataUrl, setSnappedDataUrl] = useState<string | null>(null);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setIsReady(false);
      setSnappedDataUrl(null);
      setTorchOn(false);
      return;
    }

    if (snappedDataUrl) {
      // Pause camera while teacher adjusts crop selection
      stopStream();
      setIsReady(false);
      return;
    }

    let cancelled = false;
    const startCamera = async () => {
      setError('');
      setIsReady(false);
      stopStream();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError(
          'المتصفح الحالي لا يدعم فتح الكاميرا مباشرة. يمكنك استخدام زر استيراد صورة من الاستديو.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 3840 },
            height: { ideal: 2160 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps =
              videoTrack.getCapabilities() as ExtendedMediaTrackCapabilities;
            if (caps.zoom && caps.zoom.max > caps.zoom.min) {
              setHwZoomRange({ min: caps.zoom.min, max: caps.zoom.max });
            } else {
              setHwZoomRange(null);
            }
            setTorchSupported(Boolean(caps.torch));
          } catch {
            setHwZoomRange(null);
            setTorchSupported(false);
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setIsReady(true);
        }
      } catch {
        if (!cancelled) {
          setError(
            'تعذر الوصول إلى الكاميرا. يرجى السماح بصلاحية الكاميرا من إعدادات المتصفح أو استيراد صورة من الاستديو.'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [isOpen, facingMode, snappedDataUrl]);

  // Apply hardware zoom if camera sensor supports it; compute digital residual zoom
  const effectiveHwZoom = hwZoomRange
    ? Math.min(hwZoomRange.max, Math.max(hwZoomRange.min, zoomLevel))
    : 1;
  const digitalZoom = hwZoomRange
    ? Math.max(1, zoomLevel / Math.max(1, effectiveHwZoom))
    : zoomLevel;

  useEffect(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !isReady || !hwZoomRange) return;
    try {
      void track.applyConstraints({
        advanced: [{ zoom: effectiveHwZoom } as MediaTrackConstraintSet],
      });
    } catch {
      // Fall back to digital zoom cleanly
    }
  }, [effectiveHwZoom, hwZoomRange, isReady]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore if unsupported
    }
  };

  if (!isOpen) return null;

  const handleSnap = () => {
    if (!videoRef.current || !isReady) return;
    const video = videoRef.current;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;

    // Capture strictly the zoomed region shown in the viewfinder
    const cropRatio = 1 / Math.max(1, digitalZoom);
    const sw = Math.max(160, Math.round(vw * cropRatio));
    const sh = Math.max(160, Math.round(vh * cropRatio));
    const sx = Math.round((vw - sw) / 2);
    const sy = Math.round((vh - sh) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setError('تعذر التقاط الإطار.');
      return;
    }
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
    setSnappedDataUrl(canvas.toDataURL('image/jpeg', 0.92));
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xs flex items-center justify-center p-1.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white rounded-xl border border-slate-200 w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 py-2.5 sm:py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
              {snappedDataUrl ? 'الخطوة 2: تحديد النص المراد قراءته فقط' : title}
            </h3>
            <p className="text-[11px] text-slate-500 truncate">
              {snappedDataUrl
                ? 'حرّك زوايا المربع الأخضر لحصر الفقرة أو الأسئلة فقط دون الخلفية'
                : 'كبّر الكاميرا عبر أزرار التكبير حتى يظهر النص كبيراً وواضحاً قبل الالتقاط'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"
            aria-label="إغلاق الكاميرا"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stage 2: Interactive Cropper */}
        {snappedDataUrl ? (
          <ImageCropPanel
            sourceDataUrl={snappedDataUrl}
            confirmLabel="اعتماد المحدد وقراءته"
            cancelLabel="إعادة التصوير"
            onCancel={() => setSnappedDataUrl(null)}
            onConfirm={(cropped) => {
              onCapture(cropped);
              onClose();
            }}
          />
        ) : (
          /* Stage 1: Large Zoomable Camera Preview */
          <>
            <div className="relative flex-1 min-h-[220px] bg-slate-950 flex items-center justify-center overflow-hidden">
              {error ? (
                <div className="p-6 text-center max-w-md">
                  <p className="text-sm text-red-300 leading-relaxed mb-4">
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-sm font-medium bg-white text-slate-900 rounded-lg hover:bg-slate-100"
                  >
                    إغلاق واستيراد صورة من الاستديو
                  </button>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    style={{
                      transform: `scale(${digitalZoom})`,
                      transition: 'transform 140ms ease-out',
                    }}
                    className="w-full h-full object-contain origin-center"
                  />

                  {/* Crisp Framing Guide for Target Text */}
                  <div className="pointer-events-none absolute inset-4 sm:inset-8 border-2 border-emerald-400/75 rounded-xl flex items-start justify-center">
                    <span className="mt-2 px-3 py-1 rounded-md bg-slate-950/75 text-emerald-200 text-[11px] font-medium">
                      ضع النص المطلوب داخل الإطار الأخضر ({zoomLevel.toFixed(1)}×)
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Zoom & Lens Controls */}
            {!error && (
              <div className="px-4 py-2.5 bg-slate-900 text-white border-t border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs text-slate-300 ml-1">تكبير الكاميرا:</span>
                  {[1, 1.5, 2, 2.5, 3].map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoomLevel(z)}
                      className={`px-2.5 py-1 rounded-md text-xs font-bold tabular-nums transition-colors ${
                        Math.abs(zoomLevel - z) < 0.15
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      {z}×
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-1 min-w-[160px] max-w-xs">
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.max(1, Number((z - 0.2).toFixed(1))))}
                    className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
                    aria-label="تصغير"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.1}
                    value={zoomLevel}
                    onChange={(e) => setZoomLevel(Number(e.target.value))}
                    className="flex-1 accent-emerald-500"
                    aria-label="مستوى تكبير الكاميرا"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.min(3, Number((z + 0.2).toFixed(1))))}
                    className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
                    aria-label="تكبير"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Footer Controls */}
            <div className="px-4 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>تبديل الكاميرا</span>
                </button>

                {torchSupported && (
                  <button
                    type="button"
                    onClick={() => void toggleTorch()}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium rounded-lg border whitespace-nowrap ${
                      torchOn
                        ? 'bg-amber-100 border-amber-400 text-amber-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Flashlight className="w-4 h-4" />
                    <span>{torchOn ? 'إطفاء الفلاش' : 'تشغيل الفلاش'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:text-slate-900 rounded-lg hover:bg-slate-200/70"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleSnap}
                  disabled={!isReady || Boolean(error)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  <Crop className="w-3.5 h-3.5 shrink-0" />
                  <span>التقاط وتحديد النص</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
