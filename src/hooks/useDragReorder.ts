import React, { useCallback, useEffect, useRef, useState } from 'react';

interface UseDragReorderOptions {
  itemCount: number;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onDragStateChange?: (isDragging: boolean) => void;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
}

interface ContentRowRect {
  top: number;
  height: number;
  centerY: number;
}

interface ActiveDragSession {
  activeIndex: number;
  currentIndex: number;
  startClientY: number;
  lastClientY: number;
  startScrollTop: number;
  itemHeight: number;
  rects: ContentRowRect[];
  scrollEl: HTMLElement | null;
}

const EDGE_SCROLL_ZONE_PX = 80;
const MIN_SCROLL_SPEED_PX = 2.5;
const MAX_SCROLL_SPEED_PX = 18;

/**
 * Finds the nearest vertically scrollable ancestor if no explicit scrollContainerRef was passed.
 */
function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement || null;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      node.scrollHeight > node.clientHeight + 2
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return document.scrollingElement as HTMLElement | null;
}

function getContainerScrollTop(el: HTMLElement | null): number {
  if (!el) return window.scrollY || 0;
  return el.scrollTop;
}

function getContainerViewportBounds(el: HTMLElement | null): { top: number; bottom: number } {
  const vh = window.innerHeight || 800;
  const isMobile = (window.innerWidth || 1024) < 768;
  if (!el || el === document.documentElement || el === document.body) {
    return { top: isMobile ? 56 : 0, bottom: isMobile ? vh - 72 : vh };
  }
  const rect = el.getBoundingClientRect();
  const touchesViewportBottom = rect.bottom >= vh - 8;
  return {
    top: Math.max(0, rect.top),
    bottom: Math.min(isMobile && touchesViewportBottom ? vh - 72 : vh, rect.bottom),
  };
}

/**
 * YouTube Music style 60fps auto-scrolling touch + pointer drag-to-reorder hook.
 * - Zero React re-renders during drag: tracks Y-offset in refs and applies GPU-composited
 *   `transform: translate3d(0, y, 0)` directly to row DOM elements.
 * - Automatic proportional edge auto-scrolling via `requestAnimationFrame` when dragging
 *   within 80px of the top or bottom edge of the scroll container.
 * - Commits the reordered array ONCE on drop (`touchend` / `mouseup` / `pointerup`).
 */
export function useDragReorder({
  itemCount,
  onReorder,
  onDragStateChange,
  scrollContainerRef,
  disabled = false,
}: UseDragReorderOptions) {
  const [activeDragIndex, setActiveDragIndex] = useState<number | null>(null);

  const rowRefs = useRef<Array<HTMLElement | null>>([]);
  const sessionRef = useRef<ActiveDragSession | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const onReorderRef = useRef(onReorder);
  const onDragStateChangeRef = useRef(onDragStateChange);
  const itemCountRef = useRef(itemCount);

  useEffect(() => {
    onReorderRef.current = onReorder;
  }, [onReorder]);

  useEffect(() => {
    onDragStateChangeRef.current = onDragStateChange;
  }, [onDragStateChange]);

  useEffect(() => {
    itemCountRef.current = itemCount;
    if (rowRefs.current.length > itemCount) {
      rowRefs.current.length = itemCount;
    }
  }, [itemCount]);

  const setRowRef = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      rowRefs.current[index] = el;
    },
    []
  );

  const clearAllRowStyles = useCallback(() => {
    for (let i = 0; i < rowRefs.current.length; i++) {
      const el = rowRefs.current[i];
      if (!el) continue;
      el.style.transform = '';
      el.style.transition = '';
      el.style.zIndex = '';
      el.style.position = '';
      el.style.willChange = '';
      el.style.pointerEvents = '';
    }
  }, []);

  const applyDragTransforms = useCallback((clientY: number) => {
    const session = sessionRef.current;
    if (!session) return;

    session.lastClientY = clientY;
    const scrollDelta = getContainerScrollTop(session.scrollEl) - session.startScrollTop;
    const rawDeltaY = clientY - session.startClientY + scrollDelta;

    const { activeIndex, rects, itemHeight } = session;
    const originRect = rects[activeIndex];
    if (!originRect) return;

    // Clamp visual drag so the dragged track stays cleanly inside list bounds
    const firstRect = rects[0];
    const lastRect = rects[rects.length - 1];
    const minDelta = firstRect ? firstRect.top - originRect.top - 16 : rawDeltaY;
    const maxDelta = lastRect ? lastRect.top - originRect.top + 16 : rawDeltaY;
    const deltaY = Math.min(maxDelta, Math.max(minDelta, rawDeltaY));

    // Apply zero-lag GPU transform directly to the dragged item
    const activeEl = rowRefs.current[activeIndex];
    if (activeEl) {
      activeEl.style.transform = `translate3d(0, ${deltaY}px, 0) scale(1.015)`;
      activeEl.style.zIndex = '40';
      activeEl.style.position = 'relative';
      activeEl.style.willChange = 'transform';
      activeEl.style.transition = 'none';
    }

    // Compute live target slot in scroll-content coordinates
    const liveCenterY = originRect.centerY + deltaY;
    let nextIndex = activeIndex;

    if (deltaY > 0) {
      for (let i = activeIndex + 1; i < rects.length; i++) {
        if (liveCenterY > rects[i].centerY) {
          nextIndex = i;
        } else {
          break;
        }
      }
    } else if (deltaY < 0) {
      for (let i = activeIndex - 1; i >= 0; i--) {
        if (liveCenterY < rects[i].centerY) {
          nextIndex = i;
        } else {
          break;
        }
      }
    }

    // Only update sibling transforms when target slot actually changes (ultra-lightweight across 100+ items)
    if (nextIndex !== session.currentIndex) {
      session.currentIndex = nextIndex;
      for (let i = 0; i < rects.length; i++) {
        if (i === activeIndex) continue;
        const el = rowRefs.current[i];
        if (!el) continue;

        let shiftY = 0;
        if (activeIndex < nextIndex && i > activeIndex && i <= nextIndex) {
          shiftY = -itemHeight;
        } else if (activeIndex > nextIndex && i >= nextIndex && i < activeIndex) {
          shiftY = itemHeight;
        }

        el.style.transition = 'transform 170ms cubic-bezier(0.22, 1, 0.36, 1)';
        el.style.transform = shiftY === 0 ? 'translate3d(0, 0, 0)' : `translate3d(0, ${shiftY}px, 0)`;
      }
    }
  }, []);

  const stopAutoScrollLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const startAutoScrollLoop = useCallback(() => {
    stopAutoScrollLoop();

    const tick = () => {
      const session = sessionRef.current;
      if (!session) {
        rafIdRef.current = null;
        return;
      }

      const scrollEl = session.scrollEl;
      if (scrollEl) {
        const bounds = getContainerViewportBounds(scrollEl);
        const y = session.lastClientY;
        const distTop = y - bounds.top;
        const distBottom = bounds.bottom - y;

        let scrollStep = 0;
        if (distBottom < EDGE_SCROLL_ZONE_PX) {
          const proximity = Math.min(
            1,
            Math.max(0, (EDGE_SCROLL_ZONE_PX - distBottom) / EDGE_SCROLL_ZONE_PX)
          );
          scrollStep =
            MIN_SCROLL_SPEED_PX +
            Math.pow(proximity, 1.35) * (MAX_SCROLL_SPEED_PX - MIN_SCROLL_SPEED_PX);
        } else if (distTop < EDGE_SCROLL_ZONE_PX) {
          const proximity = Math.min(
            1,
            Math.max(0, (EDGE_SCROLL_ZONE_PX - distTop) / EDGE_SCROLL_ZONE_PX)
          );
          scrollStep = -(
            MIN_SCROLL_SPEED_PX +
            Math.pow(proximity, 1.35) * (MAX_SCROLL_SPEED_PX - MIN_SCROLL_SPEED_PX)
          );
        }

        if (scrollStep !== 0) {
          const prevScroll = scrollEl.scrollTop;
          const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
          const nextScroll = Math.min(maxScroll, Math.max(0, prevScroll + scrollStep));
          if (Math.abs(nextScroll - prevScroll) > 0.1) {
            scrollEl.scrollTop = nextScroll;
            applyDragTransforms(session.lastClientY);
          }
        }
      }

      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [applyDragTransforms, stopAutoScrollLoop]);

  const endDrag = useCallback(() => {
    stopAutoScrollLoop();
    const finalSession = sessionRef.current;
    sessionRef.current = null;

    clearAllRowStyles();
    setActiveDragIndex(null);
    onDragStateChangeRef.current?.(false);

    if (finalSession && finalSession.activeIndex !== finalSession.currentIndex) {
      onReorderRef.current(finalSession.activeIndex, finalSession.currentIndex);
    }
  }, [clearAllRowStyles, stopAutoScrollLoop]);

  // Attach global listeners ONLY while an active drag is underway
  useEffect(() => {
    if (activeDragIndex === null) return;

    const onWindowTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      e.preventDefault();
      applyDragTransforms(e.touches[0].clientY);
    };

    const onWindowMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      applyDragTransforms(e.clientY);
    };

    const onWindowEnd = () => {
      endDrag();
    };

    window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
    window.addEventListener('touchend', onWindowEnd);
    window.addEventListener('touchcancel', onWindowEnd);
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowEnd);

    return () => {
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.removeEventListener('touchend', onWindowEnd);
      window.removeEventListener('touchcancel', onWindowEnd);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowEnd);
      stopAutoScrollLoop();
    };
  }, [activeDragIndex, applyDragTransforms, endDrag, stopAutoScrollLoop]);

  const startDrag = useCallback(
    (index: number, clientY: number) => {
      const count = itemCountRef.current;
      if (disabled || count <= 1) return;

      const activeRowEl = rowRefs.current[index] || rowRefs.current.find(Boolean) || null;
      const scrollEl = scrollContainerRef?.current || findScrollableAncestor(activeRowEl);
      const containerTop =
        scrollEl && scrollEl !== document.documentElement && scrollEl !== document.body
          ? scrollEl.getBoundingClientRect().top
          : 0;
      const startScrollTop = getContainerScrollTop(scrollEl);

      // Measure all rows once in scroll-content coordinates so auto-scrolling remains 100% accurate
      const measured: ContentRowRect[] = [];
      for (let i = 0; i < count; i++) {
        const el = rowRefs.current[i];
        if (el) {
          const r = el.getBoundingClientRect();
          const contentTop = r.top - containerTop + startScrollTop;
          measured.push({
            top: contentTop,
            height: r.height,
            centerY: contentTop + r.height / 2,
          });
        } else {
          const prev = measured[i - 1];
          const fallbackTop = prev ? prev.top + prev.height + 2 : i * 58;
          measured.push({ top: fallbackTop, height: 58, centerY: fallbackTop + 29 });
        }
      }

      const activeRect = measured[index];
      if (!activeRect) return;

      const gap =
        index + 1 < measured.length
          ? Math.max(0, measured[index + 1].top - (activeRect.top + activeRect.height))
          : index > 0
          ? Math.max(0, activeRect.top - (measured[index - 1].top + measured[index - 1].height))
          : 2;

      sessionRef.current = {
        activeIndex: index,
        currentIndex: index,
        startClientY: clientY,
        lastClientY: clientY,
        startScrollTop,
        itemHeight: activeRect.height + gap,
        rects: measured,
        scrollEl,
      };

      // Prime GPU layer on active row immediately
      if (activeRowEl) {
        activeRowEl.style.willChange = 'transform';
        activeRowEl.style.zIndex = '40';
        activeRowEl.style.position = 'relative';
        activeRowEl.style.transform = 'translate3d(0, 0, 0) scale(1.015)';
      }

      setActiveDragIndex(index);
      onDragStateChangeRef.current?.(true);
      startAutoScrollLoop();
    },
    [disabled, scrollContainerRef, startAutoScrollLoop]
  );

  const getHandleProps = useCallback(
    (index: number) => ({
      'data-drag-handle': 'true',
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
      },
      onTouchStart: (e: React.TouchEvent) => {
        if (disabled || e.touches.length !== 1) return;
        e.stopPropagation();
        startDrag(index, e.touches[0].clientY);
      },
      onMouseDown: (e: React.MouseEvent) => {
        if (disabled || e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        startDrag(index, e.clientY);
      },
    }),
    [disabled, startDrag]
  );

  // Kept for backward compatibility; live GPU transforms are written directly via DOM refs for 0-lag 60fps
  const getRowStyle = useCallback((): React.CSSProperties => ({}), []);

  return {
    activeDragIndex,
    isDraggingAny: activeDragIndex !== null,
    setRowRef,
    getHandleProps,
    getRowStyle,
  };
}
