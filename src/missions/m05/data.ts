import type { HumanSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { ALLEY_CAT, VENT, VENT_SILL } from '../../world/regions/back_alley/layout';

/** Objective ids of M05 (the def in `defs/M05.ts` builds the graph from these). */
export const M05 = { alley: 'm05_alley', line: 'm05_line', cat: 'm05_cat', denki: 'm05_denki', end: 'm05_end' } as const;

/** Beat number (1 to 4) of an objective id: the four beats of missions.json M05. */
export const BEAT_OF: Record<string, number> = { [M05.alley]: 1, [M05.line]: 2, [M05.cat]: 3, [M05.denki]: 4, [M05.end]: 4 };

export const ARCADE_ID = 'shotengai';
export const ALLEY_ID = 'back_alley';
export const SWEEPER_ID = 'sweeper';
/** The water flow zone id of the sweeper's hose stream. */
export const HOSE_ZONE = 'm05_hose';
/** The back alley's flood zone (layout `FLOOD_ZONE`). */
export const FLOOD_ID = 'alley_flood';
/** P4-056: the raw mission event of the flooded floor's gate (the def turns it into the `swept` fail). */
export const SWEPT_EVENT = 'm05_swept';
/** The optional's id ("The cat never stirs.", decided by the script). */
export const CAT_CALM = 'cat_calm';
export const CAT_ID = ALLEY_CAT.id;

/**
 * The street sweeper (STYLE_BIBLE: green boots, yellow rain gear, green hose): he walks the north half of the arcade floor
 * between the pawn shop (x 12) and the east half (x 21), hosing the tile ahead of him. At each end he stops 3 s facing the
 * north shop fronts (hosing them down), then turns back. Slow (0.7 m/s), so the lane is his for a long time. The rat's routes
 * (the lantern line, the bike rail along the south fronts) pass outside his cone; the floor in between is his.
 */
export const SWEEPER_SPAWN: HumanSpawn = {
  id: SWEEPER_ID,
  archetype: 'sweeper',
  at: 'sweep_e',
  route: [
    { anchor: 'sweep_w', wait: 3, look: false, yaw: Math.PI },
    { anchor: 'sweep_e', wait: 3, look: false, yaw: Math.PI },
  ],
  mode: 'pingpong',
  overrides: { walkSpeed: 0.7 },
  hose: true,
};

/**
 * Denki on the vent's ledge, right in front of the broken vent (his workshop): side on, tinkering with the vent's grille (his
 * face toward the crates, so a rat coming past the cat sees him), until Haru comes; then he turns to her. Haru stops a body
 * length in front of him and a little to his west, facing the vent (`DENKI_MEET`): the follow camera then looks past her
 * at him and the vent's glow, from over the alley.
 */
export const DENKI_SPOT: Vec3Tuple = [VENT.x + 0.02, VENT_SILL.top, 1.46];
export const DENKI_YAW = -Math.PI / 2 + 0.35;
export const DENKI_MEET: Vec3Tuple = [VENT.x - 0.1, VENT_SILL.top, 1.15];

/** Seconds between two lines of the hose and the flood (a player standing in it does not hear them again and again). */
export const COOLDOWN = { hose: 25, splash: 30, stir: 20 } as const;
