import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Maximize2,
  RotateCw,
  X,
} from 'lucide-react';
import {
  cropAndProcessImage,
  type CropRectNormalized,
} from '../utils/gradingHelpers';

type DragHandle =
  | 'move'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'n'
  | 's'
  | 'w'
  | 'e';

interface ImageCropPanelProps {
  sourceDataUrl: string;
  initialCrop?: CropRectNormalized;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: (cropped: {
    dataUrl: string;
    base64: string;
    mimeType: string;
  }) => void;
  onCancel: () => void;
}

const MIN_SIZE = 0.08;

export const ImageCropPanel: React.FC<ImageCropPanelProps> = ({
  sourceDataUrl,
  initialCrop,
  confirmLabel = 'اعتماد النص المحدد فقط',
  cancelLabel = 'إعادة التصوير',
  onConfirm,
  onCancel,
}) => {
  const [rotation, setRotation] = useState(0);
  const [displayUrl, setDisplayUrl] = useState(sourceDataUrl);
  const [crop, setCrop] = useState<CropRectNormalized>(
    initialCrop || { x: 0.08, y: 0.14, width: 0.84, height: 0.72 }
  );
  const [isBusy, setIsBusy] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startCrop: CropRectNormalized;
  } | null>(null);

  // Produce rotated image preview when user rotates 90 deg
  useEffect(() => {
    if (rotation === 0) {
      setDisplayUrl(sourceDataUrl);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const rot = ((rotation % 360) + 360) % 360;
      const w = rot === 90 || rot === 270 ? img.height : img.width;
      const h = rot === 90 || rot === 270 ? img.width : img.height;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.translate(w / 2, h / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      setDisplayUrl(canvas.toDataURL('image/jpeg', 0.9));
    };
    img.src = sourceDataUrl;
    return () => {
      cancelled = true;
    };
  }, [sourceDataUrl, rotation]);

  const startDrag = (handle: DragHandle, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unavailable
    }
    dragStateRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;

    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    const s = drag.startCrop;

    let x = s.x;
    let y = s.y;
    let w = s.width;
    let h = s.height;

    if (drag.handle === 'move') {
      x = Math.max(0, Math.min(1 - s.width, s.x + dx));
      y = Math.max(0, Math.min(1 - s.height, s.y + dy));
    } else {
      if (drag.handle.includes('w')) {
        const nextX = Math.max(0, Math.min(s.x + s.width - MIN_SIZE, s.x + dx));
        w = s.width + (s.x - nextX);
        x = nextX;
      }
      if (drag.handle.includes('e')) {
        w = Math.max(MIN_SIZE, Math.min(1 - s.x, s.width + dx));
      }
      if (drag.handle.includes('n')) {
        const nextY = Math.max(0, Math.min(s.y + s.height - MIN_SIZE, s.y + dy));
        h = s.height + (s.y - nextY);
        y = nextY;
      }
      if (drag.handle.includes('s')) {
        h = Math.max(MIN_SIZE, Math.min(1 - s.y, s.height + dy));
      }
    }

    setCrop({ x, y, width: w, height: h });
  };

  const stopDrag = () => {
    dragStateRef.current = null;
  };

  const handleConfirmCrop = async () => {
    setIsBusy(true);
    try {
      const processed = await cropAndProcessImage(displayUrl, crop, 0);
      onConfirm(processed);
    } finally {
      setIsBusy(false);
    }
  };

  const handleUseFullImage = async () => {
    setIsBusy(true);
    try {
      const processed = await cropAndProcessImage(
        displayUrl,
        { x: 0, y: 0, width: 1, height: 1 },
        0
      );
      onConfirm(processed);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Instructions + Quick Tools */}
      <div className="px-3 sm:px-4 py-2 bg-slate-900 text-white border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
          <Crop className="w-4 h-4 shrink-0" />
          <span>اسحب زوايا المربع الأخضر لتحديد النص المطلوب فقط</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>تدوير</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setCrop({ x: 0.08, y: 0.22, width: 0.84, height: 0.56 })
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
          >
            <span>توسيط الفقرة</span>
          </button>
          <button
            type="button"
            onClick={() => setCrop({ x: 0, y: 0, width: 1, height: 1 })}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>كامل الصورة</span>
          </button>
        </div>
      </div>

      {/* Interactive Crop Canvas */}
      <div
        className="relative flex-1 min-h-[210px] bg-slate-950 flex items-center justify-center p-2.5 sm:p-4 select-none touch-none overflow-hidden"
        onPointerMove={handlePointerMove}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
      >
        <div
          ref={stageRef}
          className="relative inline-block max-w-full max-h-[46dvh] sm:max-h-[54vh] overflow-hidden touch-none"
        >
          <img
            src={displayUrl}
            alt="تحديد النص"
            draggable={false}
            className="block max-w-full max-h-[46dvh] sm:max-h-[54vh] w-auto h-auto pointer-events-none select-none"
          />

          {/* Shaded outer regions */}
          <div
            className="pointer-events-none absolute left-0 right-0 top-0 bg-slate-950/65"
            style={{ height: `${crop.y * 100}%` }}
          />
          <div
            className="pointer-events-none absolute left-0 right-0 bottom-0 bg-slate-950/65"
            style={{ height: `${(1 - (crop.y + crop.height)) * 100}%` }}
          />
          <div
            className="pointer-events-none absolute left-0 bg-slate-950/65"
            style={{
              top: `${crop.y * 100}%`,
              height: `${crop.height * 100}%`,
              width: `${crop.x * 100}%`,
            }}
          />
          <div
            className="pointer-events-none absolute right-0 bg-slate-950/65"
            style={{
              top: `${crop.y * 100}%`,
              height: `${crop.height * 100}%`,
              width: `${(1 - (crop.x + crop.width)) * 100}%`,
            }}
          />

          {/* Active Emerald Crop Rectangle */}
          <div
            onPointerDown={(e) => startDrag('move', e)}
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.width * 100}%`,
              height: `${crop.height * 100}%`,
            }}
            className="absolute border-2 border-emerald-400 cursor-move touch-none shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
          >
            {/* Subtle rule-of-thirds grid */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              <div className="border-r border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-r border-b border-white/20" />
              <div className="border-b border-white/20" />
              <div className="border-r border-white/20" />
              <div className="border-r border-white/20" />
              <div />
            </div>

            {/* 4 Corner Touch Handles */}
            <button
              type="button"
              aria-label="تحجيم الزاوية العلوية اليسرى"
              onPointerDown={(e) => startDrag('nw', e)}
              className="absolute -top-3.5 -left-3.5 w-8 h-8 flex items-center justify-center cursor-nwse-resize touch-none"
            >
              <span className="w-4 h-4 rounded-full bg-emerald-500 border-2 border-white shadow" />
            </button>
            <button
              type="button"
              aria-label="تحجيم الزاوية العلوية اليمنى"
              onPointerDown={(e) => startDrag('ne', e)}
              className="absolute -top-3.5 -right-3.5 w-8 h-8 flex items-center justify-center cursor-nesw-resize touch-none"
            >
              <span className="w-4 h-4 rounded-full bg-emerald-500 border-2 border-white shadow" />
            </button>
            <button
              type="button"
              aria-label="تحجيم الزاوية السفلية اليسرى"
              onPointerDown={(e) => startDrag('sw', e)}
              className="absolute -bottom-3.5 -left-3.5 w-8 h-8 flex items-center justify-center cursor-nesw-resize touch-none"
            >
              <span className="w-4 h-4 rounded-full bg-emerald-500 border-2 border-white shadow" />
            </button>
            <button
              type="button"
              aria-label="تحجيم الزاوية السفلية اليمنى"
              onPointerDown={(e) => startDrag('se', e)}
              className="absolute -bottom-3.5 -right-3.5 w-8 h-8 flex items-center justify-center cursor-nwse-resize touch-none"
            >
              <span className="w-4 h-4 rounded-full bg-emerald-500 border-2 border-white shadow" />
            </button>

            {/* 4 Edge Midpoint Handles */}
            <button
              type="button"
              aria-label="سحب الحد العلوي"
              onPointerDown={(e) => startDrag('n', e)}
              className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-10 h-5 flex items-center justify-center cursor-ns-resize touch-none"
            >
              <span className="w-6 h-1.5 rounded-full bg-white shadow" />
            </button>
            <button
              type="button"
              aria-label="سحب الحد السفلي"
              onPointerDown={(e) => startDrag('s', e)}
              className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-10 h-5 flex items-center justify-center cursor-ns-resize touch-none"
            >
              <span className="w-6 h-1.5 rounded-full bg-white shadow" />
            </button>
            <button
              type="button"
              aria-label="سحب الحد الأيسر"
              onPointerDown={(e) => startDrag('w', e)}
              className="absolute top-1/2 -left-2.5 -translate-y-1/2 w-5 h-10 flex items-center justify-center cursor-ew-resize touch-none"
            >
              <span className="w-1.5 h-6 rounded-full bg-white shadow" />
            </button>
            <button
              type="button"
              aria-label="سحب الحد الأيمن"
              onPointerDown={(e) => startDrag('e', e)}
              className="absolute top-1/2 -right-2.5 -translate-y-1/2 w-5 h-10 flex items-center justify-center cursor-ew-resize touch-none"
            >
              <span className="w-1.5 h-6 rounded-full bg-white shadow" />
            </button>
          </div>
        </div>
      </div>

      {/* Always-Visible Footer Actions */}
      <div className="px-3 sm:px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 shrink-0">
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleUseFullImage()}
            className="px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-200/70 hover:bg-slate-200 rounded-lg disabled:opacity-60"
          >
            استخدام الصورة كاملة
          </button>
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={() => void handleConfirmCrop()}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg transition-colors shadow-xs"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{isBusy ? 'جارٍ المعالجة...' : confirmLabel}</span>
        </button>
      </div>
    </div>
  );
};

interface ImageCropModalProps {
  isOpen: boolean;
  sourceDataUrl: string | null;
  title?: string;
  onConfirm: (cropped: {
    dataUrl: string;
    base64: string;
    mimeType: string;
  }) => void;
  onClose: () => void;
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  isOpen,
  sourceDataUrl,
  title = 'تحديد النص المراد قراءته فقط',
  onConfirm,
  onClose,
}) => {
  if (!isOpen || !sourceDataUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white rounded-xl border border-slate-200 w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-4 py-2.5 sm:py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
          <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <ImageCropPanel
          sourceDataUrl={sourceDataUrl}
          confirmLabel="اعتماد المحدد وقراءته"
          cancelLabel="إلغاء"
          onConfirm={(cropped) => {
            onConfirm(cropped);
            onClose();
          }}
          onCancel={onClose}
        />
      </div>
    </div>
  );
};
