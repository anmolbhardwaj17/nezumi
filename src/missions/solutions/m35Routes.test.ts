import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { KEY_LABELS, plateWorld } from '../../systems/heist';
import { koban } from '../../world/regions/koban/index';
import { KOBAN_ANCHORS, KPAD } from '../../world/regions/koban/layout';
import type { BuiltRegion } from '../../world/region';
import type { World } from '../../debug/autopilot/types';
import { padHint } from '../m35/script';
import { driveRoute } from './headless';
import { codeFromHint, plateAt, throughVentB } from './m35Routes';

/**
 * P5-021: M35's walks headless with the real Pilot and the koban's colliders (no staff), on loaded page frame timings: from
 * station_vent up the nook and through vent B's squeeze into the interrogation room (the vent B entry). Plus the pure parts the
 * solution reads: the plates' middles and the code as the keypad step's hint shows it.
 */
vi.setConfig({ testTimeout: 300_000 });
let station: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  station = await koban.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
});

describe('M35 routes (P5-021)', () => {
  it('the plates the bot steps on are the pad\'s own', () => {
    for (const [i, k] of KEY_LABELS.entries()) {
      const p = plateWorld({ pos: KPAD.pos, yaw: KPAD.yaw }, i);
      expect(plateAt(k)).toEqual([p[0], p[2]]);
    }
  });

  it('the code is read from the keypad step\'s hint (what the player reads)', () => {
    const w = { mission: () => ({ objective: { hint: padHint('7395') } }) } as unknown as World;
    expect(codeFromHint(w)).toBe('7395');
    const none = { mission: () => ({ objective: { hint: padHint(null) } }) } as unknown as World;
    expect(codeFromHint(none)).toBeNull();
  });

  for (const frame of [40, 200]) {
    it(`station_vent through vent B into the interrogation room, frames up to ${frame} ms`, async () => {
      const a = KOBAN_ANCHORS['station_vent']!;
      const run = await driveRoute(throughVentB(), { region: station, anchors: KOBAN_ANCHORS, start: a.pos, yaw: a.yaw, seed: 3500 + frame, scale: 4, maxFrameMs: frame });
      const where = `${run.r.reason ?? ''} modes ${run.tr.modes.join(' ')} path ${run.tr.path.join(' ')} end ${run.end.map((n) => n.toFixed(3))}`;
      expect(run.r.ok, where).toBe(true);
      expect(run.tr.modes, where).toContain('squeeze');
      expect(run.end[0], where).toBeGreaterThan(0.3);
    });
  }
});
