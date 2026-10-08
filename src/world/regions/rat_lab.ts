import * as THREE from 'three';
import { COSMETIC_MAKERS, RatAnimator, RatModel, RAT_VARIANT_IDS, isRatVariantId, RAT_STATES, type CosmeticId, type RatState, type RatVariantId, type SocketName } from '../../actors/rat';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileOf, tiledBox } from '../prefabs/geom';

/**
 * rat_lab: a staging floor for the procedural rat. Not a game region. A hero rat (any variant, any state) can circle
 * a track so gait and tail lag are real, with a camera that keeps a chosen view (front, side, three quarter ...) on it.
 * A lineup mode shows the clan and the Dobu-kai side by side. Driven by `debug.region(cmd, args)`.
 */

export type LabView = 'front' | 'side' | 'three_quarter' | 'rear' | 'top' | 'top_wide' | 'head' | 'face' | 'tail';

const VIEWS: Record<LabView, { offset: [number, number, number]; look: [number, number, number] }> = {
  front: { offset: [0, 0.075, 0.5], look: [0, 0.05, 0] },
  side: { offset: [0.52, 0.07, 0], look: [0, 0.05, 0] },
  three_quarter: { offset: [0.34, 0.14, 0.36], look: [0, 0.045, 0] },
  rear: { offset: [0.0, 0.1, -0.5], look: [0, 0.05, 0] },
  top: { offset: [0.0, 0.62, -0.05], look: [0, 0.03, -0.02] },
  top_wide: { offset: [0.0, 0.85, -0.12], look: [0, 0.03, -0.12] },
  head: { offset: [0.14, 0.085, 0.22], look: [0, 0.058, 0.07] },
  face: { offset: [0.0, 0.075, 0.3], look: [0, 0.052, 0.08] },
  /** Tail close-up from the side and above: the whole tube from the rump to the tip (P2-051). */
  tail: { offset: [0.27, 0.13, -0.1], look: [0, 0.012, -0.175] },
};

const LINEUP: Array<{ variant: RatVariantId; cosmetics: Array<[SocketName, CosmeticId]> }> = [
  { variant: 'ginko', cosmetics: [['earL', 'earring']] },
  { variant: 'tetsu', cosmetics: [['body', 'haori']] },
  { variant: 'gonzo', cosmetics: [['neck', 'silverChain']] },
  { variant: 'kobu', cosmetics: [['tail', 'bandage']] },
  { variant: 'dobu', cosmetics: [['neck', 'silverChain'], ['head', 'bandana']] },
];

/** Lineup stands (x, z, yaw). Every rat turns about 30 degrees toward the middle so the near ear and the snout both show. */
const LINEUP_SLOTS: Record<Exclude<RatVariantId, 'haru'>, { x: number; z: number; yaw: number }> = {
  ginko: { x: -0.43, z: 0.02, yaw: 0.35 },
  tetsu: { x: -0.19, z: 0.22, yaw: 0.3 },
  gonzo: { x: 0.12, z: -0.12, yaw: 0.4 },
  kobu: { x: 0.34, z: 0.14, yaw: -0.3 },
  dobu: { x: 0.5, z: 0.0, yaw: -0.5 },
};

interface HeroOpts {
  variant?: string;
  state?: string;
  view?: string;
  /** Ground speed along the track for walk, run, sneak (m/s). Defaults per state. */
  speed?: number;
  /** Rat yaw when it is not circling. */
  yaw?: number;
  /** 'all' for every socket, 'none', or a list of cosmetic ids by slot. */
  cosmetics?: 'all' | 'none' | Partial<Record<SocketName, CosmeticId>>;
  /** Circling radius (m). 0 keeps the rat in place (idle, climb, gnaw). */
  radius?: number;
  /** Fixed steps simulated before the first frame (default 90). Makes stills repeatable. */
  steps?: number;
  /** Freeze the lab after those steps (a still of one exact frame). */
  hold?: boolean;
  /** Pins the gait phase (radians) so a still shows one exact moment: 0 gathered, PI fully extended (run). */
  phase?: number;
}

const DEFAULT_SPEED: Partial<Record<RatState, number>> = { walk: 0.9, run: 1.8, sneak: 0.4, carry: 0.8, climb: 0.25 };
const ALL_COSMETICS: Record<SocketName, CosmeticId> = {
  eyes: 'sunglasses',
  neck: 'chain',
  mouth: 'toothpick',
  head: 'bandana',
  body: 'haori',
  tail: 'bandage',
  earL: 'earring',
  earR: 'earring',
};

async function build(ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'rat_lab';
  const kit = new SurfaceKit();
  const geos: THREE.BufferGeometry[] = [];
  const shadowsOn = ctx.quality.shadowMapSize > 0;

  const floorGeo = tiledBox(8, 0.2, 8, tileOf('tex_concrete_wet'));
  geos.push(floorGeo);
  const floor = new THREE.Mesh(floorGeo, kit.surface({ texture: 'tex_concrete_wet', tint: 0xb8bcc2, wet: false }));
  floor.position.y = -0.1;
  floor.receiveShadow = true;
  root.add(floor);

  // Scale references: a matchbox and a bottle cap.
  const boxGeo = new THREE.BoxGeometry(0.05, 0.015, 0.036);
  const capGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.006, 12);
  geos.push(boxGeo, capGeo);
  const matchbox = new THREE.Mesh(boxGeo, kit.surface({ color: 0xa83a30, roughness: 0.7 }));
  matchbox.position.set(-0.62, 0.0075, -0.4);
  matchbox.rotation.y = 0.5;
  const cap = new THREE.Mesh(capGeo, kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 }));
  cap.position.set(0.55, 0.003, -0.35);
  matchbox.castShadow = cap.castShadow = true;
  matchbox.receiveShadow = true;
  root.add(matchbox, cap);

  // Lighting: warm key from the front-left with shadows, cyan and magenta rims from behind, soft fill from the right.
  const key = new THREE.SpotLight(0xffe2bd, 5, 6, 0.75, 0.9, 1.4);
  key.position.set(-0.55, 1.15, 1.05);
  key.target.position.set(0, 0.04, 0);
  key.castShadow = shadowsOn;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.004;
  key.shadow.camera.near = 0.3;
  key.shadow.camera.far = 4;
  const rimCyan = new THREE.PointLight(0x2ee6d6, 0.8, 4, 1.6);
  rimCyan.position.set(-0.7, 0.45, -0.75);
  const rimMagenta = new THREE.PointLight(0xff3d8b, 0.7, 4, 1.6);
  rimMagenta.position.set(0.75, 0.4, -0.7);
  const fill = new THREE.PointLight(0xd2e0ff, 0.7, 4, 1.5);
  fill.position.set(0.8, 0.5, 0.9);
  // Soft sky and floor bounce, as every game region has, so undersides (chin, belly) are not pure black.
  const hemi = new THREE.HemisphereLight(0x6a78a8, 0x6e5e50, 0.6);
  root.add(key, key.target, rimCyan, rimMagenta, fill, hemi);

  type Mode = 'hero' | 'lineup';
  let mode: Mode = 'hero';
  let view: LabView = 'three_quarter';
  let radius = 0.45;
  let speed = 0;
  let angle = 0;
  let heroYaw = 0;
  let forced: RatState | null = null;
  let held = false;
  let phaseLock: number | null = null;
  const rats: Array<{ model: RatModel; anim: RatAnimator; baseX: number; baseZ: number; yaw: number }> = [];

  const clearRats = (): void => {
    for (const r of rats) r.model.dispose();
    rats.length = 0;
  };

  const spawn = (variant: RatVariantId, offset: number): { model: RatModel; anim: RatAnimator; baseX: number; baseZ: number; yaw: number } => {
    const model = new RatModel(variant);
    const anim = new RatAnimator(model, offset);
    root.add(model.object);
    const r = { model, anim, baseX: 0, baseZ: 0, yaw: 0 };
    rats.push(r);
    return r;
  };

  const applyCosmetics = (model: RatModel, spec: HeroOpts['cosmetics']): void => {
    if (!spec || spec === 'none') return;
    const map = spec === 'all' ? ALL_COSMETICS : spec;
    for (const [slot, id] of Object.entries(map) as Array<[SocketName, CosmeticId]>) {
      const make = COSMETIC_MAKERS[id];
      if (make) model.setCosmetic(slot, make());
    }
  };

  const setHero = (o: HeroOpts): unknown => {
    clearRats();
    mode = 'hero';
    matchbox.visible = true;
    cap.visible = true;
    const variant: RatVariantId = o.variant && isRatVariantId(o.variant) ? o.variant : 'haru';
    const state = (RAT_STATES as readonly string[]).includes(o.state ?? '') ? (o.state as RatState) : 'idle';
    forced = state;
    view = (o.view && o.view in VIEWS ? o.view : 'three_quarter') as LabView;
    speed = o.speed ?? DEFAULT_SPEED[state] ?? 0;
    const moving = state === 'walk' || state === 'run' || state === 'sneak' || state === 'carry';
    radius = o.radius ?? (moving ? 0.45 : 0);
    heroYaw = o.yaw ?? 0;
    angle = 0;
    phaseLock = typeof o.phase === 'number' ? o.phase : null;
    const r = spawn(variant, 0.3);
    applyCosmetics(r.model, o.cosmetics);
    if (state === 'carry' && !(o.cosmetics && o.cosmetics !== 'none')) r.model.setCosmetic('mouth', COSMETIC_MAKERS.capsule());
    stepAll(0, true);
    // Let blend, tail and phase settle so the first screenshot is a real mid-gait frame.
    held = false;
    for (let i = 0; i < (o.steps ?? 90); i++) stepAll(1 / 60, false);
    held = o.hold === true;
    return { variant, state, view, speed, radius };
  };

  const setLineup = (o: { cosmetics?: boolean; state?: string; steps?: number; hold?: boolean }): unknown => {
    clearRats();
    mode = 'lineup';
    matchbox.visible = false;
    cap.visible = false;
    phaseLock = null;
    forced = (RAT_STATES as readonly string[]).includes(o.state ?? '') ? (o.state as RatState) : 'idle';
    const withCos = o.cosmetics !== false;
    // A shallow arc facing the camera: the big ones stand back so nobody hides a face, the pup stands in front.
    LINEUP.forEach((entry, i) => {
      const r = spawn(entry.variant, i * 1.7);
      const slot = LINEUP_SLOTS[entry.variant as keyof typeof LINEUP_SLOTS];
      r.baseX = slot.x;
      r.baseZ = slot.z;
      r.yaw = slot.yaw;
      if (withCos) for (const [s2, id] of entry.cosmetics) r.model.setCosmetic(s2, COSMETIC_MAKERS[id]());
    });
    stepAll(0, true);
    held = false;
    for (let i = 0; i < (o.steps ?? 90); i++) stepAll(1 / 60, false);
    held = o.hold === true;
    return { variants: LINEUP.map((e) => e.variant) };
  };

  const heroPos = new THREE.Vector3();
  const heroQuat = new THREE.Quaternion();

  function stepAll(dt: number, snap: boolean): void {
    void snap;
    if (mode === 'hero') {
      const r = rats[0];
      if (!r) return;
      const moving = radius > 0 && speed > 0;
      if (moving) {
        angle += (speed / radius) * dt;
        r.model.object.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius - radius);
        // Heading is the tangent of the circle (forward = (sin yaw, cos yaw)).
        r.model.object.rotation.y = angle + Math.PI / 2;
      } else {
        r.model.object.position.set(0, 0, 0);
        r.model.object.rotation.y = heroYaw;
      }
      if (phaseLock !== null) r.anim.phase = phaseLock;
      r.anim.update(dt, { speed: moving ? speed : forced === 'climb' ? speed : 0, forced, turn: moving ? speed / radius : 0 });
      r.model.object.updateMatrixWorld(true);
      r.model.object.getWorldPosition(heroPos);
      r.model.object.getWorldQuaternion(heroQuat);
    } else {
      for (const r of rats) {
        r.model.object.position.set(r.baseX, 0, r.baseZ);
        r.model.object.rotation.y = r.yaw;
        r.anim.update(dt, { speed: 0, forced });
      }
    }
  }

  const camPos = new THREE.Vector3();
  const lv = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  /** Lights ride with the camera so every view is lit the same way: key high and to the camera's left, rims behind the subject. */
  const lightMul = { key: 1, fill: 1, rim: 1 };
  const placeLights = (cam: THREE.Vector3, look: THREE.Vector3): void => {
    lv.copy(look).sub(cam);
    const dist = lv.length();
    lv.y = 0;
    lv.normalize();
    right.crossVectors(lv, up).normalize();
    // Intensity follows the square of the distance so a lineup is lit like a close-up.
    const d2 = Math.max(dist, 0.62) ** 2;
    key.intensity = (mode === 'lineup' ? 4.6 : 10) * d2 * lightMul.key;
    fill.intensity = 1.6 * d2 * lightMul.fill;
    rimCyan.intensity = 1.3 * d2 * lightMul.rim;
    rimMagenta.intensity = 1.1 * d2 * lightMul.rim;
    key.position.copy(cam).addScaledVector(right, -0.35 * dist).addScaledVector(up, 0.55 + 0.3 * dist);
    key.target.position.copy(look);
    fill.position.copy(cam).addScaledVector(right, 0.5 * dist).addScaledVector(up, 0.25);
    rimCyan.position.copy(look).addScaledVector(lv, 0.5 * dist + 0.2).addScaledVector(right, -0.45).addScaledVector(up, 0.3);
    rimMagenta.position.copy(look).addScaledVector(lv, 0.5 * dist + 0.2).addScaledVector(right, 0.45).addScaledVector(up, 0.28);
  };
  const camLook = new THREE.Vector3();
  // The shared lighting rig keeps a fill and a rim light that follow the subject; without a focus they sit at the origin,
  // right under the rat, and blow out its belly and the floor. Point them at the subject like the game does.
  const focusFeet = new THREE.Vector3();
  const focusToCam = new THREE.Vector3(0, 0, 1);
  const lightFocus = (): { feet: THREE.Vector3; toCamera: THREE.Vector3 } => ({ feet: focusFeet, toCamera: focusToCam });
  const FOV = 36;
  const LINEUP_FOV = 40;

  const cameraRig = (camera: THREE.PerspectiveCamera): boolean => {
    if (rats.length === 0) return false;
    const fov = mode === 'lineup' ? LINEUP_FOV : FOV;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.near = 0.01;
      camera.updateProjectionMatrix();
    }
    if (mode === 'lineup') {
      camera.position.set(0, 0.2, 0.98);
      camera.lookAt(0, 0.075, 0);
      placeLights(camera.position, new THREE.Vector3(0, 0.075, 0));
      focusFeet.set(0, 0, 0);
      focusToCam.set(camera.position.x, 0, camera.position.z);
      return true;
    }
    const v = VIEWS[view];
    const scale = rats[0]?.model.params.scale ?? 1;
    const k = Math.pow(scale, 0.85);
    // Offsets are in the rat's heading frame; scale with rat size so Gonzo and Kobu fill the same frame.
    // Climbing and gnawing rats stand tall: raise the frame.
    const tall = forced === 'climb' ? 0.075 : forced === 'gnaw' ? 0.04 : 0;
    camPos.set(v.offset[0] * k, v.offset[1] * k + tall, v.offset[2] * k).applyQuaternion(heroQuat).add(heroPos);
    camLook.set(v.look[0] * k, v.look[1] * k + tall, v.look[2] * k).applyQuaternion(heroQuat).add(heroPos);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    placeLights(camPos, camLook);
    focusFeet.set(camLook.x, 0, camLook.z);
    focusToCam.set(camPos.x - camLook.x, 0, camPos.z - camLook.z);
    return true;
  };

  const debugCommand = (cmd: string, args: unknown): unknown => {
    const a = (args ?? {}) as Record<string, unknown>;
    switch (cmd) {
      case 'hero':
        return setHero(a as HeroOpts);
      case 'lineup':
        return setLineup(a as { cosmetics?: boolean; state?: string; steps?: number; hold?: boolean });
      case 'lights': {
        // Debug: multiply the light levels (the placeLights scale still applies on top for key, fill and rims).
        if (typeof a.hemi === 'number') hemi.intensity = a.hemi;
        lightMul.key = typeof a.key === 'number' ? a.key : lightMul.key;
        lightMul.fill = typeof a.fill === 'number' ? a.fill : lightMul.fill;
        lightMul.rim = typeof a.rim === 'number' ? a.rim : lightMul.rim;
        return { ...lightMul, hemi: hemi.intensity };
      }
      case 'anatomy': {
        // The rig of a variant (default: the hero's): bones, parents, lengths, triangle and draw call budget, the tail tube.
        const want = typeof a.variant === 'string' && isRatVariantId(a.variant) ? a.variant : null;
        const hero = rats[0]?.model;
        if (hero && (!want || hero.params.id === want)) return hero.anatomy();
        const m = new RatModel(want ?? 'haru');
        const out = m.anatomy();
        m.dispose();
        return out;
      }
      case 'info': {
        const r = rats[0];
        return {
          mode,
          view,
          rats: rats.length,
          variants: RAT_VARIANT_IDS,
          state: r?.anim.state,
          phase: r?.anim.phase,
          pose: r?.anim.pose,
          tailLag: r?.model.tailLag(),
          tailPoints: r ? Array.from({ length: r.model.tail.n }, (_, i) => r.model.tail.point(i)) : [],
          sockets: r ? Object.fromEntries((Object.keys(r.model.sockets) as SocketName[]).map((s) => [s, r.model.cosmeticIn(s) ? true : false])) : {},
        };
      }
      default:
        return undefined;
    }
  };

  // Start with Haru in three quarter view so `loadRegion('rat_lab')` shows something.
  setHero({ variant: 'haru', state: 'idle', view: 'three_quarter' });

  return {
    id: 'rat_lab',
    root,
    colliders: [],
    anchors: { start: { pos: new THREE.Vector3(0, 0, 0), yaw: 0 } },
    cameraPoses: {},
    practicals: [],
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 1.6 },
    groundY: 0,
    cameraRig,
    lightFocus,
    debugCommand,
    update: (_t, dt) => {
      if (held) return;
      stepAll(dt, false);
    },
    dispose: () => {
      clearRats();
      for (const g of geos) g.dispose();
      kit.dispose();
    },
  };
}

export const ratLab: RegionModule = {
  id: 'rat_lab',
  build: (ctx) => build(ctx),
};
