import * as THREE from 'three';
import { CARRIED_DECAY } from '../../render/lightingRig';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../core/events';
import type { LightSource } from '../../systems/light';
import type { Beam } from '../ai/beam';
import { holdFrame } from './items';
import { BODY, type ArmHold } from './params';

/**
 * A carried light (P2-020): a flashlight in a human hand, or a bicycle headlight. One real SpotLight (no shadow) that
 * lights the floor (the pool) and is registered with the stealth light sampler as a live `LightSource`, an optional torch
 * body (1 draw call) and an optional soft visible cone (one additive mesh with the lens glow, 1 draw call). The holder's
 * eyes use `beam()` (see `ai/beam.ts`).
 *
 * The light itself is handed in (a pooled carrier light from the region, `ai/carrierLights.ts`): lights are never added
 * or hidden at runtime (every shader would recompile), so switching off only sets the intensity to 0.
 *
 * `object` is the mount: its origin is the grip (or the lamp), +z points along the beam. Put it under a hand socket
 * (`handMount`) or a bike frame; call `update()` once the parent's world matrices are fresh.
 */
export interface FlashlightSpec {
  /** Candela, decay and cutoff (m) of the spot light. Decay 1 keeps the pool even from near to far. */
  intensity: number;
  decay: number;
  range: number;
  /** Half angle (rad) and penumbra of the cone. */
  angle: number;
  penumbra: number;
  color: number;
  /** The drawn cone: length (m), tint and strength (0 draws none). */
  beamLength: number;
  beamColor: number;
  beamAlpha: number;
  /** Draw the torch body (a hand flashlight); false for a light whose body is drawn elsewhere (Mori's baked torch, a bike lamp). */
  torch: boolean;
  /** Lens distance from the mount origin along +z (m). */
  lens: number;
}

/** A police flashlight: a cold white, fairly tight beam that lights the floor 2 to 3 m ahead of the holder. */
export const FLASHLIGHT: FlashlightSpec = {
  intensity: 42,
  decay: CARRIED_DECAY,
  range: 7,
  angle: 0.36,
  penumbra: 0.55,
  color: 0xdde8ff,
  beamLength: 3.0,
  beamColor: 0xb5d4ff,
  beamAlpha: 0.12,
  torch: true,
  lens: 0.152,
};

/** Pitch (rad, down) of a hand flashlight below the hold direction of the hand; Mori's baked torch points 0.285 down. */
export const FLASHLIGHT_PITCH = 0.36;
/** The arm pose a flashlight is held in (Mori's): forearm forward and a little out. */
export const FLASHLIGHT_HOLD: ArmHold = { arm: 0.3, ab: 0.12, elbow: 0.6 };

const tmpV = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);

export class Flashlight {
  readonly object = new THREE.Group();
  readonly spec: FlashlightSpec;
  /** The stealth sampler's view of it (live: position, direction and intensity are written by `update`). */
  readonly source: LightSource;
  private readonly pos: Vec3Tuple = [0, 0, 0];
  private readonly dir: Vec3Tuple = [0, 0, 1];
  private level = 1;
  private readonly meshes: THREE.Mesh[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(spec: Partial<FlashlightSpec> = {}, readonly light: THREE.SpotLight | null = null, id = 'flashlight') {
    const s = { ...FLASHLIGHT, ...spec };
    this.spec = s;
    this.object.name = id;
    const self = this;
    const pos = this.pos;
    const dir = this.dir;
    this.source = {
      kind: 'spot',
      pos,
      dir,
      get intensity(): number {
        return self.level > 0 ? s.intensity * self.level : 0;
      },
      distance: s.range,
      decay: s.decay,
      angle: s.angle,
      penumbra: s.penumbra,
      id,
    };
    if (light) {
      light.color.setHex(s.color);
      light.intensity = s.intensity;
      light.distance = s.range;
      light.decay = s.decay;
      light.angle = s.angle;
      light.penumbra = s.penumbra;
      light.castShadow = false;
    }
    if (s.torch) this.addTorch();
    if (s.beamAlpha > 0) this.addBeam();
  }

  /** Torch body: a dark grip and a brushed head, authored along +z with the grip at the origin. */
  private addTorch(): void {
    const parts: THREE.BufferGeometry[] = [];
    const cyl = (r0: number, r1: number, z0: number, z1: number, color: number): void => {
      const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, 18, 1, false);
      g.rotateX(Math.PI / 2);
      g.translate(0, 0, (z0 + z1) / 2);
      const c = new THREE.Color(color);
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(g.toNonIndexed());
      g.dispose();
    };
    cyl(0.021, 0.021, -0.09, 0.07, 0x2a2d33);
    cyl(0.022, 0.03, 0.07, 0.15, 0xb7bcc4);
    const geo = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${this.object.name}:torch`;
    mesh.castShadow = false;
    this.object.add(mesh);
    this.meshes.push(mesh);
    this.disposables.push(geo, mat);
  }

  /**
   * The soft visible cone: three nested open cones from the lens, fading with distance (vertex colour carries the strength,
   * additive), plus the bright lens disc. One mesh, one draw call, no shadow, no fog (additive haze).
   */
  private addBeam(): void {
    const s = this.spec;
    const tint = new THREE.Color(s.beamColor);
    const parts: THREE.BufferGeometry[] = [];
    const len = s.beamLength;
    const r1 = Math.tan(s.angle) * len * 0.9;
    for (const [k, a] of [[1, 0.55], [0.72, 0.8], [0.45, 1]] as const) {
      const g = new THREE.CylinderGeometry(0.028 * k, r1 * k, len, 20, 6, true);
      g.rotateX(Math.PI / 2);
      g.translate(0, 0, s.lens + len / 2);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const z = (p.getZ(i) - s.lens) / len;
        const fade = Math.max(0, 1 - z) ** 1.6 * s.beamAlpha * a;
        col.set([tint.r * fade, tint.g * fade, tint.b * fade], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.deleteAttribute('uv');
      parts.push(g.toNonIndexed());
      g.dispose();
    }
    const disc = new THREE.CircleGeometry(s.torch ? 0.026 : 0.03, 18);
    disc.translate(0, 0, s.lens + 0.002);
    const dp = disc.getAttribute('position') as THREE.BufferAttribute;
    const dc = new Float32Array(dp.count * 3);
    const lit = new THREE.Color(s.color);
    for (let i = 0; i < dp.count; i++) dc.set([lit.r * 2.2, lit.g * 2.2, lit.b * 2.2], i * 3);
    disc.setAttribute('color', new THREE.BufferAttribute(dc, 3));
    disc.deleteAttribute('uv');
    parts.push(disc.toNonIndexed());
    disc.dispose();
    const geo = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    const mat = beamMaterial();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${this.object.name}:beam`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 2;
    this.object.add(mesh);
    this.meshes.push(mesh);
    this.disposables.push(geo, mat);
  }

  /** Draw calls this light adds (torch and cone; the spot light draws nothing itself). */
  get drawCalls(): number {
    return this.meshes.filter((m) => m.visible).length;
  }

  /** 0 switches it off (the light stays in the scene at intensity 0), 1 is full. */
  setLevel(level: number): void {
    this.level = Math.max(0, level);
    for (const m of this.meshes) m.visible = this.level > 0 && this.object.visible;
    if (this.light) this.light.intensity = this.spec.intensity * this.level;
  }

  get on(): boolean {
    return this.level > 0;
  }

  /**
   * Reads the mount's world matrix (call after the holder's matrices are fresh) and writes the lens position and the
   * beam direction into the stealth source and the drawn light.
   */
  update(): void {
    const m = this.object.matrixWorld;
    tmpD.copy(Z).transformDirection(m);
    tmpV.set(0, 0, this.spec.lens).applyMatrix4(m);
    this.pos[0] = tmpV.x;
    this.pos[1] = tmpV.y;
    this.pos[2] = tmpV.z;
    this.dir[0] = tmpD.x;
    this.dir[1] = tmpD.y;
    this.dir[2] = tmpD.z;
    const l = this.light;
    if (l) {
      l.position.copy(tmpV);
      l.target.position.copy(tmpV).addScaledVector(tmpD, 4);
      l.updateMatrixWorld();
      l.target.updateMatrixWorld();
    }
  }

  /** The beam as the holder's eyes use it, or null when it is off. */
  beam(): Beam | null {
    if (this.level <= 0) return null;
    return { pos: this.pos, dir: this.dir, angle: this.spec.angle, range: this.spec.range };
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    if (this.light) this.light.intensity = 0;
  }
}

/**
 * The cone's material: additive, the vertex colour is the strength, and each layer fades out where it is seen edge on
 * (|n . v| small), so the nested cones read as a soft shaft of light instead of hard edged wedges. No fog (additive haze).
 */
function beamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: `
      attribute vec3 color;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float f = abs(dot(normalize(vNormal), normalize(vView)));
        gl_FragColor = vec4(vColor * f * f, 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
}

/**
 * Where a flashlight sits in the hand socket (`HumanModel.sockets.handL/handR`, bone space, the bind pose) so that, in the
 * hold pose `hold`, it points forward along the hand and `pitch` rad down, the grip in the fist. Items are authored the
 * same way (`items.ts`): a direction in the hold pose maps to the bind pose by the forearm's swing `beta`.
 */
export function handMount(side: 'L' | 'R', hold: ArmHold, pitch: number = FLASHLIGHT_PITCH): { pos: THREE.Vector3; quat: THREE.Quaternion } {
  const f = holdFrame(side, hold);
  const d = new THREE.Vector3(0, -Math.sin(pitch), Math.cos(pitch)).applyAxisAngle(new THREE.Vector3(1, 0, 0), f.beta);
  const quat = new THREE.Quaternion().setFromUnitVectors(Z, d.normalize());
  // The socket sits 4 cm below the wrist in the bind pose (hand down); the grip centre is `BODY.hand` below the wrist.
  const pos = new THREE.Vector3(0, -(BODY.hand - 0.04), 0);
  return { pos, quat };
}
