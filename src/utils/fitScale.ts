/**
 * Fit-to-screen maths (kept free of React/DOM so it can be unit tested).
 * scale = how much the whole page must shrink so that its natural height fits the available height.
 * Never above 1 (pages are not enlarged) and never below `minScale` (text must stay readable);
 * below that floor the page keeps scrolling inside its own container instead of becoming tiny.
 */
export function computeFitScale(availableHeight: number, naturalHeight: number, minScale = 0.68): number {
  if (!(availableHeight > 0) || !(naturalHeight > 0)) return 1;
  const raw = availableHeight / naturalHeight;
  return Math.min(1, Math.max(minScale, Math.round(raw * 1000) / 1000));
}
