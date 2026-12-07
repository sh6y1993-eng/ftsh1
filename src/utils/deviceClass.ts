/**
 * Adaptive layout: classifies the current viewport so CSS (and code) can adapt to the device it runs on.
 * The class is written to <html data-device="..."> and kept up to date on resize / rotation.
 *
 *   compact  - small or short phones (iPhone SE / mini, 375 pt wide or under 700 pt tall)
 *   regular  - standard phones (iPhone 14 / 15 / 16, about 390-415 pt)
 *   large    - Pro Max / Plus phones (420 pt and wider)
 *   tablet   - iPad and anything 700 pt wide or more
 */
export type DeviceClass = 'compact' | 'regular' | 'large' | 'tablet';

export function classifyViewport(width: number, height: number): DeviceClass {
  if (width >= 700) return 'tablet';
  if (width <= 380 || height < 700) return 'compact';
  if (width >= 420) return 'large';
  return 'regular';
}

export function currentDeviceClass(): DeviceClass {
  if (typeof window === 'undefined') return 'regular';
  return classifyViewport(window.innerWidth, window.innerHeight);
}

let started = false;

/** Call once at start-up. Safe to call again (no-op). */
export function startDeviceClassTracking(): void {
  if (started || typeof window === 'undefined' || typeof document === 'undefined') return;
  started = true;
  const apply = () => {
    document.documentElement.dataset.device = currentDeviceClass();
  };
  apply();
  window.addEventListener('resize', apply, { passive: true });
  window.addEventListener('orientationchange', apply, { passive: true });
}
