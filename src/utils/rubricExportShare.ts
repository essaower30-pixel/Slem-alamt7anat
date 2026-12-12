import { jsPDF } from 'jspdf';
import type { Rubric, TeacherProfile } from '../types';

function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s_-]/g, '')
    .trim()
    .slice(0, 48)
    .replace(/\s+/g, '_');
  return cleaned || 'سلم_التصحيح';
}

export function formatExamDateDisplay(rawDate?: string): string {
  const val = String(rawDate || '').trim();
  if (!val) return '';
  const isoMatch = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}/${isoMatch[2]}/${isoMatch[3]}`;
  }
  return val;
}

export interface GroupedRubricBook {
  bookName: string;
  questions: Array<{ question: Rubric['questions'][number]; displayOrder: number }>;
}

export function groupRubricQuestionsByBook(
  questions: Rubric['questions']
): GroupedRubricBook[] {
  const groups: Array<{ bookName: string; items: Rubric['questions'] }> = [];
  const indexByBook = new Map<string, number>();

  questions.forEach((q) => {
    const bk = (q.bookName || '').trim();
    if (indexByBook.has(bk)) {
      groups[indexByBook.get(bk)!].items.push(q);
    } else {
      indexByBook.set(bk, groups.length);
      groups.push({ bookName: bk, items: [q] });
    }
  });

  // Put named books before unassigned questions when mixed
  const named = groups.filter((g) => g.bookName !== '');
  const unnamed = groups.filter((g) => g.bookName === '');
  const ordered = [...named, ...unnamed];

  let running = 0;
  return ordered.map((g) => ({
    bookName: g.bookName,
    questions: g.items.map((question) => {
      running += 1;
      return { question, displayOrder: running };
    }),
  }));
}

export function formatRubricAsWhatsAppText(
  rubric: Rubric,
  profile?: TeacherProfile
): string {
  const total =
    rubric.questions.reduce((sum, q) => sum + Number(q.maxMarks || 0), 0) ||
    rubric.totalMarks;

  const formattedDate = formatExamDateDisplay(rubric.examDate);
  const lines: string[] = [
    `*الجمهورية العربية السورية*`,
    `*مديرية التربية*`,
    `*سلم التصحيح — ${rubric.title || rubric.subject}*`,
    `• المادة: ${rubric.subject}`,
    `• الصف: ${rubric.gradeLevel}${rubric.section ? ` — الشعبة: ${rubric.section}` : ''}${formattedDate ? ` — التاريخ: ${formattedDate}` : ''}`,
    `• المجموع الكلي: *${total} درجة* (النجاح من ${rubric.passPercentage}%)`,
  ];

  if (profile?.teacherName || profile?.schoolName) {
    const teacherPart = profile.teacherName ? `المدرس: ${profile.teacherName}` : '';
    const schoolPart = profile.schoolName ? `المدرسة: ${profile.schoolName}` : '';
    lines.push(`• ${[schoolPart, teacherPart].filter(Boolean).join(' | ')}`);
  }

  lines.push('', '━━━━━━━━━━━━━━━', '*توزيع الأسئلة والعلامات:*');

  const bookGroups = groupRubricQuestionsByBook(rubric.questions);
  bookGroups.forEach((group) => {
    if (group.bookName) {
      lines.push('', `*📚 ${group.bookName}*`);
    }
    group.questions.forEach(({ question: q, displayOrder }) => {
      lines.push('');
      lines.push(`*س${displayOrder}: ${q.title}* — *(${q.maxMarks} درجة)*`);
      if (q.modelAnswer?.trim()) {
        lines.push(`  الإجابة: ${q.modelAnswer.trim()}`);
      }
      if (q.gradingNotes?.trim()) {
        lines.push(`  الضوابط: ${q.gradingNotes.trim()}`);
      }
    });
    if (group.bookName) {
      lines.push('', '───────────────');
    }
  });

  lines.push(
    '',
    '━━━━━━━━━━━━━━━',
    'انتهت الأسئلة بالتوفيق للجميع'
  );

  return lines.join('\n');
}

export function getWhatsAppTextShareUrl(
  text: string,
  appType: 'standard' | 'business'
): string {
  const encoded = encodeURIComponent(text);
  if (appType === 'business') {
    // Deep link scheme supported by WhatsApp Business on Android/iOS;
    // falls back via component handler if unavailable in desktop browsers.
    return `whatsapp://send?text=${encoded}`;
  }
  return `https://api.whatsapp.com/send?text=${encoded}`;
}

function wrapRtlText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text || !text.trim()) return [];
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

type RubricCanvasBlock =
  | {
      kind: 'book_header';
      bookName: string;
      blockHeight: number;
    }
  | {
      kind: 'question';
      order: number;
      maxMarks: number;
      titleLines: string[];
      answerLines: string[];
      notesLines: string[];
      blockHeight: number;
    }
  | {
      kind: 'book_divider';
      blockHeight: number;
    };

function buildRubricSheetCanvases(
  rubric: Rubric,
  profile?: TeacherProfile
): HTMLCanvasElement[] {
  const PAGE_W = 1240;
  const PADDING = 56;
  const INNER_W = PAGE_W - PADDING * 2;
  const HEADER_H = 268;
  const FOOTER_H = 88;
  const MAX_PAGE_H = 1754; // A4 ratio (1240 x 1754 at ~150 DPI)

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = PAGE_W;
  measureCanvas.height = 400;
  const mCtx = measureCanvas.getContext('2d')!;
  mCtx.direction = 'rtl';

  const totalMarks =
    rubric.questions.reduce((s, q) => s + Number(q.maxMarks || 0), 0) ||
    rubric.totalMarks;

  const textWidth = INNER_W - 210; // Reserve space on left for mark badge
  const bookGroups = groupRubricQuestionsByBook(rubric.questions);
  const blocks: RubricCanvasBlock[] = [];

  for (const group of bookGroups) {
    if (group.bookName) {
      blocks.push({
        kind: 'book_header',
        bookName: group.bookName,
        blockHeight: 58,
      });
    }

    for (const { question: q, displayOrder } of group.questions) {
      mCtx.font = '700 26px "IBM Plex Sans Arabic", "Cairo", sans-serif';
      const titleLines = wrapRtlText(mCtx, `س${displayOrder}: ${q.title}`, textWidth);

      mCtx.font = '400 22px "IBM Plex Sans Arabic", sans-serif';
      const answerLines = q.modelAnswer?.trim()
        ? wrapRtlText(mCtx, `الإجابة النموذجية: ${q.modelAnswer.trim()}`, INNER_W - 48)
        : [];
      const notesLines = q.gradingNotes?.trim()
        ? wrapRtlText(mCtx, `الضوابط: ${q.gradingNotes.trim()}`, INNER_W - 48)
        : [];

      const titleH = Math.max(1, titleLines.length) * 36;
      const answerH = answerLines.length > 0 ? answerLines.length * 31 + 12 : 0;
      const notesH = notesLines.length > 0 ? notesLines.length * 30 + 8 : 0;
      const blockHeight = Math.max(92, 24 + titleH + answerH + notesH + 22);

      blocks.push({
        kind: 'question',
        order: displayOrder,
        maxMarks: Number(q.maxMarks || 0),
        titleLines,
        answerLines,
        notesLines,
        blockHeight,
      });
    }

    if (group.bookName) {
      blocks.push({
        kind: 'book_divider',
        blockHeight: 20,
      });
    }
  }

  // Group blocks into A4-sized pages cleanly
  const pages: RubricCanvasBlock[][] = [];
  let currentGroup: RubricCanvasBlock[] = [];
  let usedY = HEADER_H + 34;

  for (const block of blocks) {
    const needed = block.blockHeight + 16;
    if (currentGroup.length > 0 && usedY + needed + FOOTER_H > MAX_PAGE_H) {
      pages.push(currentGroup);
      currentGroup = [block];
      usedY = HEADER_H + 34 + needed;
    } else {
      currentGroup.push(block);
      usedY += needed;
    }
  }
  if (currentGroup.length > 0 || pages.length === 0) {
    pages.push(currentGroup);
  }

  return pages.map((group, pageIdx) => {
    const contentEndY =
      HEADER_H +
      34 +
      group.reduce((acc, c) => acc + c.blockHeight + 16, 0);
    const canvasH = Math.max(
      760,
      Math.min(MAX_PAGE_H, contentEndY + FOOTER_H + 24)
    );

    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d')!;
    ctx.direction = 'rtl';

    // Page background
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, PAGE_W, canvasH);

    // Header band
    ctx.fillStyle = '#047857';
    ctx.fillRect(0, 0, PAGE_W, HEADER_H);

    // Right-aligned official Syrian header text
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 25px "Cairo", "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('الجمهورية العربية السورية', PAGE_W - PADDING, 48);

    ctx.fillStyle = '#d1fae5';
    ctx.font = '600 21px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('مديرية التربية', PAGE_W - PADDING, 80);

    ctx.fillStyle = '#a7f3d0';
    ctx.font = '600 19px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('سلم التصحيح المعتمد', PAGE_W - PADDING, 114);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 35px "Cairo", "IBM Plex Sans Arabic", sans-serif';
    const headerTitle = rubric.title || `سلم تصحيح ${rubric.subject}`;
    ctx.fillText(headerTitle.slice(0, 56), PAGE_W - PADDING, 166);

    ctx.fillStyle = '#ecfdf5';
    ctx.font = '500 20px "IBM Plex Sans Arabic", sans-serif';
    const formattedExamDate = formatExamDateDisplay(rubric.examDate);
    const metaParts = [
      `المادة: ${rubric.subject}`,
      `الصف: ${rubric.gradeLevel}`,
      rubric.section ? `الشعبة: ${rubric.section}` : '',
      formattedExamDate ? `التاريخ: ${formattedExamDate}` : '',
      profile?.schoolName ? `المدرسة: ${profile.schoolName}` : '',
      profile?.teacherName ? `المدرس: ${profile.teacherName}` : '',
    ].filter(Boolean);
    ctx.fillText(metaParts.join('  ·  '), PAGE_W - PADDING, 218);

    // Left total marks pill in header
    drawRoundedRect(ctx, PADDING, 72, 175, 122, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#d1fae5';
    ctx.font = '600 20px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('المجموع الكلي', PADDING + 87.5, 114);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 40px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(`${totalMarks}`, PADDING + 87.5, 164);

    // Render each block
    let cursorY = HEADER_H + 34;
    for (const block of group) {
      if (block.kind === 'book_header') {
        drawRoundedRect(ctx, PADDING, cursorY, INNER_W, block.blockHeight, 10);
        ctx.fillStyle = '#ecfdf5';
        ctx.fill();
        ctx.strokeStyle = '#6ee7b7';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Right accent strip
        ctx.fillStyle = '#047857';
        ctx.fillRect(PAGE_W - PADDING - 8, cursorY + 4, 8, block.blockHeight - 8);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#064e3b';
        ctx.font = '700 27px "Cairo", "IBM Plex Sans Arabic", sans-serif';
        ctx.fillText(block.bookName, PAGE_W - PADDING - 24, cursorY + 38);
      } else if (block.kind === 'book_divider') {
        ctx.strokeStyle = '#047857';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(PADDING, cursorY + 8);
        ctx.lineTo(PAGE_W - PADDING, cursorY + 8);
        ctx.stroke();
      } else {
        drawRoundedRect(ctx, PADDING, cursorY, INNER_W, block.blockHeight, 14);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#cbd5e1';
        ctx.stroke();

        // Mark badge on the left side of the box
        drawRoundedRect(ctx, PADDING + 22, cursorY + 18, 135, 48, 10);
        ctx.fillStyle = '#ecfdf5';
        ctx.fill();
        ctx.strokeStyle = '#a7f3d0';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#065f46';
        ctx.font = '700 23px "IBM Plex Sans Arabic", sans-serif';
        ctx.fillText(`${block.maxMarks} درجة`, PADDING + 89.5, cursorY + 50);

        // Question title lines (right-aligned)
        ctx.textAlign = 'right';
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 26px "IBM Plex Sans Arabic", "Cairo", sans-serif';
        let lineY = cursorY + 46;
        for (const tl of block.titleLines) {
          ctx.fillText(tl, PAGE_W - PADDING - 24, lineY);
          lineY += 36;
        }

        if (block.answerLines.length > 0) {
          lineY += 6;
          ctx.fillStyle = '#334155';
          ctx.font = '400 22px "IBM Plex Sans Arabic", sans-serif';
          for (const al of block.answerLines) {
            ctx.fillText(al, PAGE_W - PADDING - 24, lineY);
            lineY += 31;
          }
        }

        if (block.notesLines.length > 0) {
          lineY += 4;
          ctx.fillStyle = '#475569';
          ctx.font = '400 21px "IBM Plex Sans Arabic", sans-serif';
          for (const nl of block.notesLines) {
            ctx.fillText(nl, PAGE_W - PADDING - 24, lineY);
            lineY += 30;
          }
        }
      }

      cursorY += block.blockHeight + 16;
    }

    // Footer bar
    const footerY = canvasH - FOOTER_H + 14;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PADDING, footerY);
    ctx.lineTo(PAGE_W - PADDING, footerY);
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#475569';
    ctx.font = '500 20px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(
      `عدد الأسئلة: ${rubric.questions.length}  ·  نسبة النجاح: ${rubric.passPercentage}%  ·  التاريخ: ${new Date().toLocaleDateString('ar-SY')}`,
      PAGE_W - PADDING,
      footerY + 40
    );

    ctx.textAlign = 'left';
    ctx.fillStyle = '#047857';
    ctx.font = '600 20px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(
      pages.length > 1
        ? `انتهت الأسئلة بالتوفيق للجميع · صفحة ${pageIdx + 1} من ${pages.length}`
        : 'انتهت الأسئلة بالتوفيق للجميع',
      PADDING,
      footerY + 40
    );

    return canvas;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('تعذر تحويل السلم إلى صورة.'));
    }, 'image/png');
  });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function generateRubricImageFile(
  rubric: Rubric,
  profile?: TeacherProfile
): Promise<{ file: File; previewUrl: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const canvases = buildRubricSheetCanvases(rubric, profile);
  // If multi-page, stitch into one tall crisp PNG image for WhatsApp photo sharing
  let finalCanvas = canvases[0];
  if (canvases.length > 1) {
    const totalH = canvases.reduce((sum, c) => sum + c.height, 0);
    const stitched = document.createElement('canvas');
    stitched.width = canvases[0].width;
    stitched.height = totalH;
    const sCtx = stitched.getContext('2d')!;
    let y = 0;
    for (const c of canvases) {
      sCtx.drawImage(c, 0, y);
      y += c.height;
    }
    finalCanvas = stitched;
  }

  const blob = await canvasToBlob(finalCanvas);
  const filename = `${sanitizeFileName(rubric.title || rubric.subject)}_سلم.png`;
  const file = new File([blob], filename, { type: 'image/png' });
  const previewUrl = finalCanvas.toDataURL('image/png');
  return { file, previewUrl };
}

export async function generateRubricPdfFile(
  rubric: Rubric,
  profile?: TeacherProfile
): Promise<File> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const canvases = buildRubricSheetCanvases(rubric, profile);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidthMm = pdf.internal.pageSize.getWidth();
  const pageHeightMm = pdf.internal.pageSize.getHeight();

  canvases.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/png');
    const ratio = Math.min(
      pageWidthMm / canvas.width,
      pageHeightMm / canvas.height
    );
    const renderW = canvas.width * ratio;
    const renderH = canvas.height * ratio;
    pdf.addImage(imgData, 'PNG', 0, 0, renderW, renderH);
  });

  const blob = pdf.output('blob');
  const filename = `${sanitizeFileName(rubric.title || rubric.subject)}_سلم.pdf`;
  return new File([blob], filename, { type: 'application/pdf' });
}

export async function shareOrDownloadFile(
  file: File,
  text: string
): Promise<'shared' | 'downloaded'> {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function'
  ) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'سلم - مصحح أوراق الامتحانات',
          text,
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      // Fall through to download
    }
  }

  triggerBlobDownload(file, file.name);
  return 'downloaded';
}

function isPrimarilyArabic(line: string): boolean {
  const arabicCount = (line.match(/[\u0600-\u06FF]/g) || []).length;
  const latinCount = (line.match(/[A-Za-z]/g) || []).length;
  return arabicCount >= latinCount;
}

function buildPrintedSheetCanvases(
  title: string,
  printedText: string,
  profile?: TeacherProfile
): HTMLCanvasElement[] {
  const PAGE_W = 1240;
  const PADDING = 56;
  const INNER_W = PAGE_W - PADDING * 2;
  const HEADER_H = 185;
  const FOOTER_H = 80;
  const MAX_PAGE_H = 1754;

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = PAGE_W;
  measureCanvas.height = 400;
  const mCtx = measureCanvas.getContext('2d')!;
  mCtx.font = '500 25px "IBM Plex Sans Arabic", "Cairo", sans-serif';

  interface WrappedParagraph {
    lines: string[];
    rtl: boolean;
    height: number;
  }

  const rawParagraphs = printedText.split(/\r?\n/);
  const paragraphs: WrappedParagraph[] = [];

  for (const raw of rawParagraphs) {
    const trimmed = raw.trim();
    if (!trimmed) {
      paragraphs.push({ lines: [''], rtl: true, height: 18 });
      continue;
    }
    const rtl = isPrimarilyArabic(trimmed);
    mCtx.direction = rtl ? 'rtl' : 'ltr';
    const lines = wrapRtlText(mCtx, trimmed, INNER_W - 44);
    paragraphs.push({
      lines,
      rtl,
      height: Math.max(1, lines.length) * 36 + 10,
    });
  }

  const pages: WrappedParagraph[][] = [];
  let currentGroup: WrappedParagraph[] = [];
  let usedY = HEADER_H + 40;

  for (const para of paragraphs) {
    if (currentGroup.length > 0 && usedY + para.height + FOOTER_H + 24 > MAX_PAGE_H) {
      pages.push(currentGroup);
      currentGroup = [para];
      usedY = HEADER_H + 40 + para.height;
    } else {
      currentGroup.push(para);
      usedY += para.height;
    }
  }
  if (currentGroup.length > 0 || pages.length === 0) {
    pages.push(currentGroup);
  }

  return pages.map((group, pageIdx) => {
    const bodyHeight = group.reduce((s, p) => s + p.height, 0);
    const canvasH = Math.max(760, Math.min(MAX_PAGE_H, HEADER_H + 48 + bodyHeight + FOOTER_H + 28));

    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, PAGE_W, canvasH);

    ctx.fillStyle = '#047857';
    ctx.fillRect(0, 0, PAGE_W, HEADER_H);

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#d1fae5';
    ctx.font = '600 22px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('سلم - مصحح أوراق الامتحانات · تحويل الخط اليدوي إلى خط طباعة', PAGE_W - PADDING, 54);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 36px "Cairo", "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText((title || 'ورقة مطبوعة').slice(0, 58), PAGE_W - PADDING, 108);

    ctx.fillStyle = '#ecfdf5';
    ctx.font = '500 22px "IBM Plex Sans Arabic", sans-serif';
    const meta = [
      profile?.teacherName ? `المدرس: ${profile.teacherName}` : '',
      profile?.schoolName ? `المدرسة: ${profile.schoolName}` : '',
      `التاريخ: ${new Date().toLocaleDateString('ar-SY')}`,
    ].filter(Boolean);
    ctx.fillText(meta.join('  ·  '), PAGE_W - PADDING, 152);

    // Paper sheet container
    const boxTop = HEADER_H + 26;
    const boxHeight = canvasH - boxTop - FOOTER_H;
    drawRoundedRect(ctx, PADDING, boxTop, INNER_W, boxHeight, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.stroke();

    let cursorY = boxTop + 44;
    ctx.font = '500 25px "IBM Plex Sans Arabic", "Cairo", sans-serif';

    for (const para of group) {
      if (para.lines.length === 1 && para.lines[0] === '') {
        cursorY += para.height;
        continue;
      }
      ctx.direction = para.rtl ? 'rtl' : 'ltr';
      ctx.textAlign = para.rtl ? 'right' : 'left';
      ctx.fillStyle = '#0f172a';
      const xPos = para.rtl ? PAGE_W - PADDING - 26 : PADDING + 26;

      for (const line of para.lines) {
        ctx.fillText(line, xPos, cursorY);
        cursorY += 36;
      }
      cursorY += 10;
    }

    const footerY = canvasH - FOOTER_H + 20;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#475569';
    ctx.font = '500 20px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText('سلم - مصحح أوراق الامتحانات · محوّل الخط اليدوي إلى خط طباعة', PAGE_W - PADDING, footerY + 26);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#047857';
    ctx.font = '600 20px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(
      pages.length > 1 ? `صفحة ${pageIdx + 1} من ${pages.length}` : 'انتهت الأسئلة بالتوفيق للجميع',
      PADDING,
      footerY + 26
    );

    return canvas;
  });
}

export async function generatePrintedSheetImageFile(
  title: string,
  printedText: string,
  profile?: TeacherProfile
): Promise<{ file: File; previewUrl: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const canvases = buildPrintedSheetCanvases(title, printedText, profile);
  let finalCanvas = canvases[0];
  if (canvases.length > 1) {
    const totalH = canvases.reduce((sum, c) => sum + c.height, 0);
    const stitched = document.createElement('canvas');
    stitched.width = canvases[0].width;
    stitched.height = totalH;
    const sCtx = stitched.getContext('2d')!;
    let y = 0;
    for (const c of canvases) {
      sCtx.drawImage(c, 0, y);
      y += c.height;
    }
    finalCanvas = stitched;
  }
  const blob = await canvasToBlob(finalCanvas);
  const filename = `${sanitizeFileName(title || 'نص_مطبوع')}_مطبوع.png`;
  return {
    file: new File([blob], filename, { type: 'image/png' }),
    previewUrl: finalCanvas.toDataURL('image/png'),
  };
}

export async function generatePrintedSheetPdfFile(
  title: string,
  printedText: string,
  profile?: TeacherProfile
): Promise<File> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const canvases = buildPrintedSheetCanvases(title, printedText, profile);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidthMm = pdf.internal.pageSize.getWidth();
  const pageHeightMm = pdf.internal.pageSize.getHeight();

  canvases.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/png');
    const ratio = Math.min(pageWidthMm / canvas.width, pageHeightMm / canvas.height);
    pdf.addImage(imgData, 'PNG', 0, 0, canvas.width * ratio, canvas.height * ratio);
  });

  const blob = pdf.output('blob');
  const filename = `${sanitizeFileName(title || 'نص_مطبوع')}_مطبوع.pdf`;
  return new File([blob], filename, { type: 'application/pdf' });
}

export interface A4ExamQuestionItem {
  id: string;
  title: string;
  maxMarks: number;
  modelAnswer?: string;
  bookName?: string;
}

export interface A4ExamParagraphSection {
  id: string;
  paragraphNumber?: number;
  title: string;
  bookName?: string;
  bodyText: string;
  direction?: 'auto' | 'rtl' | 'ltr';
  questions: A4ExamQuestionItem[];
}

export interface A4ExamSheetInput {
  schoolName?: string;
  examTitle: string;
  subject: string;
  gradeLevel: string;
  section?: string;
  examDate?: string;
  duration?: string;
  sheetDirection?: 'auto' | 'rtl' | 'ltr';
  sections: A4ExamParagraphSection[];
}

export interface GroupedExamBookSection {
  bookName: string;
  entries: Array<{
    id: string;
    paragraphIndex: number;
    title: string;
    bodyText: string;
    direction?: 'auto' | 'rtl' | 'ltr';
    questions: A4ExamQuestionItem[];
  }>;
}

export function groupExamSectionsByBook(
  sections: A4ExamParagraphSection[]
): GroupedExamBookSection[] {
  const groups: GroupedExamBookSection[] = [];
  const groupIndexByBook = new Map<string, number>();

  const ensureGroup = (bookName: string): GroupedExamBookSection => {
    if (groupIndexByBook.has(bookName)) {
      return groups[groupIndexByBook.get(bookName)!];
    }
    const created: GroupedExamBookSection = { bookName, entries: [] };
    groupIndexByBook.set(bookName, groups.length);
    groups.push(created);
    return created;
  };

  sections.forEach((sec, secIdx) => {
    const paraNum = sec.paragraphNumber ?? secIdx + 1;
    const firstQBook =
      sec.questions.find((q) => (q.bookName || '').trim())?.bookName?.trim() || '';
    const secBook = (sec.bookName || '').trim() || firstQBook;
    const hasBody = Boolean((sec.bodyText || '').trim());

    if (sec.questions.length === 0) {
      if (hasBody) {
        ensureGroup(secBook).entries.push({
          id: `${sec.id}-${secBook || 'gen'}`,
          paragraphIndex: paraNum,
          title: sec.title,
          bodyText: sec.bodyText,
          direction: sec.direction,
          questions: [],
        });
      }
      return;
    }

    // Group questions in this paragraph by their effective book
    const qsByBook = new Map<string, A4ExamQuestionItem[]>();
    const bookOrderInSec: string[] = [];
    for (const q of sec.questions) {
      const effBook = (q.bookName || sec.bookName || '').trim();
      if (!qsByBook.has(effBook)) {
        qsByBook.set(effBook, []);
        bookOrderInSec.push(effBook);
      }
      qsByBook.get(effBook)!.push(q);
    }

    let bodyAssigned = false;
    // If the section has body text and secBook matches one of the buckets, attach body to that bucket first
    if (hasBody && qsByBook.has(secBook)) {
      ensureGroup(secBook).entries.push({
        id: `${sec.id}-${secBook || 'gen'}`,
        paragraphIndex: paraNum,
        title: sec.title,
        bodyText: sec.bodyText,
        direction: sec.direction,
        questions: qsByBook.get(secBook) || [],
      });
      bodyAssigned = true;
    } else if (hasBody) {
      ensureGroup(secBook).entries.push({
        id: `${sec.id}-passage`,
        paragraphIndex: paraNum,
        title: sec.title,
        bodyText: sec.bodyText,
        direction: sec.direction,
        questions: [],
      });
      bodyAssigned = true;
    }

    for (const bk of bookOrderInSec) {
      if (bodyAssigned && bk === secBook) continue;
      ensureGroup(bk).entries.push({
        id: `${sec.id}-${bk || 'gen'}`,
        paragraphIndex: paraNum,
        title: sec.title,
        bodyText: '',
        direction: sec.direction,
        questions: qsByBook.get(bk) || [],
      });
    }
  });

  // Named books first, general/unassigned questions last if mixed
  const named = groups.filter((g) => g.bookName !== '');
  const unnamed = groups.filter((g) => g.bookName === '');
  return [...named, ...unnamed];
}

export function resolveSheetIsRtl(exam: A4ExamSheetInput): boolean {
  if (exam.sheetDirection === 'rtl') return true;
  if (exam.sheetDirection === 'ltr') return false;
  const subj = (exam.subject || '').trim();
  if (subj.includes('الإنكليزية') || subj.includes('الإنجليزية') || subj.includes('الفرنسية')) {
    return false;
  }
  return true;
}

export function formatA4ExamAsText(
  exam: A4ExamSheetInput,
  profile?: TeacherProfile
): string {
  const totalMarks = exam.sections.reduce(
    (sum, sec) =>
      sum + sec.questions.reduce((qs, q) => qs + Number(q.maxMarks || 0), 0),
    0
  );
  const effectiveSchool = exam.schoolName?.trim() || profile?.schoolName?.trim();
  const formattedExamDate = formatExamDateDisplay(exam.examDate);

  const lines: string[] = [
    `*الجمهورية العربية السورية*`,
    `*مديرية التربية*`,
    `*${exam.examTitle || `ورقة امتحان ${exam.subject}`}*`,
    ...(effectiveSchool ? [`المدرسة: ${effectiveSchool}`] : []),
    `المادة: ${exam.subject} | الصف: ${exam.gradeLevel}${exam.section ? ` | الشعبة: ${exam.section}` : ''}${formattedExamDate ? ` | التاريخ: ${formattedExamDate}` : ''}`,
    `${exam.duration ? `المدة: ${exam.duration} | ` : ''}المجموع الكلي: *${totalMarks} علامة*`,
  ];

  if (profile?.teacherName) {
    lines.push(`المدرس: ${profile.teacherName}`);
  }

  let qCounter = 0;
  const bookGroups = groupExamSectionsByBook(exam.sections);
  bookGroups.forEach((group) => {
    if (group.bookName) {
      lines.push('', `*📚 ${group.bookName}*`);
    }
    group.entries.forEach((entry) => {
      if (entry.bodyText.trim()) {
        lines.push('');
        lines.push(
          `*الفقرة (${entry.paragraphIndex})${entry.title ? `: ${entry.title}` : ''}*`
        );
        lines.push(entry.bodyText.trim());
      }
      if (entry.questions.length > 0) {
        if (entry.bodyText.trim()) lines.push('', '*الأسئلة:*');
        entry.questions.forEach((q) => {
          qCounter += 1;
          lines.push(`${qCounter}. ${q.title}  *(${q.maxMarks} علامة)*`);
        });
      }
    });
    if (group.bookName) {
      lines.push('───────────────────────');
    }
  });

  lines.push('', '━━━━━━━━━━━━━━━', '*انتهت الأسئلة بالتوفيق للجميع*');
  return lines.join('\n');
}

function buildA4ExamCanvases(
  exam: A4ExamSheetInput,
  profile?: TeacherProfile
): HTMLCanvasElement[] {
  const PAGE_W = 1240;
  const PADDING = 54;
  const INNER_W = PAGE_W - PADDING * 2;
  const HEADER_H = 296;
  const FOOTER_H = 74;
  const MAX_PAGE_H = 1754; // Exact A4 portrait proportions

  const mCanvas = document.createElement('canvas');
  mCanvas.width = PAGE_W;
  mCanvas.height = 400;
  const mCtx = mCanvas.getContext('2d')!;

  const sheetIsRtl = resolveSheetIsRtl(exam);
  const effectiveSchool =
    exam.schoolName?.trim() || profile?.schoolName?.trim() || 'المدرسة';
  const effectiveDuration = (exam.duration || '').trim() || 'ساعة واحدة';

  const totalMarks = exam.sections.reduce(
    (sum, sec) =>
      sum + sec.questions.reduce((qs, q) => qs + Number(q.maxMarks || 0), 0),
    0
  );

  type BlockItem =
    | {
        kind: 'book_header';
        bookName: string;
        rtl: boolean;
        height: number;
      }
    | {
        kind: 'passage';
        index: number;
        title: string;
        titleRtl: boolean;
        bodyLines: Array<{ text: string; rtl: boolean }>;
        height: number;
      }
    | {
        kind: 'question';
        globalOrder: number;
        textLines: string[];
        rtl: boolean;
        maxMarks: number;
        height: number;
      }
    | {
        kind: 'book_divider';
        height: number;
      }
    | {
        kind: 'closing';
        height: number;
      };

  const blocks: BlockItem[] = [];
  let globalOrder = 0;
  const bookGroups = groupExamSectionsByBook(exam.sections);

  for (const group of bookGroups) {
    if (group.bookName) {
      blocks.push({
        kind: 'book_header',
        bookName: group.bookName,
        rtl: isPrimarilyArabic(group.bookName),
        height: 54,
      });
    }

    for (const sec of group.entries) {
      const titleRtl = sec.title
        ? isPrimarilyArabic(sec.title)
        : sheetIsRtl;
      const rawBodyLines = (sec.bodyText || '').split(/\r?\n/);
      const wrappedBody: Array<{ text: string; rtl: boolean }> = [];
      mCtx.font = '400 22px "IBM Plex Sans Arabic", "Cairo", sans-serif';

      for (const raw of rawBodyLines) {
        const trimmed = raw.trim();
        if (!trimmed) {
          wrappedBody.push({ text: '', rtl: sheetIsRtl });
          continue;
        }
        const rtl = isPrimarilyArabic(trimmed);
        mCtx.direction = rtl ? 'rtl' : 'ltr';
        const parts = wrapRtlText(mCtx, trimmed, INNER_W - 52);
        for (const p of parts) {
          wrappedBody.push({ text: p, rtl });
        }
      }

      if ((sec.bodyText || '').trim()) {
        const bodyHeight = wrappedBody.reduce(
          (s, l) => s + (l.text === '' ? 14 : 31),
          0
        );
        const passageHeight = 70 + bodyHeight + 24;

        blocks.push({
          kind: 'passage',
          index: sec.paragraphIndex,
          title:
            sec.title ||
            (titleRtl
              ? `النص (${sec.paragraphIndex})`
              : `Passage ${sec.paragraphIndex}`),
          titleRtl,
          bodyLines: wrappedBody,
          height: passageHeight,
        });
      }

      mCtx.font = '600 24px "IBM Plex Sans Arabic", "Cairo", sans-serif';
      for (const q of sec.questions) {
        globalOrder += 1;
        const rtl = q.title.trim() ? isPrimarilyArabic(q.title) : sheetIsRtl;
        const prefix = rtl ? `س${globalOrder}: ` : `${globalOrder}. `;
        mCtx.direction = rtl ? 'rtl' : 'ltr';
        const lines = wrapRtlText(
          mCtx,
          `${prefix}${q.title}`,
          INNER_W - 195
        );
        const qHeight = Math.max(66, 26 + lines.length * 33 + 18);
        blocks.push({
          kind: 'question',
          globalOrder,
          textLines: lines,
          rtl,
          maxMarks: Number(q.maxMarks || 0),
          height: qHeight,
        });
      }
    }

    if (group.bookName) {
      blocks.push({
        kind: 'book_divider',
        height: 18,
      });
    }
  }

  if (blocks.length > 0) {
    blocks.push({
      kind: 'closing',
      height: 62,
    });
  }

  // Paginate cleanly across A4 sheets
  const pages: BlockItem[][] = [];
  let current: BlockItem[] = [];
  let cursor = HEADER_H + 28;

  for (const b of blocks) {
    const startThreshold = pages.length === 0 ? HEADER_H + 28 : 90;
    if (current.length > 0 && cursor + b.height + 14 + FOOTER_H > MAX_PAGE_H) {
      pages.push(current);
      current = [b];
      cursor = 90 + b.height + 14;
    } else {
      if (current.length === 0) cursor = startThreshold;
      current.push(b);
      cursor += b.height + 14;
    }
  }
  if (current.length > 0 || pages.length === 0) {
    pages.push(current);
  }

  return pages.map((pageBlocks, pageIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = MAX_PAGE_H;
    const ctx = canvas.getContext('2d')!;

    // White A4 background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE_W, MAX_PAGE_H);

    // Outer A4 frame
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, PAGE_W - 48, MAX_PAGE_H - 48);

    let y = 24;

    if (pageIdx === 0) {
      // Official A4 Exam Header Box
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(24, 24, PAGE_W - 48, HEADER_H - 24);
      ctx.strokeStyle = '#047857';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(24, HEADER_H);
      ctx.lineTo(PAGE_W - 24, HEADER_H);
      ctx.stroke();

      const headerX = sheetIsRtl ? PAGE_W - PADDING : PADDING;
      const stampX = sheetIsRtl ? PADDING : PAGE_W - PADDING - 178;

      ctx.direction = sheetIsRtl ? 'rtl' : 'ltr';
      ctx.textAlign = sheetIsRtl ? 'right' : 'left';

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 24px "Cairo", "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText('الجمهورية العربية السورية', headerX, 60);

      ctx.fillStyle = '#047857';
      ctx.font = '700 20px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText('مديرية التربية', headerX, 92);

      ctx.fillStyle = '#334155';
      ctx.font = '600 20px "IBM Plex Sans Arabic", sans-serif';
      const topMeta = [
        effectiveSchool,
        profile?.teacherName ? `المدرس: ${profile.teacherName}` : '',
      ]
        .filter(Boolean)
        .join('   ·   ');
      ctx.fillText(topMeta, headerX, 124);

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 32px "Cairo", "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(
        (exam.examTitle || `ورقة امتحان — ${exam.subject}`).slice(0, 56),
        headerX,
        172
      );

      const formattedExamDate = formatExamDateDisplay(exam.examDate);
      const dateLabel = sheetIsRtl
        ? `التاريخ: ${formattedExamDate || '.... / .... / 202'}`
        : `Date: ${formattedExamDate || '.... / .... / 202'}`;

      ctx.fillStyle = '#334155';
      ctx.font = '500 19px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(
        sheetIsRtl
          ? `المادة: ${exam.subject}  ·  الصف: ${exam.gradeLevel}  ·  المدة: ${effectiveDuration}  ·  ${dateLabel}`
          : `Subject: ${exam.subject}  ·  Grade: ${exam.gradeLevel}  ·  Duration: ${effectiveDuration}  ·  ${dateLabel}`,
        headerX,
        214
      );

      ctx.fillStyle = '#475569';
      ctx.font = '500 19px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(
        sheetIsRtl
          ? 'اسم الطالب: ......................................    الرقم الامتحاني: ................'
          : 'Student Name: ....................................   Exam No: ..............',
        headerX,
        256
      );

      // Total Marks Stamp
      drawRoundedRect(ctx, stampX, 72, 178, 132, 12);
      ctx.fillStyle = '#ecfdf5';
      ctx.fill();
      ctx.strokeStyle = '#047857';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.direction = 'rtl';
      ctx.fillStyle = '#065f46';
      ctx.font = '600 18px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText('مجموع العلامات', stampX + 89, 110);
      ctx.fillStyle = '#047857';
      ctx.font = '700 38px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(`${totalMarks}`, stampX + 89, 160);
      ctx.fillStyle = '#065f46';
      ctx.font = '600 15px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText('علامة', stampX + 89, 186);

      y = HEADER_H + 28;
    } else {
      ctx.direction = sheetIsRtl ? 'rtl' : 'ltr';
      ctx.textAlign = sheetIsRtl ? 'right' : 'left';
      ctx.fillStyle = '#475569';
      ctx.font = '600 20px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText(
        `${exam.examTitle || exam.subject} — تابع صفحة ${pageIdx + 1}`,
        sheetIsRtl ? PAGE_W - PADDING : PADDING,
        62
      );
      y = 90;
    }

    for (const block of pageBlocks) {
      if (block.kind === 'book_header') {
        drawRoundedRect(ctx, PADDING, y, INNER_W, block.height, 10);
        ctx.fillStyle = '#ecfdf5';
        ctx.fill();
        ctx.strokeStyle = '#6ee7b7';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#047857';
        if (block.rtl) {
          ctx.fillRect(PAGE_W - PADDING - 8, y + 4, 8, block.height - 8);
        } else {
          ctx.fillRect(PADDING, y + 4, 8, block.height - 8);
        }

        ctx.direction = block.rtl ? 'rtl' : 'ltr';
        ctx.textAlign = block.rtl ? 'right' : 'left';
        ctx.fillStyle = '#064e3b';
        ctx.font = '700 26px "Cairo", "IBM Plex Sans Arabic", sans-serif';
        ctx.fillText(
          block.bookName,
          block.rtl ? PAGE_W - PADDING - 22 : PADDING + 22,
          y + 36
        );
      } else if (block.kind === 'book_divider') {
        ctx.strokeStyle = '#047857';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(PADDING, y + 7);
        ctx.lineTo(PAGE_W - PADDING, y + 7);
        ctx.stroke();
      } else if (block.kind === 'passage') {
        drawRoundedRect(ctx, PADDING, y, INNER_W, block.height, 12);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.direction = block.titleRtl ? 'rtl' : 'ltr';
        ctx.textAlign = block.titleRtl ? 'right' : 'left';
        ctx.fillStyle = '#047857';
        ctx.font = '700 24px "Cairo", "IBM Plex Sans Arabic", sans-serif';
        const titleLabel = block.titleRtl
          ? `الفقرة (${block.index}): ${block.title}`
          : `Passage ${block.index}: ${block.title}`;
        ctx.fillText(
          titleLabel,
          block.titleRtl ? PAGE_W - PADDING - 22 : PADDING + 22,
          y + 38
        );

        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(PADDING + 18, y + 52);
        ctx.lineTo(PAGE_W - PADDING - 18, y + 52);
        ctx.stroke();

        let lineY = y + 82;
        ctx.font = '400 22px "IBM Plex Sans Arabic", "Cairo", sans-serif';
        ctx.fillStyle = '#0f172a';
        for (const line of block.bodyLines) {
          if (line.text === '') {
            lineY += 14;
            continue;
          }
          ctx.direction = line.rtl ? 'rtl' : 'ltr';
          ctx.textAlign = line.rtl ? 'right' : 'left';
          ctx.fillText(
            line.text,
            line.rtl ? PAGE_W - PADDING - 24 : PADDING + 24,
            lineY
          );
          lineY += 31;
        }
      } else if (block.kind === 'question') {
        drawRoundedRect(ctx, PADDING, y, INNER_W, block.height, 10);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Mark pill badge on the trailing side (left for RTL, right for LTR)
        const markBoxX = block.rtl ? PADDING + 16 : PAGE_W - PADDING - 156;
        drawRoundedRect(ctx, markBoxX, y + 14, 140, 38, 8);
        ctx.fillStyle = '#ecfdf5';
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.direction = 'rtl';
        ctx.fillStyle = '#065f46';
        ctx.font = '700 19px "IBM Plex Sans Arabic", sans-serif';
        ctx.fillText(`(${block.maxMarks} علامة)`, markBoxX + 70, y + 40);

        ctx.direction = block.rtl ? 'rtl' : 'ltr';
        ctx.textAlign = block.rtl ? 'right' : 'left';
        ctx.fillStyle = '#0f172a';
        ctx.font = '600 23px "IBM Plex Sans Arabic", "Cairo", sans-serif';
        let qY = y + 38;
        for (const tl of block.textLines) {
          ctx.fillText(
            tl,
            block.rtl ? PAGE_W - PADDING - 20 : PADDING + 20,
            qY
          );
          qY += 33;
        }
      } else if (block.kind === 'closing') {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(PADDING + 120, y + 10);
        ctx.lineTo(PAGE_W - PADDING - 120, y + 10);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#065f46';
        ctx.font = '700 24px "Cairo", "IBM Plex Sans Arabic", sans-serif';
        ctx.fillText('انتهت الأسئلة بالتوفيق للجميع', PAGE_W / 2, y + 48);
      }

      y += block.height + 14;
    }

    // Footer at bottom of A4 page
    const fY = MAX_PAGE_H - 42;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748b';
    ctx.font = '500 18px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(
      'ورقة امتحان رسمية · مقاس A4',
      PAGE_W - PADDING,
      fY
    );
    ctx.textAlign = 'left';
    ctx.fillStyle = '#047857';
    ctx.font = '600 18px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(`صفحة ${pageIdx + 1} من ${pages.length}`, PADDING, fY);

    return canvas;
  });
}

export async function generateA4ExamImageFile(
  exam: A4ExamSheetInput,
  profile?: TeacherProfile
): Promise<{ file: File; previewUrl: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const canvases = buildA4ExamCanvases(exam, profile);
  let finalCanvas = canvases[0];
  if (canvases.length > 1) {
    const totalH = canvases.reduce((sum, c) => sum + c.height, 0);
    const stitched = document.createElement('canvas');
    stitched.width = canvases[0].width;
    stitched.height = totalH;
    const sCtx = stitched.getContext('2d')!;
    let y = 0;
    for (const c of canvases) {
      sCtx.drawImage(c, 0, y);
      y += c.height;
    }
    finalCanvas = stitched;
  }
  const blob = await canvasToBlob(finalCanvas);
  const filename = `${sanitizeFileName(exam.examTitle || exam.subject)}_A4.png`;
  return {
    file: new File([blob], filename, { type: 'image/png' }),
    previewUrl: finalCanvas.toDataURL('image/png'),
  };
}

export async function generateA4ExamPdfFile(
  exam: A4ExamSheetInput,
  profile?: TeacherProfile
): Promise<File> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const canvases = buildA4ExamCanvases(exam, profile);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidthMm = pdf.internal.pageSize.getWidth();
  const pageHeightMm = pdf.internal.pageSize.getHeight();

  canvases.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, pageWidthMm, pageHeightMm);
  });

  const blob = pdf.output('blob');
  const filename = `${sanitizeFileName(exam.examTitle || exam.subject)}_A4.pdf`;
  return new File([blob], filename, { type: 'application/pdf' });
}

export async function downloadA4ExamImageFile(
  exam: A4ExamSheetInput,
  profile?: TeacherProfile
): Promise<{ file: File; previewUrl: string }> {
  const { file, previewUrl } = await generateA4ExamImageFile(exam, profile);
  triggerBlobDownload(file, file.name);
  return { file, previewUrl };
}

export async function downloadA4ExamPdfFile(
  exam: A4ExamSheetInput,
  profile?: TeacherProfile
): Promise<File> {
  const file = await generateA4ExamPdfFile(exam, profile);
  triggerBlobDownload(file, file.name);
  return file;
}



