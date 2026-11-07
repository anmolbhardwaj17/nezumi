import * as THREE from 'three';

/** Instance counts for a rain amount (0..1+). Pure so it can be tested. */
export function rainCounts(amount: number, capStreaks: number, capSplashes: number): { streaks: number; splashes: number } {
  const a = Math.max(0, amount);
  return {
    streaks: Math.min(capStreaks, Math.round(capStreaks * Math.min(1, a))),
    splashes: Math.min(capSplashes, Math.round(capSplashes * Math.min(1, a))),
  };
}

const STREAK_VERT = /* glsl */ `
  attribute vec4 aSeed;          // x,z in 0..1, y start phase, w speed jitter
  uniform float uTime;
  uniform vec3 uCenter;          // camera position
  uniform vec3 uVolume;          // box size (x, height, z)
  uniform vec2 uWind;            // horizontal slant per meter of fall
  uniform float uLean;           // how much of the slant the streak's own line shows
  uniform vec2 uShift;           // keeps a hard slant's columns round the camera (P6-023)
  uniform vec4 uRoof;            // no rain under this box: x0, z0, x1, z1 (P6-024: a shed in an open region)
  uniform vec4 uSea;             // P6-025: over this box the rain falls on to uSeaFloor.x instead of y 0
  uniform vec2 uSeaFloor;        // x: the sea's level, y: 1 keeps the fall's box round the camera's height
  uniform float uLen;
  uniform float uWidth;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float speed = 7.0 + aSeed.w * 3.0;
    float y = mod(aSeed.y * uVolume.y - uTime * speed, uVolume.y);
    vec2 xz = (aSeed.xz) * uVolume.xz;
    xz = mod(xz - uCenter.xz + uVolume.xz * 0.5, uVolume.xz) - uVolume.xz * 0.5 + uCenter.xz;
    xz += uWind * (uVolume.y - y) + uShift;
    float wy = uSeaFloor.y > 0.5 ? mod(y - uCenter.y + uVolume.y * 0.45, uVolume.y) - uVolume.y * 0.45 + uCenter.y : y;
    vec3 base = vec3(xz.x, wy, xz.y);
    float floorY = (xz.x > uSea.x && xz.x < uSea.z && xz.y > uSea.y && xz.y < uSea.w) ? uSeaFloor.x : 0.0;
    if (xz.x > uRoof.x && xz.x < uRoof.z && xz.y > uRoof.y && xz.y < uRoof.w) {
      vUv = uv;
      vFade = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec3 dir = normalize(vec3(uWind.x * uLean, -1.0, uWind.y * uLean));
    vec3 toCam = normalize(cameraPosition - base);
    vec3 right = normalize(cross(dir, toCam));
    vec3 pos = base + dir * (position.y * uLen) + right * (position.x * uWidth);
    vUv = uv;
    float d = distance(base, uCenter);
    vFade = smoothstep(uVolume.x * 0.5, uVolume.x * 0.15, d) * smoothstep(floorY, floorY + 0.15, wy) * smoothstep(0.25, 0.9, d);
    gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  }
`;

const STREAK_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAlpha;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float along = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
    float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
    float a = along * across * vFade * uAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

const SPLASH_VERT = /* glsl */ `
  attribute vec4 aSeed;          // x,z in 0..1, phase, rate jitter
  uniform float uTime;
  uniform vec3 uCenter;
  uniform vec2 uArea;
  uniform vec4 uRoof;            // no rings under the shed (P6-024)
  uniform vec4 uOff;             // nor off the floor's edge (P6-024: the sea past a dock's lip)
  uniform vec4 uOn;              // nor outside this box (P6-032: a roof with air on every side); x1 under x0: no limit
  uniform float uGroundY;
  varying vec2 vUv;
  varying float vLife;
  varying float vFade;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    float t = uTime * (1.6 + aSeed.w * 0.8) + aSeed.z * 10.0;
    float cycle = floor(t);
    float life = fract(t);
    vec2 jitter = vec2(hash(aSeed.xz + cycle), hash(aSeed.zx + cycle * 1.7));
    vec2 xz = (aSeed.xz + jitter) * uArea;
    xz = mod(xz - uCenter.xz + uArea * 0.5, uArea) - uArea * 0.5 + uCenter.xz;
    float r = mix(0.012, 0.075, life);
    bool outside = uOn.z > uOn.x && (xz.x < uOn.x || xz.x > uOn.z || xz.y < uOn.y || xz.y > uOn.w);
    if (outside || (xz.x > uRoof.x && xz.x < uRoof.z && xz.y > uRoof.y && xz.y < uRoof.w) || (xz.x > uOff.x && xz.x < uOff.z && xz.y > uOff.y && xz.y < uOff.w)) {
      vUv = uv;
      vLife = 1.0;
      vFade = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec3 pos = vec3(xz.x + position.x * r * 2.0, uGroundY + 0.004, xz.y + position.y * r * 2.0);
    vUv = uv;
    vLife = life;
    vFade = smoothstep(uArea.x * 0.5, uArea.x * 0.2, distance(xz, uCenter.xz));
    gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  }
`;

const SPLASH_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAlpha;
  varying vec2 vUv;
  varying float vLife;
  varying float vFade;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float ring = smoothstep(0.55, 0.8, d) * smoothstep(1.0, 0.82, d);
    float a = ring * (1.0 - vLife) * vFade * uAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

function instancedFrom(base: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const pos = base.getAttribute('position');
  const uv = base.getAttribute('uv');
  const idx = base.getIndex();
  g.setAttribute('position', pos);
  g.setAttribute('uv', uv);
  if (idx) g.setIndex(idx);
  base.dispose(); // the instanced geometry shares its attributes; the plane itself is a temporary
  return g;
}

function seeds(count: number, seed: number): Float32Array {
  // Small deterministic generator (mulberry32) so rain layout is stable between runs.
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Float32Array(count * 4);
  for (let i = 0; i < out.length; i++) out[i] = rnd();
  return out;
}

/**
 * Instanced rain: billboard streaks falling through a box around the camera plus ring splashes on the ground.
 * All motion is in the vertex shader (no per-frame CPU work except uniforms), so thousands cost one draw call each.
 */
export class RainFx {
  readonly group = new THREE.Group();
  private readonly streaks: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly splashes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly streakMat: THREE.ShaderMaterial;
  private readonly splashMat: THREE.ShaderMaterial;
  private amount = 0;
  private baseWind = 0;
  /** P6-023: the typhoon's slant (x, z), or null for the weather's. */
  private slant: [number, number] | null = null;
  /** P6-024: the shed the rain stays out of, or null. */
  private roof: [number, number, number, number] | null = null;
  private readonly capStreaks: number;
  private readonly capSplashes: number;

  constructor(capStreaks: number, capSplashes: number, groundY = 0) {
    this.capStreaks = capStreaks;
    this.capSplashes = capSplashes;
    this.group.name = 'rain';
    this.group.visible = false;

    const quad = new THREE.PlaneGeometry(1, 1);
    quad.translate(0, -0.5, 0); // origin at the head; the streak trails behind (toward +dir with position.y in -1..0)
    const sg = instancedFrom(quad);
    sg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds(capStreaks, 1337), 4));
    this.streakMat = new THREE.ShaderMaterial({
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uVolume: { value: new THREE.Vector3(7, 3.2, 7) },
        uWind: { value: new THREE.Vector2(0.05, 0.02) },
        uLean: { value: 0.5 },
        uShift: { value: new THREE.Vector2(0, 0) },
        uRoof: { value: new THREE.Vector4(0, 0, 0, 0) },
        uSea: { value: new THREE.Vector4(0, 0, 0, 0) },
        uSeaFloor: { value: new THREE.Vector2(0, 0) },
        uLen: { value: 0.32 },
        uWidth: { value: 0.0042 },
        uColor: { value: new THREE.Color(0xb9d6ea) },
        uAlpha: { value: 0.42 },
      },
    });
    this.streaks = new THREE.Mesh(sg, this.streakMat);
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 10;

    const flat = new THREE.PlaneGeometry(1, 1);
    flat.rotateX(-Math.PI / 2);
    const pg = instancedFrom(flat);
    pg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds(capSplashes, 4242), 4));
    this.splashMat = new THREE.ShaderMaterial({
      vertexShader: SPLASH_VERT,
      fragmentShader: SPLASH_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uArea: { value: new THREE.Vector2(5, 5) },
        uRoof: { value: new THREE.Vector4(0, 0, 0, 0) },
        uOff: { value: new THREE.Vector4(0, 0, 0, 0) },
        uOn: { value: new THREE.Vector4(0, 0, -1, 0) },
        uGroundY: { value: groundY },
        uColor: { value: new THREE.Color(0xcfe4f2) },
        uAlpha: { value: 0.55 },
      },
    });
    this.splashes = new THREE.Mesh(pg, this.splashMat);
    this.splashes.frustumCulled = false;
    this.splashes.renderOrder = 9;

    this.group.add(this.streaks, this.splashes);
  }

  /** 0 = off. 1 = full rain. Above 1 is clamped to full (heavier weather also slants more via wind). */
  setAmount(amount: number): void {
    this.amount = amount;
    const c = rainCounts(amount, this.capStreaks, this.capSplashes);
    this.streaks.geometry.instanceCount = c.streaks;
    this.splashes.geometry.instanceCount = c.splashes;
    this.group.visible = c.streaks > 0;
  }

  get active(): boolean {
    return this.amount > 0;
  }

  /** P2B-025: instances drawn now (0 while hidden) and the buffers' caps. */
  live(): { streaks: number; splashes: number; capStreaks: number; capSplashes: number } {
    const on = this.group.visible;
    return { streaks: on ? this.streaks.geometry.instanceCount : 0, splashes: on ? this.splashes.geometry.instanceCount : 0, capStreaks: this.capStreaks, capSplashes: this.capSplashes };
  }

  /** Wind 0..1 slants the streaks. Tint follows the scene so day rain is grey and night rain is cool. */
  setWind(wind: number, tint: THREE.ColorRepresentation, alpha: number): void {
    this.baseWind = wind;
    this.applySlant();
    (this.streakMat.uniforms.uColor?.value as THREE.Color).set(tint);
    (this.splashMat.uniforms.uColor?.value as THREE.Color).set(tint);
    if (this.streakMat.uniforms.uAlpha) this.streakMat.uniforms.uAlpha.value = alpha;
  }

  /**
   * P6-023 typhoon rain: the rain slants along a world wind (`slant` m sideways per m of fall, the streaks lined up with their
   * fall) in place of the weather's fixed lean; null: back to it.
   */
  setSlant(dir: readonly [number, number] | null, slant: number): void {
    this.slant = dir ? [dir[0] * slant, dir[1] * slant] : null;
    this.applySlant();
  }

  /** The slant now (x, z), the probe. */
  slantNow(): [number, number] {
    const v = this.streakMat.uniforms.uWind?.value as THREE.Vector2;
    return [v.x, v.y];
  }

  private applySlant(): void {
    const u = this.streakMat.uniforms;
    const s = this.slant;
    (u.uWind?.value as THREE.Vector2).set(s ? s[0] : this.baseWind * 0.45, s ? s[1] : this.baseWind * 0.12);
    const h = (u.uVolume?.value as THREE.Vector3).y;
    (u.uShift?.value as THREE.Vector2).set(s ? -s[0] * h * 0.5 : 0, s ? -s[1] * h * 0.5 : 0);
    if (u.uLean) u.uLean.value = s ? 1 : 0.5;
  }

  /**
   * P6-024: no rain inside this footprint (world x0, z0, x1, z1): a roofed shed in an open region. The test is on each drop in the
   * vertex shader; null: rain everywhere (a box of no size, which no drop is ever inside). `off`: no splash rings here (a sea
   * under the floor's height, which draws its own). `on`: rings only inside this box (P6-032: a roof's floor with a drop on every side).
   */
  setRoof(box: readonly [number, number, number, number] | null, off: readonly [number, number, number, number] | null = null, seaY: number | null = null, on: readonly [number, number, number, number] | null = null): void {
    const b = box ?? [0, 0, 0, 0];
    const o = off ?? [0, 0, 0, 0];
    (this.streakMat.uniforms.uRoof?.value as THREE.Vector4).set(b[0], b[1], b[2], b[3]);
    (this.splashMat.uniforms.uRoof?.value as THREE.Vector4).set(b[0], b[1], b[2], b[3]);
    (this.splashMat.uniforms.uOff?.value as THREE.Vector4).set(o[0], o[1], o[2], o[3]);
    (this.splashMat.uniforms.uOn?.value as THREE.Vector4).set(on?.[0] ?? 0, on?.[1] ?? 0, on?.[2] ?? -1, on?.[3] ?? 0);
    // P6-025: with a sea, `off` is the water: the fall goes on down to it, and the box keeps round the camera's height (the deck, the tops).
    (this.streakMat.uniforms.uSea?.value as THREE.Vector4).set(o[0], o[1], o[2], o[3]);
    (this.streakMat.uniforms.uSeaFloor?.value as THREE.Vector2).set(seaY ?? 0, seaY === null ? 0 : 1);
    this.roof = box ? [b[0], b[1], b[2], b[3]] : null;
  }

  /** P6-024: the point is under the roof box (a camera there gets no drops on its lens). */
  underRoof(x: number, z: number): boolean {
    const r = this.roof;
    return r !== null && x > r[0] && x < r[2] && z > r[1] && z < r[3];
  }

  setGroundY(y: number): void {
    if (this.splashMat.uniforms.uGroundY) this.splashMat.uniforms.uGroundY.value = y;
  }

  update(timeSec: number, camera: THREE.Camera): void {
    if (!this.group.visible) return;
    const center = this.streakMat.uniforms.uCenter?.value as THREE.Vector3;
    camera.getWorldPosition(center);
    (this.splashMat.uniforms.uCenter?.value as THREE.Vector3).copy(center);
    if (this.streakMat.uniforms.uTime) this.streakMat.uniforms.uTime.value = timeSec;
    if (this.splashMat.uniforms.uTime) this.splashMat.uniforms.uTime.value = timeSec;
  }

  dispose(): void {
    this.streaks.geometry.dispose();
    this.splashes.geometry.dispose();
    this.streakMat.dispose();
    this.splashMat.dispose();
  }
}
