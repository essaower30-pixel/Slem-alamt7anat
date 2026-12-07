import React from 'react';

interface BidiTextProps {
  text: string;
  inline?: boolean;
  forceRtl?: boolean;
  direction?: 'auto' | 'rtl' | 'ltr';
  className?: string;
}

const LTR_CORE = `[A-Za-z0-9_.,:;+\\-*/=^()[\\]{}%°²³√∑≤≥≠×÷<>→←↔]`;
const LTR_END = `[A-Za-z0-9)\\]%°²³}]`;

// Matches Latin words/phrases/equations (including leading digits like 2x or (B))
// as well as multi-operand numeric equations like 25 + 15 = 40 without swallowing Arabic text.
const LTR_RUN_SOURCE = `(?:\\(\\s*)?(?:\\d+(?:\\.\\d+)?\\s*)?[A-Za-z](?:${LTR_CORE}*${LTR_END})?(?:\\s+[+\\-*/=^×÷<>→←↔A-Za-z0-9(](?:${LTR_CORE}*${LTR_END})?)*|\\d+(?:\\.\\d+)?(?:\\s*[+\\-*/=^×÷≤≥≠<>→←↔]\\s*\\d+(?:\\.\\d+)?)+`;

function renderSegmentedRtlLine(line: string): React.ReactNode {
  if (!line) return null;
  const regex = new RegExp(LTR_RUN_SOURCE, 'g');
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    nodes.push(
      <bdi
        key={`ltr-${keyIdx++}`}
        dir="ltr"
        className="bidi-ltr-run px-0.5"
      >
        {token}
      </bdi>
    );
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : line;
}

export const BidiText: React.FC<BidiTextProps> = ({
  text,
  inline = false,
  forceRtl = false,
  direction = 'rtl',
  className = '',
}) => {
  if (!text) return null;

  if (direction === 'ltr') {
    if (inline) {
      return (
        <bdi dir="ltr" className={`bidi-ltr-run ${className}`.trim()}>
          {text}
        </bdi>
      );
    }
    return (
      <div dir="ltr" className={`bidi-ltr-block whitespace-pre-wrap ${className}`.trim()}>
        {text}
      </div>
    );
  }

  if (inline) {
    return (
      <span dir="rtl" className={`bidi-rtl-block ${className}`.trim()}>
        {renderSegmentedRtlLine(text)}
      </span>
    );
  }

  const lines = text.split(/\r?\n/);

  return (
    <div
      dir="rtl"
      className={`bidi-rtl-block space-y-1.5 ${className}`.trim()}
    >
      {lines.map((line, idx) => {
        if (!line.trim()) {
          return <div key={`empty-${idx}`} className="h-2.5" aria-hidden="true" />;
        }
        const hasArabic = /[\u0600-\u06FF]/.test(line);
        const hasLatin = /[A-Za-z]/.test(line);

        if (!forceRtl && direction === 'auto' && !hasArabic && hasLatin) {
          return (
            <div key={`line-${idx}`} dir="ltr" className="bidi-ltr-block">
              {line}
            </div>
          );
        }

        return (
          <div key={`line-${idx}`} dir="rtl" className="bidi-rtl-block">
            {renderSegmentedRtlLine(line)}
          </div>
        );
      })}
    </div>
  );
};
