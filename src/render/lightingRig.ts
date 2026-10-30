import * as THREE from 'three';
import type { LightingPreset } from './look';

const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }';
const SKY_FRAG = 'varying vec3 vDir; uniform vec3 top; uniform vec3 horizon; void main(){ float t = smoothstep(-0.05, 0.6, vDir.y); gl_FragColor = vec4(mix(horizon, top, t), 1.0); }';

export interface ShadowBounds {
  center: THREE.Vector3;
  /** Half size of the key light shadow box in meters (keep it tight: the world is rat scale). */
  halfSize: number;
  /** The box follows the player (rat scale: a 5 m box keeps can sized shadows sharp). Without a player it stays at `center`. */
  follow?: boolean;
}

/**
 * The readability lights have no visible source (STYLE_BIBLE), but a point light near the camera puts a mirror highlight
 * on every glossy surface the rat faces: a camera flash spot on cabinet doors and the back door (P2-047). Their decay is
 * this marker value, and the point light loop of three's shader chunk keeps only `READABILITY_SPECULAR` of the specular
 * from a light with it, so the follow lights are (almost) diffuse only. No other light may use this decay.
 */
export const READABILITY_DECAY = 1.625;
export const READABILITY_SPECULAR = 0;

const RE_DIRECT = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

/**
 * P5-049: the point and spot loops run the BRDF (`RE_Direct`) only for a light that reaches the fragment. three sets
 * `directLight.visible` false exactly when the light's colour there is zero (past its cutoff distance, outside a spot's
 * cone, intensity 0), and the BRDF of a zero colour adds zero, so the picture is the same. Every light still costs its
 * distance test per fragment, but a lamp in another room no longer costs a full BRDF on every pixel (the storm drains'
 * entrance chamber with the reach's 16 lights in the scene: stable GPU cost 18.5 ms down to 4.5 at Medium DPR 2).
 */
export const SKIP_UNLIT = 'if ( directLight.visible ) ';

/** Patches the point light loop of `lights_fragment_begin` (pure string edit; returns the input when it does not match). */
export function patchPointLightLoop(chunk: string): string {
  const a = chunk.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )');
  const b = chunk.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
  if (a < 0 || b < a) return chunk;
  const loop = chunk.slice(a, b);
  const at = loop.indexOf(RE_DIRECT);
  if (at < 0 || loop.includes('nzSpec')) return chunk;
  // Braces: the unrolled loop pastes the body once per light into one scope, so the temporary needs its own block.
  // P5-049: a light that does not reach this fragment (past its cutoff distance, zero colour) is skipped (`SKIP_UNLIT`).
  const patched =
    `${SKIP_UNLIT}{ vec3 nzSpec = reflectedLight.directSpecular; ${RE_DIRECT} ` +
    `if ( abs( pointLight.decay - ${READABILITY_DECAY.toFixed(3)} ) < 0.001 ) reflectedLight.directSpecular = mix( nzSpec, reflectedLight.directSpecular, ${READABILITY_SPECULAR.toFixed(2)} ); }`;
  return chunk.slice(0, a) + loop.slice(0, at) + patched + loop.slice(at + RE_DIRECT.length) + chunk.slice(b);
}

/**
 * P2-020: carried lights (flashlights, bike headlights, `actors/ai/carrierLights.ts`) light the floor ahead of a human
 * at rat height; on wet tile their full mirror highlight is a white streak that swallows a rat standing in the pool. A spot
 * light with this decay keeps only `CARRIED_SPECULAR` of its specular. No other spot light may use this decay.
 */
export const CARRIED_DECAY = 1.004;
export const CARRIED_SPECULAR = 0.15;

/** Patches the spot light loop of `lights_fragment_begin` the same way (pure; returns the input when it does not match). */
export function patchSpotLightLoop(chunk: string): string {
  const a = chunk.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
  const b = chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  if (a < 0 || b < a) return chunk;
  const loop = chunk.slice(a, b);
  const at = loop.indexOf(RE_DIRECT);
  if (at < 0 || loop.includes('nzSpotSpec')) return chunk;
  const patched =
    `${SKIP_UNLIT}{ vec3 nzSpotSpec = reflectedLight.directSpecular; ${RE_DIRECT} ` +
    `if ( abs( spotLight.decay - ${CARRIED_DECAY.toFixed(3)} ) < 0.0005 ) reflectedLight.directSpecular = mix( nzSpotSpec, reflectedLight.directSpecular, ${CARRIED_SPECULAR.toFixed(2)} ); }`;
  return chunk.slice(0, a) + loop.slice(0, at) + patched + loop.slice(at + RE_DIRECT.length) + chunk.slice(b);
}

// Before any material compiles (this module is imported by the render system).
THREE.ShaderChunk.lights_fragment_begin = patchSpotLightLoop(patchPointLightLoop(THREE.ShaderChunk.lights_fragment_begin));

/** Default reach of the follow fill (m); a region's look may shorten it (`LightingPreset.fillDistance`, P2B-019). */
export const FILL_DISTANCE = 4;

/** Readability light placement around the rat (m): fill height; rim height, distance behind and to the side. */
const FILL_HEIGHT = 0.45;
const RIM_HEIGHT = 0.3;
const RIM_BACK = 0.45;
const RIM_SIDE = 0.2;
/** A wall closer than this beyond the rim gets dimmed rim light (m). */
export const RIM_WALL_CLEAR = 0.55;

/** Closest the rim slides toward the rat when a wall is near (m, horizontal). */
export const RIM_MIN_REACH = 0.1;

/** Horizontal rim distance from the rat for a wall `hit` meters away (normal distance `reach`): RIM_WALL_CLEAR off the wall. Pure. */
export function rimReach(hit: number, reach: number): number {
  return Math.min(reach, Math.max(RIM_MIN_REACH, hit - RIM_WALL_CLEAR));
}

/**
 * Rim light factor for a wall `gap` meters beyond the rim (negative: the rim is inside it). A point light at 0.2 m from a
 * pale wall lights it about 5 times brighter than it lights the rat: full rim from 0.55 m, none under 0.12 m. Pure.
 */
export function rimWallScale(gap: number): number {
  const t = Math.min(1, Math.max(0, (gap - 0.12) / (RIM_WALL_CLEAR - 0.12)));
  return t * t * (3 - 2 * t);
}

/** A wall closer than this to the fill, beyond the rat, gets a dimmer fill (m; the rat itself is 0.35 m from the fill). */
export const FILL_WALL_CLEAR = 0.9;

/** Fill factor for a wall `dist` meters from the fill on the far side of the rat: 0.75 at 0.4 m or closer, 1 from 0.9 m. Pure. */
export function fillWallScale(dist: number): number {
  const t = Math.min(1, Math.max(0, (dist - 0.4) / (FILL_WALL_CLEAR - 0.4)));
  return 0.75 + 0.25 * t * t * (3 - 2 * t);
}

/**
 * Intensity factor for a readability light lowered to `y` (m over the feet) from its normal height `full` in a tunnel. The
 * illuminance right under a point light goes as 1 / y^decay (1.6), so a full strength light 7 cm over the floor lit it 20
 * times brighter (the blown fridge pocket floor). Exponent 1.1 fixed that but made pipes and drawers black (tight_pipe_inside
 * mean 0.23 to 0.07); 0.45 keeps about 0.43 at 7 cm: the pocket floor reads lit, not blown, and pipes keep their light. Pure.
 */
export const TUNNEL_EXP = 0.45;
export function tunnelScale(y: number, full: number): number {
  if (y >= full) return 1;
  return Math.pow(Math.max(0.01, y) / full, TUNNEL_EXP);
}

/**
 * Per-scene lighting: hemisphere fill, key directional (moon or sun, the only default shadow caster), sky dome and
 * exponential fog. `apply` re-targets all of it to a LightingPreset, so changing time of day is one call.
 */
export class LightingRig {
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
  readonly key = new THREE.DirectionalLight(0xffffff, 1);
  /** Readability lights that follow the rat: soft fill on the camera side, cool rim on the far side. No shadows, no visible source. */
  readonly fill = new THREE.PointLight(0xffffff, 0, FILL_DISTANCE, READABILITY_DECAY);
  readonly rim = new THREE.PointLight(0xffffff, 0, 4, READABILITY_DECAY);
  readonly fog = new THREE.FogExp2(0x000000, 0.05);
  private readonly sky: THREE.Mesh;
  private readonly skyUniforms = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } };
  private bounds: ShadowBounds = { center: new THREE.Vector3(), halfSize: 5 };

  constructor(readonly scene: THREE.Scene, shadowMapSize: number) {
    this.hemi.name = 'rig:hemi';
    this.key.name = 'rig:key';
    this.fill.name = 'rig:fill';
    this.rim.name = 'rig:rim';
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.012;
    this.key.shadow.radius = 3;
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 12),
      new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG }),
    );
    this.sky.name = 'rig:sky';
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.sky.scale.setScalar(40);
    scene.add(this.hemi, this.key, this.key.target, this.sky, this.fill, this.rim);
    scene.fog = this.fog;
    this.setShadowBounds(this.bounds);
  }

  setShadowBounds(b: ShadowBounds): void {
    this.bounds = b;
    const c = this.key.shadow.camera;
    c.left = -b.halfSize;
    c.right = b.halfSize;
    c.top = b.halfSize;
    c.bottom = -b.halfSize;
    c.near = 0.5;
    c.far = b.halfSize * 6;
    c.updateProjectionMatrix();
    this.key.target.position.copy(b.center);
    this.key.target.updateMatrixWorld();
  }

  /**
   * Moves the shadow box (and the key light with it, same direction) to `c`, snapped to whole shadow texels in light
   * space so the shadows do not shimmer while the box follows the player.
   */
  setShadowCenter(c: THREE.Vector3): void {
    const key = this.key;
    const offset = key.position.clone().sub(key.target.position);
    const dir = offset.clone().normalize().negate();
    if (dir.lengthSq() < 0.5) return;
    const texel = (2 * this.bounds.halfSize) / key.shadow.mapSize.x;
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
    const inv = m.clone().invert();
    const l = c.clone().applyMatrix4(inv);
    l.x = Math.round(l.x / texel) * texel;
    l.y = Math.round(l.y / texel) * texel;
    const snapped = l.applyMatrix4(m);
    this.bounds = { ...this.bounds, center: snapped };
    key.target.position.copy(snapped);
    key.position.copy(snapped).add(offset);
    key.target.updateMatrixWorld();
  }

  apply(p: LightingPreset, shadowsEnabled = true): void {
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    this.key.color.setHex(p.keyColor);
    this.key.intensity = p.keyIntensity;
    this.key.castShadow = shadowsEnabled;
    const el = THREE.MathUtils.degToRad(p.keyElevationDeg);
    const az = THREE.MathUtils.degToRad(p.keyAzimuthDeg);
    const d = this.bounds.halfSize * 3;
    this.key.position.set(
      this.bounds.center.x + Math.sin(az) * Math.cos(el) * d,
      this.bounds.center.y + Math.sin(el) * d,
      this.bounds.center.z + Math.cos(az) * Math.cos(el) * d,
    );
    this.fillPreset.setHex(p.fillColor);
    this.fill.color.copy(this.fillPreset);
    if (this.probeFill) this.fill.color.copy(this.probeFill.color);
    this.fill.visible = p.fillIntensity > 0;
    this.fill.distance = p.fillDistance ?? FILL_DISTANCE;
    this.tunnelFill = p.tunnelFill ?? 1;
    this.rimPreset.setHex(p.rimColor);
    this.rim.color.copy(this.probeFill ? this.probeFill.rimColor : this.rimPreset);
    this.rim.visible = p.rimIntensity > 0;
    this.setReadability(p.fillIntensity, p.rimIntensity);
    this.fog.color.setHex(p.fogColor);
    this.fog.density = p.fogDensity;
    this.skyUniforms.top.value.setHex(p.skyTop);
    this.skyUniforms.horizon.value.setHex(p.skyHorizon);
  }

  /**
   * Base intensities of the readability lights (the preset times the debug readability scale). `setFocus` scales them per
   * frame for tunnels and walls, so this is the only place that sets the full value.
   */
  setReadability(fill: number, rim: number): void {
    this.fillBase = fill;
    this.rimBase = rim;
    this.fill.intensity = fill * this.fillScale * this.probeScale;
    this.rim.intensity = rim * this.rimScale;
  }

  /**
   * P2B-007: the follow fill follows the light around the rat (`render/probes.ts` `fillFromProbe`): a factor on its
   * intensity and the colour it takes. Null puts the preset's colour and full intensity back (Low, no probe grid).
   */
  setProbeFill(f: { scale: number; color: THREE.Color; rimColor: THREE.Color } | null): void {
    this.probeFill = f;
    this.probeScale = f ? f.scale : 1;
    this.fill.color.copy(f ? f.color : this.fillPreset);
    this.rim.color.copy(f ? f.rimColor : this.rimPreset);
    this.fill.intensity = this.fillBase * this.fillScale * this.probeScale;
  }

  /** The preset's fill colour (linear), before any probe tint. */
  get fillPresetColor(): THREE.Color {
    return this.fillPreset;
  }

  /** The look's rim colour (linear), before any probe tint. */
  get rimPresetColor(): THREE.Color {
    return this.rimPreset;
  }

  /**
   * Free distance along a ray from `origin` in unit direction `dir`, up to `max` (null = nothing hit). The region runtime
   * gives the physics world here, so the rim light can back off a wall; without it the rim is never clamped.
   */
  clearance: ((origin: THREE.Vector3, dir: THREE.Vector3, max: number) => number | null) | null = null;

  /**
   * Places the readability lights around the rat's feet. `toCamera` is the horizontal direction from the rat to the camera
   * (any length; zero keeps the last one). Fill sits above and toward the camera so the rat's back and the floor ahead glow;
   * the rim sits above and beyond the rat so its silhouette gets an edge.
   *
   * `low` (0 to 1, the camera's tunnel framing): under a low ceiling the fill and rim drop to just above the rat's back, so
   * they light the rat and the underside over it (from above the board or drawer they only lit its top and left the ceiling
   * pure black). A point light a few cm over the floor burns a blown disc into it (P2-047: the fridge pocket floor), so the
   * intensity drops with the height (`tunnelScale`): the floor right under the light gets about what it gets at full height.
   *
   * The rim faces where the rat is going, so a rat close to a wall put the rim against the wall: a glowing spot in every
   * region (P2-047). A ray from the rat toward the rim (`clearance`) dims it when the wall is near (`rimWallScale`).
   */
  setFocus(feet: THREE.Vector3, toCamera: THREE.Vector3, low = 0): void {
    const h = Math.hypot(toCamera.x, toCamera.z);
    if (h > 1e-4) this.focusDir.set(toCamera.x / h, 0, toCamera.z / h);
    const d = this.focusDir;
    const k = Math.min(1, Math.max(0, low));
    // In a tunnel the fill keeps its distance (closer it burns the rat and the pocket walls white).
    const fillY = FILL_HEIGHT + (0.07 - FILL_HEIGHT) * k;
    const rimY = RIM_HEIGHT + (0.06 - RIM_HEIGHT) * k;
    this.fill.position.set(feet.x + d.x * 0.35, feet.y + fillY, feet.z + d.z * 0.35);
    const rx = -d.x * RIM_BACK - d.z * RIM_SIDE;
    const rz = -d.z * RIM_BACK + d.x * RIM_SIDE;
    this.rim.position.set(feet.x + rx, feet.y + rimY, feet.z + rz);
    this.fillScale = tunnelScale(fillY, FILL_HEIGHT) * (1 + (this.tunnelFill - 1) * k);
    let wall = 1;
    if (this.clearance) {
      // Near a wall the rim slides in toward the rat so it stays RIM_WALL_CLEAR off the wall, and dims so the rat gets the
      // same edge light as before; only when even that is too close does it fade out.
      const reach = Math.hypot(rx, rz);
      this.rayOrigin.set(feet.x, feet.y + rimY, feet.z);
      this.rayDir.set(rx / reach, 0, rz / reach);
      const hit = this.clearance(this.rayOrigin, this.rayDir, reach + RIM_WALL_CLEAR);
      if (hit !== null) {
        const r = rimReach(hit, reach);
        this.rim.position.set(feet.x + this.rayDir.x * r, feet.y + rimY, feet.z + this.rayDir.z * r);
        const lift = rimY - 0.06;
        wall = Math.pow(Math.hypot(r, lift) / Math.hypot(reach, lift), READABILITY_DECAY) * rimWallScale(hit - r);
      }
    }
    this.rimScale = tunnelScale(rimY, RIM_HEIGHT) * wall;
    if (this.clearance) {
      // The fill lights the wall just beyond a rat that faces one (a warm patch over its head): dim it a little there.
      this.rayOrigin.set(this.fill.position.x, feet.y + fillY, this.fill.position.z);
      this.rayDir.set(-d.x, 0, -d.z);
      const hit = this.clearance(this.rayOrigin, this.rayDir, FILL_WALL_CLEAR);
      this.fillScale *= fillWallScale(hit === null ? Infinity : hit);
    }
    this.fill.intensity = this.fillBase * this.fillScale * this.probeScale;
    this.rim.intensity = this.rimBase * this.rimScale;
  }

  /** P3-025: the region look's factor on the fill under tunnel framing (`LightingPreset.tunnelFill`). */
  private tunnelFill = 1;
  private readonly focusDir = new THREE.Vector3(0, 0, 1);
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  /** Readability intensities (preset times the debug scale) and the per frame tunnel and wall factors. */
  private fillBase = 0;
  private rimBase = 0;
  private fillScale = 1;
  private rimScale = 1;
  /** P2B-007 probe factor on the fill and the preset's fill colour (`setProbeFill`). */
  private probeScale = 1;
  private probeFill: { scale: number; color: THREE.Color; rimColor: THREE.Color } | null = null;
  private readonly fillPreset = new THREE.Color(0xffffff);
  private readonly rimPreset = new THREE.Color(0xffffff);

  /** Keeps the sky dome centred on the camera so it never parallaxes. */
  follow(camera: THREE.Camera): void {
    camera.getWorldPosition(this.sky.position);
  }

  dispose(): void {
    this.scene.remove(this.hemi, this.key, this.key.target, this.sky, this.fill, this.rim);
    this.key.shadow.map?.dispose();
    this.sky.geometry.dispose();
    (this.sky.material as THREE.Material).dispose();
    this.scene.fog = null;
  }
}
