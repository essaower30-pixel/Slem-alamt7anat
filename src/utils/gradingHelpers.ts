import * as XLSX from 'xlsx';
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

const PASSTHROUGH_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const MAX_OCR_IMAGE_DIMENSION = 2048;
const OCR_JPEG_QUALITY = 0.88;
const MAX_PASSTHROUGH_BYTES = 950 * 1024;

/**
 * Optimizes uploaded images for fast mobile upload & crisp Arabic handwriting OCR:
 * - Passes through compact images (<= 2048px and <= 950 KB) untouched.
 * - Downscales oversized camera photos (> 2048px) proportionally to max 2048px
 *   with 88% JPEG quality so ink dots/hamzas stay sharp while upload is ~10x faster.
 */
export async function processImageFile(
  file: Blob
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.onload = () => {
      const originalDataUrl = reader.result as string;
      const detectedMime = (
        file.type ||
        originalDataUrl.match(/^data:([^;]+);base64,/i)?.[1] ||
        'image/jpeg'
      ).toLowerCase();

      const img = new Image();
      img.onerror = () => reject(new Error('صيغة الصورة غير صالحة'));
      img.onload = () => {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        const maxSide = Math.max(natW, natH);

        if (
          maxSide <= MAX_OCR_IMAGE_DIMENSION &&
          file.size <= MAX_PASSTHROUGH_BYTES &&
          PASSTHROUGH_IMAGE_MIMES.has(detectedMime)
        ) {
          const base64 = originalDataUrl.split(',')[1] || '';
          resolve({
            dataUrl: originalDataUrl,
            base64,
            mimeType: detectedMime,
          });
          return;
        }

        const scale =
          maxSide > MAX_OCR_IMAGE_DIMENSION
            ? MAX_OCR_IMAGE_DIMENSION / maxSide
            : 1;
        const outW = Math.max(1, Math.round(natW * scale));
        const outH = Math.max(1, Math.round(natH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة في المتصفح'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);
        const dataUrl = canvas.toDataURL('image/jpeg', OCR_JPEG_QUALITY);
        resolve({
          dataUrl,
          base64: dataUrl.split(',')[1] || '',
          mimeType: 'image/jpeg',
        });
      };
      img.src = originalDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Rotates (optional 0/90/180/270) and crops to the user's selected region,
 * capping output longest side at 2048px (JPEG 0.88) for fast, crisp OCR.
 */
export async function cropAndProcessImage(
  sourceDataUrl: string,
  crop?: CropRectNormalized,
  rotationDeg = 0
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  const rot = ((rotationDeg % 360) + 360) % 360;
  const isFullUnrotated =
    rot === 0 &&
    (!crop ||
      (crop.x <= 0.001 &&
        crop.y <= 0.001 &&
        crop.width >= 0.999 &&
        crop.height >= 0.999));

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('تعذر تحميل الصورة للقص.'));
    img.onload = () => {
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;

      if (isFullUnrotated && sourceDataUrl.startsWith('data:image/')) {
        const mimeType = (
          sourceDataUrl.match(/^data:([^;]+);base64,/i)?.[1] || 'image/jpeg'
        ).toLowerCase();
        const base64 = sourceDataUrl.split(',')[1] || '';
        const approxBytes = Math.round((base64.length * 3) / 4);
        if (
          Math.max(natW, natH) <= MAX_OCR_IMAGE_DIMENSION &&
          approxBytes <= MAX_PASSTHROUGH_BYTES &&
          PASSTHROUGH_IMAGE_MIMES.has(mimeType) &&
          base64
        ) {
          resolve({ dataUrl: sourceDataUrl, base64, mimeType });
          return;
        }
      }

      const rotatedW = rot === 90 || rot === 270 ? natH : natW;
      const rotatedH = rot === 90 || rot === 270 ? natW : natH;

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
      rCtx.drawImage(img, -natW / 2, -natH / 2);
      rCtx.restore();

      const sx = Math.max(0, Math.round((crop?.x ?? 0) * rotatedW));
      const sy = Math.max(0, Math.round((crop?.y ?? 0) * rotatedH));
      const sw = Math.max(
        20,
        Math.min(rotatedW - sx, Math.round((crop?.width ?? 1) * rotatedW))
      );
      const sh = Math.max(
        20,
        Math.min(rotatedH - sy, Math.round((crop?.height ?? 1) * rotatedH))
      );

      const maxCropSide = Math.max(sw, sh);
      const scale =
        maxCropSide > MAX_OCR_IMAGE_DIMENSION
          ? MAX_OCR_IMAGE_DIMENSION / maxCropSide
          : 1;
      const outW = Math.max(20, Math.round(sw * scale));
      const outH = Math.max(20, Math.round(sh * scale));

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

      const mimeType = 'image/jpeg';
      const dataUrl = outCanvas.toDataURL(mimeType, OCR_JPEG_QUALITY);
      resolve({
        dataUrl,
        base64: dataUrl.split(',')[1] || '',
        mimeType,
      });
    };
    img.src = sourceDataUrl;
  });
}

const ROSTER_HEADER_WORDS = new Set([
  'الاسم',
  'اسم الطالب',
  'الاسم الثلاثي',
  'الاسم الرباعي',
  'الاسم الكامل',
  'الطالب',
  'اسم',
  'name',
  'student',
  'student name',
  'full name',
  'م',
  '#',
  'الرقم',
  'التسلسل',
]);

export function parseStudentRosterText(raw: string): string[] {
  const lines = raw
    .split(/\r?\n|[،,;]+/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:[0-9٠-٩]{1,4}\s*[.\-):/]+\s*)+/, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((name) => {
      if (name.length < 2) return false;
      if (/^[0-9٠-٩.\s-]+$/.test(name)) return false;
      if (ROSTER_HEADER_WORDS.has(name.toLowerCase())) return false;
      return true;
    });

  return Array.from(new Set(lines));
}

export async function parseStudentRosterFile(file: File): Promise<string[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.txt')) {
    const text = await file.text();
    return parseStudentRosterText(text);
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];

  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    blankrows: false,
    defval: '',
  });
  if (!Array.isArray(rows) || rows.length === 0) return [];

  // Detect name column if first row looks like a header
  let nameColIdx = -1;
  const firstRow = Array.isArray(rows[0]) ? rows[0] : [];
  for (let c = 0; c < firstRow.length; c++) {
    const cellText = String(firstRow[c] ?? '').trim().toLowerCase();
    if (
      cellText.includes('اسم') ||
      cellText.includes('طالب') ||
      cellText.includes('name')
    ) {
      nameColIdx = c;
      break;
    }
  }

  // Fallback: pick first column that contains multi-character non-numeric text
  if (nameColIdx === -1) {
    const maxCols = Math.max(...rows.map((r) => (Array.isArray(r) ? r.length : 0)));
    for (let c = 0; c < maxCols; c++) {
      let textHits = 0;
      for (let r = 0; r < Math.min(rows.length, 15); r++) {
        const val = String((Array.isArray(rows[r]) ? rows[r][c] : '') ?? '').trim();
        if (val.length >= 3 && !/^[0-9٠-٩.\s-]+$/.test(val)) {
          textHits++;
        }
      }
      if (textHits > 0) {
        nameColIdx = c;
        break;
      }
    }
  }

  if (nameColIdx === -1) nameColIdx = 0;

  const extracted = rows
    .map((row) =>
      String((Array.isArray(row) ? row[nameColIdx] : '') ?? '')
        .trim()
        .replace(/\s+/g, ' ')
    )
    .filter((name) => {
      if (name.length < 2) return false;
      if (/^[0-9٠-٩.\s-]+$/.test(name)) return false;
      if (ROSTER_HEADER_WORDS.has(name.toLowerCase())) return false;
      return true;
    });

  return Array.from(new Set(extracted));
}

export class ApiRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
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
