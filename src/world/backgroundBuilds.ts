/**
 * P7-356: whether a region may be built in the background during play (a mission preloading the region of its next
 * objective). A background build is sliced by stage, but on a phone one stage is 50 to 480 ms (the hitch trace at 4x CPU
 * throttle: the rooftops build's tail 479 ms, the storm drains' pipes 154 ms), so the player saw it as the game going
 * heavy for a few seconds after an objective changed. On a phone (a coarse pointer) or the Low preset the region is built
 * under the trip's cover instead (the held frame and the loading screen), where a long slice is not seen.
 */
export interface DeviceClass {
  /** `(pointer: coarse)`: a phone or a tablet. */
  coarse: boolean;
  quality: 'low' | 'medium' | 'high' | string;
}

export function playPreloadAllowed(d: DeviceClass): boolean {
  return !d.coarse && d.quality !== 'low';
}

/** The page's device class now (a coarse pointer and the preset in use). */
export function pageDeviceClass(quality: string): DeviceClass {
  const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return { coarse, quality };
}
