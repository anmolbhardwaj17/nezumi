import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { CrowSystem, type CrowEnv } from './crows';
import { CROW } from './tuning';

/**
 * P4-027: a crow never stoops into a street gap. A rat on a cable bridge (no floor within `CROW.sight.gap` m under its
 * feet; the floor ray starts under the cable) is not seen; the same rat on a roof is.
 */
function run(floorUnder: (y: number) => number | null, ratY: number, onLine: boolean, sec = 3, karasuAt: Vec3Tuple | null = null): string[] {
  const bus = new EventBus<GameEvents>();
  const seen: string[] = [];
  bus.on('ai:crow', (e) => seen.push(e.phase));
  const rat: Vec3Tuple = [1, ratY, 0];
  const env: CrowEnv = {
    rat: () => ({ pos: rat, hidden: false, squeezed: false, dodging: false, knockedOut: false, onLine }),
    covered: () => false,
    blocked: () => false,
    floorAt: (_x, _z, fromY) => floorUnder(fromY),
    night: () => false,
    onHit: () => undefined,
  };
  const sys = new CrowSystem(bus, new THREE.Group(), () => ({ pos: [0, 0, 0], yaw: 0 }), env);
  sys.spawn({ kind: 'crow', id: 'c', circle: { at: 'c', radius: 2, height: 7.6, dir: 1, phaseDeg: 0 }, roost: 'c' });
  if (karasuAt) sys.spawn({ kind: 'crow', id: 'karasu', look: 'karasu', npc: { at: { pos: karasuAt, yaw: 0 } } });
  for (let i = 0; i < Math.round(sec * 60); i++) sys.step(1 / 60);
  for (const c of [...sys.crows]) c.dispose();
  return seen;
}

describe('crows over a street gap (P4-027)', () => {
  it('lock on and dive at a rat on a roof (the floor right under it)', () => {
    const ev = run((fromY) => (fromY < 0.95 ? 0.0 : 0.9), 0.9, false);
    expect(ev).toContain('lock');
    expect(ev).toContain('dive');
  });

  it('never see a rat on a cable over the street (the street 8.5 m under it)', () => {
    const ev = run(() => -7.6, 0.9, true);
    expect(ev).not.toContain('lock');
    expect(ev).not.toContain('dive');
  });

  it('see a rat on a line over a lower roof (2.6 m under it is not a gap)', () => {
    expect(CROW.sight.gap).toBeGreaterThan(2.7);
    expect(run(() => -1.4, 1.25, true)).toContain('lock');
    // On the floor the floor is under the feet: never a gap, whatever a ray started under a thin slab finds.
    expect(run(() => -7.6, 0, false)).toContain('lock');
  });

  it('never stoop near Karasu perched on his dish (his nest is a refuge), and do again past it', () => {
    const roof = (fromY: number): number => (fromY < 0.95 ? 0.0 : 0.9);
    expect(run(roof, 0.9, false, 3, [1 + CROW.refuge - 0.3, 1.5, 0])).not.toContain('lock');
    expect(run(roof, 0.9, false, 3, [1 + CROW.refuge + 0.3, 1.5, 0])).toContain('lock');
  });
});
