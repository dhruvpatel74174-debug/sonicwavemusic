import React, { useCallback, useEffect, useRef, useState } from 'react';

interface UseSwipeDownOptions {
  isOpen: boolean;
  onClose: () => void;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  thresholdPx?: number;
  velocityThreshold?: number;
  disabled?: boolean;
}

interface SwipeDownResult {
  dragOffsetY: number;
  isDragging: boolean;
  touchHandlers: {
    onTouchStart: (e: React.TouchEvent) => void;
    onTouchMove: (e: React.TouchEvent) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
  sheetTransformStyle: React.CSSProperties;
}

/**
 * Native mobile touch swipe-down gesture hook for full-screen & bottom sheets.
 * - Tracks vertical finger motion 1:1 only when scrolled to top (scrollTop <= 0)
 *   or when dragging directly on a designated drag handle/header zone.
 * - Never interferes with upward scrolling, seekbar sliders, or drag-to-reorder handles.
 * - Closes smoothly if dragged past `thresholdPx` (default 90px) or flicked downward quickly.
 */
export function useSwipeDownToClose({
  isOpen,
  onClose,
  scrollContainerRef,
  thresholdPx = 90,
  velocityThreshold = 0.55,
  disabled = false,
}: UseSwipeDownOptions): SwipeDownResult {
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const startYRef = useRef(0);
  const startXRef = useRef(0);
  const startTimeRef = useRef(0);
  const eligibleRef = useRef(false);
  const lockedRef = useRef(false);
  const startedOnHandleRef = useRef(false);
  const offsetRef = useRef(0);

  // Reset cleanly whenever sheet closes or opens
  useEffect(() => {
    if (!isOpen) {
      eligibleRef.current = false;
      lockedRef.current = false;
      offsetRef.current = 0;
      setDragOffsetY(0);
      setIsDragging(false);
    }
  }, [isOpen]);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (!isOpen || disabled || e.touches.length !== 1) {
        eligibleRef.current = false;
        return;
      }

      const target = e.target as HTMLElement | null;
      if (target) {
        // Never hijack range sliders (seekbar) or track drag-to-reorder handles
        if (
          target.tagName === 'INPUT' ||
          target.closest('input[type="range"]') ||
          target.closest('[data-drag-handle="true"]')
        ) {
          eligibleRef.current = false;
          return;
        }
      }

      const onHandleZone = Boolean(target?.closest('[data-sheet-drag-zone="true"]'));
      const scrollEl = scrollContainerRef?.current;
      const atTop = !scrollEl || scrollEl.scrollTop <= 1;

      if (!onHandleZone && !atTop) {
        eligibleRef.current = false;
        return;
      }

      const touch = e.touches[0];
      startYRef.current = touch.clientY;
      startXRef.current = touch.clientX;
      startTimeRef.current = performance.now();
      startedOnHandleRef.current = onHandleZone;
      eligibleRef.current = true;
      lockedRef.current = false;
      offsetRef.current = 0;
    },
    [isOpen, disabled, scrollContainerRef]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!eligibleRef.current || disabled || e.touches.length !== 1) return;

      const touch = e.touches[0];
      const deltaY = touch.clientY - startYRef.current;
      const deltaX = touch.clientX - startXRef.current;

      if (!lockedRef.current) {
        // If user is scrolling up (reading content below) or swiping horizontally, abort immediately
        if (deltaY < 0 || Math.abs(deltaX) > Math.abs(deltaY) + 4) {
          eligibleRef.current = false;
          return;
        }

        // Wait for a small deadzone so taps & normal scrolls remain crisp
        if (deltaY < 8) return;

        // Re-verify scroll container is still at top if touch didn't start on the top drag handle
        if (!startedOnHandleRef.current) {
          const scrollEl = scrollContainerRef?.current;
          if (scrollEl && scrollEl.scrollTop > 1) {
            eligibleRef.current = false;
            return;
          }
        }

        lockedRef.current = true;
        setIsDragging(true);
      }

      const clamped = Math.max(0, deltaY);
      offsetRef.current = clamped;
      setDragOffsetY(clamped);
    },
    [disabled, scrollContainerRef]
  );

  const finishGesture = useCallback(() => {
    if (!eligibleRef.current && !lockedRef.current) return;

    const wasLocked = lockedRef.current;
    const finalOffset = offsetRef.current;
    const elapsed = Math.max(1, performance.now() - startTimeRef.current);
    const velocity = finalOffset / elapsed;

    eligibleRef.current = false;
    lockedRef.current = false;
    offsetRef.current = 0;
    setIsDragging(false);

    if (wasLocked && (finalOffset >= thresholdPx || (finalOffset >= 36 && velocity >= velocityThreshold))) {
      setDragOffsetY(0);
      onClose();
    } else {
      setDragOffsetY(0);
    }
  }, [onClose, thresholdPx, velocityThreshold]);

  const sheetTransformStyle: React.CSSProperties = isDragging
    ? {
        transform: `translate3d(0, ${dragOffsetY}px, 0)`,
        transition: 'none',
      }
    : {};

  return {
    dragOffsetY,
    isDragging,
    touchHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd: finishGesture,
      onTouchCancel: finishGesture,
    },
    sheetTransformStyle,
  };
}
