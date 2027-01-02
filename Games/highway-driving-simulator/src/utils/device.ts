/**
 * Touch-device detection.
 *
 * Deliberately NOT user-agent based: a coarse primary pointer (finger) or
 * a hover-less touch screen means "phone/tablet". Touch-capable laptops
 * report a fine primary pointer, so they keep keyboard controls in Auto
 * mode (touch can still be forced on in Settings).
 */
export function isCoarsePointer(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  if (window.matchMedia('(pointer: coarse)').matches) return true;
  return (
    navigator.maxTouchPoints > 0 &&
    window.matchMedia('(hover: none)').matches &&
    window.matchMedia('(pointer: fine)').matches === false
  );
}

/** True when rendering should use the cheaper mobile quality caps. */
export function isMobileClassDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return isCoarsePointer() || Math.min(window.innerWidth, window.innerHeight) < 500;
}
