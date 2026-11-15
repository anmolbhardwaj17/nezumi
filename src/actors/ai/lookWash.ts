import * as THREE from 'three';
import { BEAM_SHADE_GLSL } from '../human/flashlight';

/**
 * P7-294: the soft look cone of a watcher's scan (M11's bagman): a faint glowing volume from his eyes along where his head
 * points, shaded like the torch beams (`BEAM_SHADE_GLSL`: a soft volume, no shell, fading along its length), drawn only while he
 * looks up (`strength` eases it in and out with the head lift). Amber for his own glance, red for a noise or a sight that
 * stirred him: the watch meter's colours, so the world and the HUD say the same thing. It reads above a desk or a counter
 * where the floor cone is hidden, and it lights nothing (no light, nothing the stealth light sampler sees).
 *
 * One mesh, one draw call, built once per counting man. `object` is in world space: `place()` puts it on his eyes.
 */
export const WASH = {
  /** Length (m) and half angle (rad) of the drawn cone: well inside his real sight (6 m, 0.96 rad). */
  length: 2.4,
  half: 0.3,
  segments: [28, 10] as const,
  /** Peak gain of the glow (additive, linear) at strength 1. */
  gain: 0.11,
  /** Tints: amber (his glance), red (stirred). */
  amber: 0xffb648,
  red: 0xff4a36,
  /** The eyes in the head socket's frame (the crown, `HumanModel.sockets.head`): down and forward (m), the cone starts there. */
  eyeDown: 0.1,
  eyeForward: 0.1,
  /**
   * The cone's pitch: his head's plus `pitchBias` (a seated man's look across the room falls on the floor and the furniture a
   * rat crosses, not the far wall), held to this band (rad, + nose down).
   */
  pitchBias: 0.3,
  pitch: [0.14, 0.5] as const,
  /** Share of the length (from the eyes) over which the glow fades in: no bright neck on his face. */
  neck: 0.35,
} as const;

/** The cone mesh along +z from the origin: a vertex attribute `along` (0 at the apex, 1 at the far end). */
function coneGeometry(): THREE.BufferGeometry {
  const [rs, ls] = WASH.segments;
  const pos: number[] = [];
  const nor: number[] = [];
  const along: number[] = [];
  const idx: number[] = [];
  const r1 = WASH.length * Math.tan(WASH.half);
  const slope = Math.atan2(r1, WASH.length);
  for (let j = 0; j <= ls; j++) {
    const a = j / ls;
    const z = a * WASH.length;
    const r = a * r1;
    for (let i = 0; i <= rs; i++) {
      const th = (i / rs) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      pos.push(c * r, s * r, z);
      nor.push(c * Math.cos(slope), s * Math.cos(slope), -Math.sin(slope));
      along.push(a);
    }
  }
  for (let j = 0; j < ls; j++) {
    for (let i = 0; i < rs; i++) {
      const a = j * (rs + 1) + i;
      const b = a + rs + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  g.setIndex(idx);
  return g;
}

function washMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTint: { value: new THREE.Color(0, 0, 0) } },
    vertexShader: `
      attribute float along;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vAxis;
      varying float vAlong;
      void main() {
        vAlong = along;
        vAxis = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uTint;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vAxis;
      varying float vAlong;
      ${BEAM_SHADE_GLSL}
      void main() {
        gl_FragColor = vec4(uTint * beamShade(normalize(vNormal), normalize(vView), normalize(vAxis), vAlong) * smoothstep(0.0, ${WASH.neck.toFixed(3)}, vAlong), 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
}

export class LookWash {
  readonly object = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly amber = new THREE.Color(WASH.amber);
  private readonly red = new THREE.Color(WASH.red);
  /** 0..1 now (eased by the caller: the head lift). */
  strength = 0;
  /** Red share 0..1 (stirred) over amber (his glance). */
  heat = 0;
  /** Frames drawn so far (the first frames draw it at 0 so its program compiles with the region, not on his first glance). */
  private frames = 0;
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(id: string) {
    this.material = washMaterial();
    this.mesh = new THREE.Mesh(coneGeometry(), this.material);
    this.mesh.name = 'look_wash';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.object.add(this.mesh);
    this.object.name = `look_wash:${id}`;
    this.object.visible = true;
  }

  /** Render frame: on the eyes under `head` (the head socket, world matrices fresh), along where it points, the pitch held in a band. */
  place(head: THREE.Object3D): void {
    head.getWorldPosition(this.tmpV);
    head.getWorldQuaternion(this.tmpQ);
    this.tmpV.add(this.eye.set(0, -WASH.eyeDown, WASH.eyeForward).applyQuaternion(this.tmpQ));
    // The head bone's +z is the face's forward.
    this.fwd.set(0, 0, 1).applyQuaternion(this.tmpQ);
    const yaw = Math.atan2(this.fwd.x, this.fwd.z);
    const pitch = Math.min(WASH.pitch[1], Math.max(WASH.pitch[0], Math.asin(Math.max(-1, Math.min(1, -this.fwd.y))) + WASH.pitchBias));
    this.euler.set(pitch, yaw, 0, 'YXZ');
    this.object.position.copy(this.tmpV);
    this.object.quaternion.setFromEuler(this.euler);
    const k = Math.max(0, Math.min(1, this.strength));
    const c = this.material.uniforms['uTint']?.value as THREE.Color;
    c.copy(this.amber).lerp(this.red, Math.max(0, Math.min(1, this.heat))).multiplyScalar(WASH.gain * k * k * (3 - 2 * k));
    this.mesh.visible = k > 0.004 || this.frames < 3;
    this.frames++;
  }

  /** Debug: drawn now, its strength, heat, world eye point and yaw (rad). */
  describe(): { drawn: boolean; strength: number; heat: number; at: number[]; yaw: number; pitch: number } {
    const r = (n: number): number => Number(n.toFixed(3));
    return { drawn: this.object.visible && this.mesh.visible && this.strength > 0.004, strength: r(this.strength), heat: r(this.heat), at: [r(this.object.position.x), r(this.object.position.y), r(this.object.position.z)], yaw: r(this.euler.y), pitch: r(this.euler.x) };
  }

  dispose(): void {
    this.object.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
