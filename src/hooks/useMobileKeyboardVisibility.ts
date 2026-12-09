import { useEffect, useState } from 'react';

const NON_TEXT_INPUT_TYPES = new Set([
  'hidden',
  'file',
  'checkbox',
  'radio',
  'range',
  'button',
  'submit',
  'reset',
  'color',
  'image',
]);

export function getFocusableTextField(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  if (target instanceof HTMLTextAreaElement) {
    return target.disabled || target.readOnly ? null : target;
  }
  if (target instanceof HTMLSelectElement) {
    return target.disabled ? null : target;
  }
  if (target instanceof HTMLInputElement) {
    if (target.disabled || target.readOnly) return null;
    const type = (target.type || 'text').toLowerCase();
    return NON_TEXT_INPUT_TYPES.has(type) ? null : target;
  }
  if (target.isContentEditable) {
    return target;
  }
  return null;
}

function getScrollableParents(el: HTMLElement): HTMLElement[] {
  const parents: HTMLElement[] = [];
  let cur: HTMLElement | null = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      cur.scrollHeight > cur.clientHeight + 6
    ) {
      parents.push(cur);
    }
    cur = cur.parentElement;
  }
  return parents;
}

function getStickyHeaderBottom(): number {
  const header = document.querySelector('header');
  if (!header) return 0;
  const style = window.getComputedStyle(header);
  if (style.position !== 'sticky' && style.position !== 'fixed') return 0;
  const rect = header.getBoundingClientRect();
  return rect.bottom > 0 ? rect.bottom : 0;
}

export function ensureFieldVisible(
  el: HTMLElement,
  behavior: ScrollBehavior = 'smooth',
  onlyIfClipped = false
): void {
  if (!el.isConnected) return;

  const isMobileLike =
    window.innerWidth < 1024 ||
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);

  // 1. Scroll any scrollable inner parent containers (e.g., inside modals) first
  const scrollableParents = getScrollableParents(el);
  for (const container of scrollableParents) {
    const cRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const topTarget = Math.min(64, Math.max(24, cRect.height * 0.18));
    const bottomSafe = isMobileLike
      ? cRect.top + Math.min(cRect.height - 20, cRect.height * 0.52)
      : cRect.bottom - 20;

    if (elRect.top < cRect.top + 14 || elRect.bottom > bottomSafe) {
      const delta = elRect.top - (cRect.top + topTarget);
      if (Math.abs(delta) > 4) {
        container.scrollBy({ top: delta, behavior });
      }
    }
  }

  // 2. Scroll the main window / visualViewport so the field & its label sit clearly above the keyboard
  const vv = window.visualViewport;
  const vvTop = vv ? vv.offsetTop : 0;
  const vvHeight = vv ? vv.height : window.innerHeight;
  const keyboardShrankViewport =
    vv !== null && vv !== undefined && window.innerHeight - vv.height > 70;

  const headerBottom = getStickyHeaderBottom();
  const topClearance = Math.max(12, headerBottom - vvTop);
  const rect = el.getBoundingClientRect();

  // Keep space above the input so its <label> stays visible too
  const labelAllowance = Math.min(34, Math.max(14, vvHeight * 0.08));
  const safeTop = vvTop + topClearance + labelAllowance;

  // On mobile, if the browser/iframe didn't shrink visualViewport, reserve bottom 48% for virtual keyboard
  const safeBottom = isMobileLike
    ? keyboardShrankViewport
      ? vvTop + vvHeight - 24
      : vvTop + Math.min(vvHeight - 24, vvHeight * 0.50)
    : vvTop + vvHeight - 24;

  const isAboveTop = rect.top < vvTop + topClearance + 6;
  const isCoveredBottom = rect.bottom > safeBottom;

  if (!isAboveTop && !isCoveredBottom) {
    return;
  }

  if (onlyIfClipped && rect.top >= vvTop + topClearance + 4 && rect.bottom <= vvTop + vvHeight - 16) {
    if (!isMobileLike || !isCoveredBottom) return;
  }

  const desiredTop =
    rect.height > vvHeight * 0.45
      ? vvTop + topClearance + 14
      : safeTop;

  const scrollDelta = rect.top - desiredTop;
  if (Math.abs(scrollDelta) > 4) {
    window.scrollBy({ top: scrollDelta, behavior });
  }
}

export function useMobileKeyboardVisibility(): boolean {
  const [isTypingField, setIsTypingField] = useState(false);

  useEffect(() => {
    let blurTimer: number | null = null;
    const adjustTimers: number[] = [];

    const clearAdjustTimers = () => {
      while (adjustTimers.length > 0) {
        const id = adjustTimers.pop();
        if (id !== undefined) window.clearTimeout(id);
      }
    };

    const scheduleEnsureVisible = (el: HTMLElement) => {
      clearAdjustTimers();
      adjustTimers.push(
        window.setTimeout(() => ensureFieldVisible(el, 'smooth'), 60),
        window.setTimeout(() => ensureFieldVisible(el, 'smooth'), 260),
        window.setTimeout(() => ensureFieldVisible(el, 'auto'), 520)
      );
    };

    const handleFocusIn = (e: FocusEvent) => {
      const field = getFocusableTextField(e.target);
      if (!field) return;

      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }

      setIsTypingField(true);
      document.body.classList.add('is-typing-field');
      scheduleEnsureVisible(field);
    };

    const handleFocusOut = () => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
      }
      blurTimer = window.setTimeout(() => {
        const active = getFocusableTextField(document.activeElement);
        if (!active) {
          setIsTypingField(false);
          document.body.classList.remove('is-typing-field');
        }
      }, 180);
    };

    const handleInput = (e: Event) => {
      const field = getFocusableTextField(e.target);
      if (!field) return;
      ensureFieldVisible(field, 'auto', true);
    };

    const handleViewportResize = () => {
      const vv = window.visualViewport;
      if (vv) {
        const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        document.documentElement.style.setProperty('--keyboard-inset', `${inset}px`);
      }
      const active = getFocusableTextField(document.activeElement);
      if (active) {
        window.requestAnimationFrame(() => ensureFieldVisible(active, 'auto'));
      }
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    document.addEventListener('input', handleInput, true);
    window.visualViewport?.addEventListener('resize', handleViewportResize);

    return () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      clearAdjustTimers();
      document.body.classList.remove('is-typing-field');
      document.documentElement.style.removeProperty('--keyboard-inset');
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      document.removeEventListener('input', handleInput, true);
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
    };
  }, []);

  return isTypingField;
}
