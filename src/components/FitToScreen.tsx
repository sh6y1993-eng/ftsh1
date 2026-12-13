import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { computeFitScale } from '../utils/fitScale';

interface FitToScreenProps {
  children: React.ReactNode;
  /** Smallest scale allowed; below it the content scrolls instead of shrinking further. */
  minScale?: number;
  /** CSS height of the area the page must fit in. Default: the whole screen minus the notch / home indicator. */
  height?: string;
  /** Only shrink on viewports narrower than this (px). Tablets in landscape / desktops keep normal scrolling pages. */
  maxViewportWidth?: number;
  className?: string;
}

const DEFAULT_HEIGHT = 'calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))';

/**
 * Makes a whole page fit the screen without vertical scrolling: if the content is taller than the screen it is
 * scaled down uniformly (width is compensated so it still fills the screen width). Touch hit-testing in the
 * game board uses real screen coordinates, so it keeps working while scaled.
 * Children can read `--fit-vw` (1vw / scale) to size things relative to the visible width.
 */
export const FitToScreen: React.FC<FitToScreenProps> = ({
  children,
  minScale = 0.68,
  height = DEFAULT_HEIGHT,
  maxViewportWidth = 1024,
  className
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [needsScroll, setNeedsScroll] = useState(false);
  // Anti-flicker: shrinking the page makes it wider (width = 100/scale %), which can re-wrap text and make it
  // shorter, which then asks for a bigger scale, which makes it taller again... and the page jumps forever.
  // When the scale reverses direction twice within 2.5 s we lock the smaller one (it can still shrink further).
  const scaleRef = useRef(1);
  const lastDirRef = useRef<0 | 1 | -1>(0);
  const reversalsRef = useRef<number[]>([]);
  const lockedRef = useRef<number | null>(null);

  const measure = useCallback(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    // While the on-screen keyboard is open for a field inside this page, keep the current scale. Re-measuring then
    // sees a shorter screen and would squeeze the whole page.
    const active = document.activeElement as HTMLElement | null;
    if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && outer.contains(active)) return;
    // Natural height = height the content needs when nothing stretches it
    const previousMin = inner.style.minHeight;
    inner.style.minHeight = '0px';
    const natural = inner.offsetHeight;
    inner.style.minHeight = previousMin;
    // Wide viewports (tablet landscape / desktop) are never shrunk: they scroll like a normal page
    let next = window.innerWidth >= maxViewportWidth ? 1 : computeFitScale(outer.clientHeight, natural, minScale);
    // Quantize to 1% steps, and only GROW the page back when there is clearly more room (+5%).
    // Shrinking changes the page width (and re-wraps text), which makes the content shorter and used to ask for a
    // slightly bigger scale again: that tiny back-and-forth is what looked like the page "shaking".
    let target = Math.floor(next * 100) / 100;
    const prevScale = scaleRef.current;
    if (window.innerWidth < maxViewportWidth && target > prevScale && target - prevScale < 0.05) {
      target = prevScale;
    }
    if (lockedRef.current !== null && target > lockedRef.current) target = lockedRef.current;
    if (Math.abs(prevScale - target) >= 0.01) {
      const dir: 1 | -1 = target > prevScale ? 1 : -1;
      const now = Date.now();
      if (lastDirRef.current !== 0 && dir !== lastDirRef.current) {
        reversalsRef.current = [...reversalsRef.current.filter(t => now - t < 2500), now];
        if (reversalsRef.current.length >= 2) {
          lockedRef.current = Math.min(prevScale, target);
          target = Math.min(target, lockedRef.current);
        }
      }
      lastDirRef.current = dir;
      scaleRef.current = target;
      setScale(target);
    }
    next = target;
    // Whatever still does not fit (at the smallest allowed scale, or on wide screens) scrolls instead of being cut off
    setNeedsScroll(natural * next > outer.clientHeight + 2);
  }, [maxViewportWidth, minScale]);

  useLayoutEffect(() => {
    measure();
    const inner = innerRef.current;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null;
    if (ro && inner) ro.observe(inner);
    const onResize = () => {
      lockedRef.current = null;
      reversalsRef.current = [];
      measure();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    const onFocusOut = () => window.setTimeout(measure, 350);
    window.addEventListener('focusout', onFocusOut);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.removeEventListener('focusout', onFocusOut);
    };
  }, [measure]);

  const fitted = scale < 1;
  return (
    <div ref={outerRef} className={className} style={{ height, overflowX: 'hidden', overflowY: needsScroll ? 'auto' : 'hidden', position: 'relative', width: '100%' }}>
      <div
        ref={innerRef}
        style={
          {
            // Absolutely positioned from the left edge so the maths is identical in LTR and RTL pages
            // (a negative margin-left only works in LTR and pushed Arabic pages off to the left).
            position: 'absolute',
            top: 0,
            left: 0,
            display: 'flex',
            flexDirection: 'column',
            width: fitted ? `${100 / scale}%` : '100%',
            minHeight: fitted ? `${100 / scale}%` : '100%',
            transform: fitted ? `scale(${scale})` : undefined,
            transformOrigin: 'top left',
            '--fit-vw': fitted ? `calc(1vw / ${scale})` : '1vw'
          } as React.CSSProperties
        }
      >
        {children}
      </div>
    </div>
  );
};
