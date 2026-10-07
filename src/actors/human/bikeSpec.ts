/**
 * Bicycle geometry shared by the prefab (`world/prefabs/library/vehicles.ts`) and the ride pose (`gait.ts`), so a rider's
 * feet always land on the pedals and the hands on the grips. Meters, z forward, y up, origin on the floor midway
 * between the wheels. White step through city bike with a front basket and a headlight.
 */
export const BIKE = {
  wheelR: 0.34,
  rearZ: -0.53,
  frontZ: 0.53,
  /** Crank axle (bottom bracket) and crank arm length. */
  crank: { z: -0.02, y: 0.3 },
  crankLen: 0.17,
  pedalHalfX: 0.12,
  /** Saddle top. */
  saddle: { z: -0.22, y: 0.95 },
  /** Grip centres (both sides at +-gripX). */
  grips: { z: 0.4, y: 1.03 },
  gripX: 0.28,
  /** Headlight (on the fork crown in front of the head tube) and basket. */
  headlight: { z: 0.5, y: 0.78 },
  basket: { zCenter: 0.72, y0: 0.85, y1: 1.05, halfX: 0.17, halfZ: 0.14 },
} as const;
