import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../../core/events';
import { CatWalker } from '../../../actors/cat/catWalker';
import { attachGlare } from '../../../render/glare';
import type { SurfaceKit } from '../../prefabs/geom';
import type { PropKit } from '../../prefabs/propKit';
import { buildFloodVan, type FloodVanModel } from './floodVan';
import { BA, FLOOD_VAN, KITCHEN_DOOR, PAST_BASKET, PAST_VAN_SPOT } from './layout';

/** P7-272: young Shiro's cat look (the region's `shapesAhead` meshes it in a worker before a background build). */
export const KIT_SHIRO_LOOK = 'kit_shiro' as const;

/**
 * P4-033: the back alley's staging for M28's flood scene (`BuiltRegion.cutsceneStage`, the past night alley only), built with
 * the region (hidden) so the cutscene meshes and compiles nothing mid shot. Args, all optional:
 *  - `van`: `'park'` the dogcatcher's van stands across the mouth with its engine running (headlights on, wipers going, the
 *    idle), `'leave'` it pulls away south along the street (the door shut, tail lights, the wheels roll, gone in the dark at
 *    `FLOOD_VAN.leave.goneZ`), null takes it away.
 *  - `kitten`: `'sit'` young Shiro sits in his basket on the stoop looking up the alley, `'mew'` the same looking up at the
 *    man over him (a mew now and then), null takes him away.
 *  - `basket`: `'lift'` the basket with the kitten in it is lifted off the stoop up out of a close shot (swinging, the bell
 *    jingling), then gone; null puts it back. The stoop's own basket (in the alley's batch) stays: the lift is shown only in
 *    a close shot that never sees the stoop under it, and the scene's wide shots are on the street.
 * `instant` jumps to the end state (the van gone, the basket gone). null resets everything.
 */
export interface FloodNightStaging {
  group: THREE.Group;
  stage(args: Record<string, unknown> | null, o?: { instant?: boolean }): void;
  /** Per frame on the region clock (`t`, sim seconds; a held still holds it). */
  update(t: number): void;
  setBus(bus: EventBus<GameEvents>): void;
  info(): { van: string; vanZ: number; kitten: string | null; basket: string; lift: number };
  dispose(): void;
}

/** Seconds and metres of the basket's lift (up out of the close shot, with a pendulum swing that dies away). */
export const LIFT = { rise: 0.85, over: 1.5, swing: 0.16, swingHz: 0.9, goneAfter: 3.2 } as const;
/** The wipers' sweep period (s) and how often the kitten mews while staged `mew` (s). */
const WIPE_PERIOD = 1.3;
const MEW_EVERY = 2.6;

const smooth = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};

/** The van's distance travelled `t` s after it pulls away (accelerating to its top speed). */
export function vanTravel(t: number): number {
  const { accel, top } = FLOOD_VAN.leave;
  if (t <= 0) return 0;
  const tTop = top / accel;
  return t <= tTop ? 0.5 * accel * t * t : 0.5 * accel * tTop * tTop + top * (t - tTop);
}

/** The basket's lift `t` s in: its rise (m) and its swing about the handle (rad). */
export function liftAt(t: number): { rise: number; swing: number } {
  if (t <= 0) return { rise: 0, swing: 0 };
  const rise = LIFT.rise * smooth(t / LIFT.over);
  const swing = LIFT.swing * Math.sin(2 * Math.PI * LIFT.swingHz * t) * Math.exp(-t / 1.8) * smooth(t / 0.3);
  return { rise, swing };
}

export function buildFloodNight(o: { kit: SurfaceKit; propKit: PropKit; geos: THREE.BufferGeometry[] }): FloodNightStaging {
  const group = new THREE.Group();
  group.name = 'm28_flood_staging';
  let bus: EventBus<GameEvents> | null = null;
  const sfx = (id: GameEvents['sfx:play']['id'], pos: Vec3Tuple, gain = 1): void => {
    bus?.emit('sfx:play', { id, pos, gain });
  };

  // ---- The van: its own group on the street (never baked: it moves), hidden until staged.
  const van: FloodVanModel = buildFloodVan(o.kit, o.geos);
  const vanHome: Vec3Tuple = [PAST_VAN_SPOT.x, BA.street, FLOOD_VAN.parkZ];
  van.group.position.set(...vanHome);
  van.group.rotation.y = PAST_VAN_SPOT.yaw;
  van.group.visible = false;
  group.add(van.group);
  let vanMode: 'off' | 'park' | 'leave' | 'gone' = 'off';
  let vanT0 = 0;
  let travelled = 0;
  const unglare = [
    attachGlare(van.group, { id: 'm28_van_head', kind: 'point', color: 0xffe6c0, strength: 1.2, at: van.headAt, axis: [0, 0, 1], spread: [0.85, 0.3], side: 0.08, clear: 0.3, size: 0.08 }, () => (van.group.visible && vanMode === 'park' ? 1 : 0)),
    ...van.tailAt.map((at, i) => attachGlare(van.group, { id: `m28_van_tail_${i}`, kind: 'point', color: 0xff3a22, strength: 1.1, at, axis: [0, 0, -1], spread: [0.8, 0.3], side: 0.15, clear: 0.3, size: 0.05 }, () => (van.group.visible && vanMode === 'leave' ? 1 : 0))),
  ];

  // ---- The basket (the kitchen's own wicker basket) and young Shiro in it.
  const S = KITCHEN_DOOR.stoop.top;
  const basketHome: Vec3Tuple = [PAST_BASKET.x, S, PAST_BASKET.z];
  /** The lift hangs from the handle: a pivot over the basket, the basket under it. */
  const hang = new THREE.Group();
  hang.position.set(basketHome[0], basketHome[1] + 0.45, basketHome[2]);
  const basket = o.propKit.object('kit_kitten_basket');
  basket.position.set(0, -0.45, 0);
  basket.rotation.y = PAST_BASKET.yaw;
  hang.add(basket);
  hang.visible = false;
  group.add(hang);
  const kitFeet: Vec3Tuple = [basketHome[0], S + PAST_BASKET.feetY, basketHome[2]];
  // Facing out of the basket toward the alley (south east): the man comes from there.
  const KIT_YAW = 0.35;
  const kitten = new CatWalker({ id: 'm28_kit_shiro', look: KIT_SHIRO_LOOK, at: kitFeet, yaw: KIT_YAW }, () => null, null);
  // Under the night storm's sepia a white kitten burns to a flat cut out (as in M24's day): a little darker fur keeps its shape.
  kitten.object.traverse((ob) => {
    const m = (ob as THREE.Mesh).material;
    for (const mat of Array.isArray(m) ? m : m ? [m] : []) if (mat instanceof THREE.MeshStandardMaterial && mat.vertexColors) mat.color.setScalar(0.85);
  });
  kitten.object.visible = false;
  // In the lift the kitten rides in the basket: it is parented to the hang so it swings with it.
  const kitHolder = new THREE.Group();
  group.add(kitHolder);
  kitHolder.add(kitten.object);
  let kitMode: 'sit' | 'mew' | null = null;
  let nextMew = 0;
  let basketMode: 'home' | 'lift' | 'gone' = 'home';
  let liftT0 = 0;
  let now = 0;
  let last = 0;
  let wipe = 0;

  const placeVan = (z: number): void => {
    van.group.position.set(vanHome[0], vanHome[1], z);
  };

  const stage = (args: Record<string, unknown> | null, opt: { instant?: boolean } = {}): void => {
    if (args === null) {
      vanMode = 'off';
      van.group.visible = false;
      placeVan(vanHome[2]);
      travelled = 0;
      kitMode = null;
      kitten.object.visible = false;
      basketMode = 'home';
      hang.visible = false;
      return;
    }
    const v = args['van'];
    if (v === 'park') {
      vanMode = 'park';
      van.group.visible = true;
      placeVan(vanHome[2]);
      vanT0 = now;
      if (!opt.instant) sfx('sfx_van_engine_idle', [vanHome[0], 0.5, vanHome[2]], 0.9);
    } else if (v === 'leave') {
      van.group.visible = true;
      vanMode = opt.instant ? 'gone' : 'leave';
      vanT0 = now;
      travelled = 0;
      if (opt.instant) van.group.visible = false;
      else {
        sfx('sfx_van_door_slam', [vanHome[0] - FLOOD_VAN.width / 2, 1, vanHome[2]], 0.9);
        sfx('sfx_van_pull_away', [vanHome[0], 0.5, vanHome[2]], 1);
      }
    } else if (v === null) {
      vanMode = 'off';
      van.group.visible = false;
    }
    const k = args['kitten'];
    if (k === 'sit' || k === 'mew') {
      kitMode = k;
      kitten.object.visible = basketMode !== 'gone';
      nextMew = now + 0.4;
    } else if (k === null) {
      kitMode = null;
      kitten.object.visible = false;
    }
    const b = args['basket'];
    if (b === 'lift') {
      basketMode = opt.instant ? 'gone' : 'lift';
      liftT0 = now;
      hang.visible = !opt.instant;
      if (opt.instant) kitten.object.visible = false;
      else sfx('sfx_kitten_bell_jingle', [...basketHome], 0.8);
    } else if (b === null) {
      basketMode = 'home';
      hang.visible = false;
    }
  };

  const update = (t: number): void => {
    now = t;
    const dt = Math.min(0.05, Math.max(0, t - last));
    last = t;
    // The van: wipers while it idles; the pull away along the street, then gone in the dark.
    if (vanMode === 'park') {
      wipe += dt / WIPE_PERIOD;
      van.setWipers(0.5 - 0.5 * Math.cos(2 * Math.PI * wipe));
      van.setLamps(1, 0.35);
    } else if (vanMode === 'leave') {
      const d = vanTravel(t - vanT0);
      van.roll(d - travelled);
      travelled = d;
      placeVan(vanHome[2] + d);
      // Brake lights bright as it moves off, then the tail lights.
      van.setLamps(0.6, t - vanT0 < 0.8 ? 1 : 0.75);
      van.setWipers(0);
      if (vanHome[2] + d > FLOOD_VAN.leave.goneZ) {
        vanMode = 'gone';
        van.group.visible = false;
      }
    }
    // The lift: the hang rises and swings; the kitten rides in it.
    let lift = { rise: 0, swing: 0 };
    if (basketMode === 'lift') {
      lift = liftAt(t - liftT0);
      if (t - liftT0 > LIFT.goneAfter) {
        basketMode = 'gone';
        hang.visible = false;
        kitten.object.visible = false;
      }
    }
    hang.position.y = basketHome[1] + 0.45 + lift.rise;
    hang.rotation.x = lift.swing;
    if (basketMode === 'lift') {
      // The kitten's holder follows the hang (same pivot, same swing).
      kitHolder.position.copy(hang.position);
      kitHolder.rotation.copy(hang.rotation);
    } else {
      kitHolder.position.set(basketHome[0], basketHome[1] + 0.45, basketHome[2]);
      kitHolder.rotation.set(0, 0, 0);
    }
    if (kitMode && kitten.object.visible) {
      // Driven sitting on the blanket; the holder's frame puts it in the basket (feet relative to the pivot).
      kitten.drive([0, kitFeet[1] - (basketHome[1] + 0.45), 0], KIT_YAW, dt, { hold: 'sit' });
      // Up at the man over him (the dogcatcher stands south of the stoop), or along the alley.
      kitten.look = kitMode === 'mew' ? { yaw: 0.15, pitch: -0.45 } : { yaw: 0.25, pitch: -0.1 };
      kitten.sync(1);
      if (kitMode === 'mew' && basketMode !== 'gone' && t >= nextMew) {
        sfx('sfx_kitten_mew', [kitFeet[0], kitFeet[1] + lift.rise + 0.1, kitFeet[2]], 0.9);
        nextMew = t + MEW_EVERY;
      }
    }
  };

  return {
    group,
    stage,
    update,
    setBus: (b) => {
      bus = b;
    },
    info: () => ({ van: vanMode, vanZ: Number(van.group.position.z.toFixed(3)), kitten: kitten.object.visible ? kitMode : null, basket: basketMode, lift: Number((hang.position.y - basketHome[1] - 0.45).toFixed(3)) }),
    dispose: () => {
      for (const u of unglare) u();
      kitten.dispose();
    },
  };
}
