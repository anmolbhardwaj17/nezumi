import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type NoiseKind, type Vec3Tuple } from '../../core/events';
import { Guard } from './guard';
import { cappedGain, NOT_RAT_CAP, notRatNoise, stimulusFromNoise } from './hearing';
import { resolveSpawn, type HumanSpawn } from './spawn';
import { THRESHOLDS } from './tuning';

// P4-029: the kitten's bell and mew (source `kitten:<id>`) are heard, but they take a guard to investigate at most: a kitten
// heard is never the rat detected (no alert, no mission `detected`). The rat's own noises still reach alert.
const DT = 1 / 60;
const ANCHORS: Record<string, { pos: Vec3Tuple; yaw: number }> = { door: { pos: [0, 0, 0], yaw: 0 } };
const quiet = { player: () => null, light: () => 0, occluded: () => false, masking: () => [] };
const COOK: HumanSpawn = { id: 'cook', archetype: 'old_cook', at: 'door' };

const run = (kind: NoiseKind, source: string): { detected: number; alerts: number; maxMeter: number; states: string[] } => {
  const bus = new EventBus<GameEvents>();
  const { spawn } = resolveSpawn(COOK, (n) => ANCHORS[n] ?? null);
  if (!spawn) throw new Error('no spawn');
  const g = new Guard(spawn, bus, null, null, null);
  let detected = 0;
  let alerts = 0;
  const states: string[] = [];
  bus.on('mission:event', (e) => {
    if (e.type === 'detected') detected++;
  });
  bus.on('ai:state', (e) => {
    states.push(`${e.from}>${e.to}`);
    if (e.to === 'alert') alerts++;
  });
  let maxMeter = 0;
  for (let i = 0; i < 60 * 10; i++) {
    // A noise every 0.25 s, 0.5 m in front of him.
    if (i % 15 === 0) bus.emit('noise:emit', { kind, pos: [0, 0.05, 0.5], radius: 1.5, source });
    g.step(DT, quiet);
    maxMeter = Math.max(maxMeter, g.info().meter);
  }
  g.dispose();
  return { detected, alerts, maxMeter, states };
};

describe('noises that are not the rat (P4-029)', () => {
  it('tags the kitten as not the rat, and caps its gain just under alert', () => {
    expect(notRatNoise({ source: 'kitten:kit_shiro' })).toBe(true);
    expect(notRatNoise({ source: 'player' })).toBe(false);
    expect(notRatNoise({})).toBe(false);
    const bell = stimulusFromNoise({ kind: 'bell', pos: [0, 0, 0], radius: 0.6, source: 'kitten:kit_shiro' });
    const step = stimulusFromNoise({ kind: 'step', pos: [0, 0, 0], radius: 0.6, source: 'player' });
    expect(NOT_RAT_CAP).toBeLessThan(THRESHOLDS.alert);
    expect(NOT_RAT_CAP).toBeGreaterThanOrEqual(THRESHOLDS.investigating);
    expect(cappedGain(bell, 0.5, 0.2)).toBeCloseTo(0.5, 9);
    expect(cappedGain(bell, 0.5, 0.8)).toBeCloseTo(NOT_RAT_CAP - 0.8, 9);
    expect(cappedGain(bell, 0.5, NOT_RAT_CAP)).toBe(0);
    expect(cappedGain(step, 0.5, 0.8)).toBeCloseTo(0.5, 9);
  });

  it('a kitten mewing and ringing at an old cook sends him to look, never to alert or a detection', () => {
    for (const kind of ['mew', 'bell'] as const) {
      const r = run(kind, 'kitten:kit_shiro');
      expect(r.detected, `${kind}: ${r.states.join(', ')}`).toBe(0);
      expect(r.alerts).toBe(0);
      expect(r.maxMeter).toBeLessThan(THRESHOLDS.alert);
    }
    // He does hear it: the mew right in front of him takes him past suspicious.
    expect(run('mew', 'kitten:kit_shiro').maxMeter).toBeGreaterThanOrEqual(THRESHOLDS.investigating);
  });

  it('the same noises from the rat still take him to alert and count as a detection', () => {
    const r = run('squeak', 'player');
    expect(r.alerts).toBeGreaterThan(0);
    expect(r.detected).toBeGreaterThan(0);
  });
});
