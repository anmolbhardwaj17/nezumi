import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { BRAIN, Brain, type BrainSense } from './brain';
import { Guard } from './guard';
import { resolveSpawn, type HumanSpawn } from './spawn';
import { THRESHOLDS } from './tuning';

// P4-087: an investigation that found nothing sends him back to work calm, as a search does. With a half full meter he went
// straight back to suspicious, faced the rat, refilled to investigate and looked round the same spot again, for ever (M24's
// old cook under a still rat on the counter: 120 s, 52 state changes, a bark every few seconds).
const DT = 1 / 60;
const ANCHORS: Record<string, { pos: Vec3Tuple; yaw: number }> = { door: { pos: [0, 0, 0], yaw: 0 } };
const quiet = { player: () => null, light: () => 0, occluded: () => false, masking: () => [] };
const COOK: HumanSpawn = { id: 'cook', archetype: 'old_cook', at: 'door' };

describe('a fruitless investigation calms him (P4-087)', () => {
  it('the meter is at most 0.1 on the step he gives up, though a mew kept it near investigate', () => {
    const bus = new EventBus<GameEvents>();
    const { spawn } = resolveSpawn(COOK, (n) => ANCHORS[n] ?? null);
    if (!spawn) throw new Error('no spawn');
    const g = new Guard(spawn, bus, null, null, null);
    const gaveUp: number[] = [];
    let pending = false;
    bus.on('ai:state', (e) => {
      if (e.from === 'investigate' && e.to === 'return' && e.reason === 'searched') pending = true;
    });
    let peak = 0;
    for (let i = 0; i < 60 * 20 && gaveUp.length === 0; i++) {
      // A kitten mewing 0.5 m in front of him every 0.25 s: heard, capped under alert (never the rat).
      if (i % 15 === 0) bus.emit('noise:emit', { kind: 'mew', pos: [0, 0.05, 0.5], radius: 1.5, source: 'kitten:kit_shiro' });
      g.step(DT, quiet);
      peak = Math.max(peak, g.info().meter);
      if (pending) {
        gaveUp.push(g.info().meter);
        pending = false;
      }
    }
    g.dispose();
    expect(peak).toBeGreaterThanOrEqual(THRESHOLDS.investigating);
    expect(gaveUp.length).toBe(1);
    expect(gaveUp[0]).toBeLessThanOrEqual(0.1 + 1e-9);
  });

  it('after giving up he is not suspicious again at once: the re-arm margin holds for BRAIN.reArm s', () => {
    const b = new Brain({ route: [{ pos: [0, 0, 0], wait: 2 }], home: { pos: [0, 0, 0], yaw: 0 } });
    const sense = (meter: number, arrived: boolean): BrainSense => ({ meter, lastKnown: [0, 0, 0.3], heard: false, pos: [0, 0, 0], arrived, unseenFor: 1, searchSpots: () => [] });
    b.tick(0.1, sense(0.65, false));
    expect(b.state).toBe('investigate');
    for (let i = 0; i < 100 && b.state === 'investigate'; i++) b.tick(0.1, sense(0.35, true));
    expect(b.state).toBe('return');
    // 0.35 is over suspicious (0.3) but under it plus the margin: he walks on.
    b.tick(0.1, sense(THRESHOLDS.suspicious + BRAIN.calmMargin / 2, false));
    expect(b.state).toBe('return');
    b.tick(0.1, sense(THRESHOLDS.suspicious + BRAIN.calmMargin + 0.01, false));
    expect(b.state).toBe('suspicious');
  });
});
