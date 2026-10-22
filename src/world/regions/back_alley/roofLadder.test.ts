import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../../core/events';
import { InputManager } from '../../../core/input';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { PlayerSystem } from '../../../actors/player/player';
import type { VerbContext } from '../../../actors/player/verbs';
import { setMovePreset } from '../../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../../actors/player/movePresets';
import { PropWorld } from '../../../systems/props';
import { LinkTrigger } from '../../../missions/runtime/triggers';
import type { BuiltRegion } from '../../region';
import { backAlley } from './index';
import { BA, BACK_ALLEY_ANCHORS, ROOF_LADDER } from './layout';

/**
 * P4-019: the alley's roof ladder is climbed (decisions.md): its link to the rooftops fires on the north wall's top, where
 * the climb's mantle lands; a trip back arrives at the ladder's foot.
 */
let built: BuiltRegion;
beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await backAlley.build({ quality: QUALITY_PRESETS.medium }, { time: 'dusk', weather: 'clear', era: 'present' });
});
afterAll(() => built.dispose());

describe('back alley roof ladder (P4-019)', () => {
  it('the ladder is a climbable up the whole wall, its link fires at the top, the arrival is the foot', () => {
    const c = (built.climbables ?? []).find((x) => x.id === 'roof_ladder');
    expect(c).toBeDefined();
    expect(c?.height).toBeCloseTo(BA.hN, 3);
    expect(c?.base[0]).toBeCloseTo(ROOF_LADDER.x, 3);
    expect(built.linkAt?.['roof_ladder']).toBe('roof_ladder_top');
    const top = BACK_ALLEY_ANCHORS['roof_ladder_top']?.pos as Vec3Tuple;
    expect(top[1]).toBeCloseTo(BA.hN, 3);
    expect(BACK_ALLEY_ANCHORS['roof_ladder']?.pos[1]).toBe(0);
  });

  it('input only: the rat pushes into the ladder, climbs it, mantles onto the wall top and the link fires there (never at the foot)', () => {
    const phys = new PhysicsWorld();
    phys.addStatics(built.colliders);
    const input = new InputManager();
    const bus = new EventBus<GameEvents>();
    const modes: string[] = [];
    bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
    const props = new PropWorld(phys, bus, new THREE.Group());
    const ctx: VerbContext = { bus, climbables: built.climbables ?? [], poles: built.poles ?? [], balanceLines: built.balanceLines ?? [], slides: built.slides ?? [], launchers: built.launchers ?? [], squeezeGaps: [], gnawables: [], interactables: [], props };
    const foot = BACK_ALLEY_ANCHORS['roof_ladder'];
    const top = BACK_ALLEY_ANCHORS['roof_ladder_top']?.pos as Vec3Tuple;
    if (!foot) throw new Error('no roof_ladder');
    const player = new PlayerSystem(phys, input, foot.pos, foot.yaw, 'haru', ctx);
    // The mission's link trigger with the alley's link spot as the runtime gives it (linkAt: the top).
    const links = new LinkTrigger([{ to: 'rooftops', via: 'roof_ladder', pos: top }]);
    let fired: { at: Vec3Tuple; step: number } | null = null;
    let maxY = 0;
    try {
      input.inject('move', [0, 1]);
      for (let i = 0; i < 60 * 40 && !fired; i++) {
        input.poll(1 / 60);
        player.preStep(1 / 60);
        phys.step(1 / 60);
        props.step(1 / 60);
        player.postStep(1 / 60);
        player.sync(1, 1 / 60);
        input.endStep();
        const p = player.snapshot().pos;
        maxY = Math.max(maxY, p[1]);
        if (links.update(p)) fired = { at: [...p] as Vec3Tuple, step: i };
      }
      expect(modes.some((m) => m.startsWith('climb:')), modes.join(' ')).toBe(true);
      expect(fired, `max height ${maxY.toFixed(2)} modes ${modes.join(' ')}`).not.toBeNull();
      expect(fired?.at[1]).toBeGreaterThan(BA.hN - 0.35);
      // About 13 to 14 s of climbing (0.55 m/s up the 7.4 m wall).
      expect((fired?.step ?? 0) / 60).toBeGreaterThan(10);
    } finally {
      phys.dispose();
    }
  });
});
