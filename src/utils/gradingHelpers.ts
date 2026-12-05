import type { ConfidenceLevel } from '../types';

export function getSyrianGradeLabel(percentage: number, passPercentage: number): string {
  if (percentage < passPercentage) return 'راسب';
  if (percentage >= 90) return 'ممتاز';
  if (percentage >= 80) return 'جيد جداً';
  if (percentage >= 65) return 'جيد';
  return 'مقبول';
}

export function roundToHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

export function clampScore(value: number, maxMarks: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(maxMarks, roundToHalf(value)));
}

export function getConfidenceLabel(level: ConfidenceLevel): string {
  switch (level) {
    case 'high':
      return 'خط واضح ومطابقة عالية';
    case 'medium':
      return 'وضوح متوسط';
    case 'low':
      return 'يحتاج مراجعة المعلم';
  }
}

export function formatArabicDate(isoString: string): string {
  try {
    return new Intl.DateTimeFormat('ar-SY', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export interface CropRectNormalized {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
}

function encodeCanvasBounded(
  canvas: HTMLCanvasElement,
  initialQuality = 0.76,
  maxBase64Chars = 240_000
): { dataUrl: string; base64: string; mimeType: string } {
  const mimeType = 'image/jpeg';
  let workingCanvas = canvas;
  let quality = initialQuality;
  let dataUrl = workingCanvas.toDataURL(mimeType, quality);
  let base64 = dataUrl.split(',')[1] || '';

  while (base64.length > maxBase64Chars && quality > 0.48) {
    quality -= 0.08;
    dataUrl = workingCanvas.toDataURL(mimeType, quality);
    base64 = dataUrl.split(',')[1] || '';
  }

  // If still above target payload budget, step down canvas dimensions cleanly
  let scalePass = 0;
  while (base64.length > maxBase64Chars && scalePass < 2) {
    scalePass += 1;
    const nextW = Math.max(480, Math.round(workingCanvas.width * 0.78));
    const nextH = Math.max(480, Math.round(workingCanvas.height * 0.78));
    const scaled = document.createElement('canvas');
    scaled.width = nextW;
    scaled.height = nextH;
    const sCtx = scaled.getContext('2d');
    if (!sCtx) break;
    sCtx.fillStyle = '#FFFFFF';
    sCtx.fillRect(0, 0, nextW, nextH);
    sCtx.drawImage(workingCanvas, 0, 0, nextW, nextH);
    workingCanvas = scaled;
    dataUrl = workingCanvas.toDataURL(mimeType, Math.max(0.55, quality));
    base64 = dataUrl.split(',')[1] || '';
  }

  return { dataUrl, base64, mimeType };
}

/**
 * Automatically resizes and compresses an uploaded/captured image (<= 1024px, <= ~180KB)
 * so text remains sharp for OCR while minimizing Gemini token quota usage.
 */
export async function processImageFile(
  file: Blob,
  maxDimension = 1024,
  quality = 0.76
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.onload = () => {
      const originalDataUrl = reader.result as string;
      const img = new Image();
      img.onerror = () => reject(new Error('صيغة الصورة غير صالحة'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة في المتصفح'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        resolve(encodeCanvasBounded(canvas, quality));
      };
      img.src = originalDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Rotates (optional 0/90/180/270), crops strictly to the user's selected
 * text region, and compresses automatically (<= 1024px, <= ~180KB) before sending.
 */
export async function cropAndProcessImage(
  sourceDataUrl: string,
  crop?: CropRectNormalized,
  rotationDeg = 0,
  maxDimension = 1024
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('تعذر تحميل الصورة للقص.'));
    img.onload = () => {
      const rot = ((rotationDeg % 360) + 360) % 360;
      const rotatedW = rot === 90 || rot === 270 ? img.height : img.width;
      const rotatedH = rot === 90 || rot === 270 ? img.width : img.height;

      const rotCanvas = document.createElement('canvas');
      rotCanvas.width = rotatedW;
      rotCanvas.height = rotatedH;
      const rCtx = rotCanvas.getContext('2d');
      if (!rCtx) {
        reject(new Error('تعذر تدوير الصورة.'));
        return;
      }
      rCtx.fillStyle = '#FFFFFF';
      rCtx.fillRect(0, 0, rotatedW, rotatedH);
      rCtx.save();
      rCtx.translate(rotatedW / 2, rotatedH / 2);
      rCtx.rotate((rot * Math.PI) / 180);
      rCtx.drawImage(img, -img.width / 2, -img.height / 2);
      rCtx.restore();

      const sx = Math.max(0, Math.round((crop?.x ?? 0) * rotatedW));
      const sy = Math.max(0, Math.round((crop?.y ?? 0) * rotatedH));
      const sw = Math.max(20, Math.min(rotatedW - sx, Math.round((crop?.width ?? 1) * rotatedW)));
      const sh = Math.max(20, Math.min(rotatedH - sy, Math.round((crop?.height ?? 1) * rotatedH)));

      let outW = sw;
      let outH = sh;
      if (outW > maxDimension || outH > maxDimension) {
        if (outW >= outH) {
          outH = Math.round((outH * maxDimension) / outW);
          outW = maxDimension;
        } else {
          outW = Math.round((outW * maxDimension) / outH);
          outH = maxDimension;
        }
      }

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const oCtx = outCanvas.getContext('2d');
      if (!oCtx) {
        reject(new Error('تعذر قص الصورة المحددة.'));
        return;
      }
      oCtx.fillStyle = '#FFFFFF';
      oCtx.fillRect(0, 0, outW, outH);
      oCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

      resolve(encodeCanvasBounded(outCanvas, 0.78));
    };
    img.src = sourceDataUrl;
  });
}

export class ApiRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

export function shouldFallbackToLocalOcr(err: unknown): boolean {
  if (err instanceof ApiRequestError) {
    return (
      err.status === 429 ||
      err.status === 422 ||
      err.status === 500 ||
      err.status === 502 ||
      err.status === 503 ||
      err.status === 504 ||
      err.status === 400
    );
  }
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('الحصة') ||
    msg.includes('الاستخدام') ||
    msg.includes('المهلة') ||
    msg.includes('ضغطاً') ||
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError')
  );
}

/**
 * Safely parses JSON from fetch responses and translates proxy/HTML errors
 * (e.g. 413, 502, 504 <!doctype html>) into clear Arabic feedback.
 */
export async function safeReadApiJson<T = Record<string, unknown>>(
  res: Response
): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed || trimmed.startsWith('<')) {
    if (res.status === 413) {
      throw new ApiRequestError(
        'حجم الصورة كبير جداً. يرجى تحديد منطقة النص فقط وتقليل الزوائد ثم إعادة المحاولة.',
        413
      );
    }
    if (res.status === 502 || res.status === 504 || res.status === 503) {
      throw new ApiRequestError(
        'انتهت مهلة معالجة الصورة أو الخادم مزدحم مؤقتاً.',
        res.status
      );
    }
    throw new ApiRequestError(
      'استجاب الخادم بصيغة غير صالحة.',
      res.status || 500
    );
  }

  try {
    const data = JSON.parse(trimmed) as T & { error?: string };
    if (!res.ok) {
      throw new ApiRequestError(
        data.error || `تعذر إتمام الطلب (رمز ${res.status}).`,
        res.status
      );
    }
    return data;
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new ApiRequestError('تعذر قراءة رد الخادم.', res.status || 500);
    }
    throw err;
  }
}

export function createThumbnailDataUrl(sourceDataUrl: string, maxWidth = 360): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(1, maxWidth / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * ratio);
      canvas.height = Math.round(img.height * ratio);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve('');
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.65));
    };
    img.onerror = () => resolve('');
    img.src = sourceDataUrl;
  });
}
