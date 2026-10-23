import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';
import { SHINIES, type ShinyId } from './data';

/**
 * M22's three shiny things at real scale (P4-027): a red crown bottle cap (2.9 cm across, 6 mm tall, its crimped skirt, the
 * silver liner inside), a gold ring with a small red stone (2.1 cm across), a steel pachinko ball (11 mm). Plain standard
 * materials at a low metalness with a little emissive (high metalness reads black under the flat day sky), and a twinkle
 * on each while it lies on a roof: an additive four point star that breathes, so a rat height view picks it out on the tar;
 * it goes out while the thing is in the mouth or in Karasu's nest. One kit per region load.
 */
export interface ShinyKit {
  /** The carry prop for shiny `k` lying at `pos` (the floor point under it). */
  spec(k: ShinyId, pos: Vec3Tuple, yaw?: number): PropSpec;
  /** A still copy (no twinkle) for Karasu's nest. */
  still(k: ShinyId): THREE.Group;
  /**
   * Where shiny `k`'s lying prop is now (the floor point under it, as `spec` takes it), or null before its first `spec`. A
   * roll or a strike can kick a lying thing away: the marker follows it.
   */
  where(k: ShinyId): Vec3Tuple | null;
  /** The twinkle of shiny `k` on (lying on a roof) or off (carried, given). */
  setLying(k: ShinyId, on: boolean): void;
  dispose(): void;
}

/** Collider sizes (half extents: cylinder [radius, half height, radius]) and masses. */
export const SHINY_BODY: Record<ShinyId, { half: [number, number, number]; mass: number }> = {
  cap: { half: [0.0145, 0.003, 0.0145], mass: 0.002 },
  ring: { half: [0.0115, 0.002, 0.0115], mass: 0.004 },
  ball: { half: [0.0055, 0.0055, 0.0055], mass: 0.006 },
};

export function createShinyKit(): ShinyKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = (color: number, emissive: number, roughness: number, metalness: number, emissiveIntensity = 0.3): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity });
    mats.push(m);
    return m;
  };
  const red = mat(0xc8281f, 0x5a0c08, 0.32, 0.25);
  const liner = mat(0xd8dcde, 0x3a3e42, 0.35, 0.3);
  const gold = mat(0xe8c048, 0x6a4a10, 0.25, 0.4, 0.45);
  const stone = mat(0xe02840, 0x801020, 0.15, 0, 0.6);
  const steel = mat(0xdfe4ea, 0x505860, 0.12, 0.45, 0.4);

  // The crown cap: a shallow disc, the crimped skirt (21 flutes), the liner disc inside facing down.
  const capTop = geo(new THREE.CylinderGeometry(0.0128, 0.0128, 0.0012, 24));
  const skirt = geo(new THREE.CylinderGeometry(0.0132, 0.0148, 0.005, 21, 1, true));
  const flute = geo(new THREE.BoxGeometry(0.0016, 0.0046, 0.0012));
  const linerDisc = geo(new THREE.CylinderGeometry(0.0118, 0.0118, 0.0006, 20));
  // The ring: a band and a small set stone.
  const band = geo(new THREE.TorusGeometry(0.0095, 0.0016, 8, 28));
  const set = geo(new THREE.CylinderGeometry(0.0022, 0.0018, 0.0018, 10));
  const gem = geo(new THREE.SphereGeometry(0.0021, 10, 8));
  // The ball.
  const ballGeo = geo(new THREE.SphereGeometry(0.0055, 18, 12));

  const starTex = (() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    if (!g) return null;
    const core = g.createRadialGradient(32, 32, 0, 32, 32, 14);
    core.addColorStop(0, 'rgba(255,255,255,1)');
    core.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, 64, 64);
    // The star's four rays: thin gradients across the middle.
    for (const [w, h] of [[64, 3], [3, 64]] as const) {
      const ray = w > h ? g.createLinearGradient(0, 0, 64, 0) : g.createLinearGradient(0, 0, 0, 64);
      ray.addColorStop(0, 'rgba(255,255,255,0)');
      ray.addColorStop(0.5, 'rgba(255,255,255,0.9)');
      ray.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = ray;
      g.fillRect(32 - w / 2, 32 - h / 2, w, h);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const twinkles = new Map<ShinyId, THREE.Sprite>();
  const props = new Map<ShinyId, THREE.Group>();

  const body = (k: ShinyId): THREE.Group => {
    const g = new THREE.Group();
    const add = (gm: THREE.BufferGeometry, m: THREE.Material, at: Vec3Tuple, rot: Vec3Tuple = [0, 0, 0]): void => {
      const mesh = new THREE.Mesh(gm, m);
      mesh.position.set(...at);
      mesh.rotation.set(...rot);
      mesh.castShadow = true;
      g.add(mesh);
    };
    if (k === 'cap') {
      add(capTop, red, [0, 0.0054, 0]);
      add(skirt, red, [0, 0.0025, 0]);
      for (let i = 0; i < 21; i++) {
        const a = (i / 21) * Math.PI * 2;
        add(flute, red, [Math.sin(a) * 0.0143, 0.0024, Math.cos(a) * 0.0143], [0, a, 0]);
      }
      add(linerDisc, liner, [0, 0.0045, 0]);
    } else if (k === 'ring') {
      add(band, gold, [0, 0.0016, 0], [Math.PI / 2, 0, 0]);
      add(set, gold, [0, 0.0016, 0.0105], [Math.PI / 2, 0, 0]);
      add(gem, stone, [0, 0.0018, 0.0122]);
    } else add(ballGeo, steel, [0, 0.0055, 0]);
    return g;
  };

  return {
    spec(k, pos, yaw = 0) {
      const g = body(k);
      g.name = `m22_${k}`;
      // The body's origin is the collider's centre: the drawn thing sits on the collider's floor.
      const half = SHINY_BODY[k].half;
      for (const c of g.children) c.position.y -= half[1];
      const sm = new THREE.SpriteMaterial({ ...(starTex ? { map: starTex } : {}), color: 0xfff0c0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      mats.push(sm);
      const sp = new THREE.Sprite(sm);
      // The cap's and the ball's glints are bigger than the ring's (the ring lies on white laundry under the canopy; the cap on
      // a grey lid and the ball in a grey gutter read small from the follow camera).
      sp.scale.setScalar(k === 'ring' ? 0.11 : 0.16);
      sp.position.y = half[1] + 0.012;
      sp.name = `m22_${k}_twinkle`;
      // A twinkle, not a beacon: 0.35 to 0.75, each thing on its own beat (render only; no game logic reads it).
      const beat = k === 'cap' ? 0 : k === 'ring' ? 2.1 : 4.2;
      sp.onBeforeRender = () => {
        const t = performance.now() / 1000 + beat;
        sm.opacity = 0.55 + 0.2 * Math.sin(t * 2.3) * Math.sin(t * 0.7);
        sp.material.rotation = t * 0.25;
      };
      g.add(sp);
      twinkles.set(k, sp);
      props.set(k, g);
      return {
        id: SHINIES[k].prop,
        shape: 'cylinder',
        half: [...half],
        pos: [pos[0], pos[1] + half[1], pos[2]],
        yaw,
        mass: SHINY_BODY[k].mass,
        mesh: g,
        // A light knock (a cap on tin): quiet.
        ring: 0.6,
        // Held flat between the incisors, a little forward of the mouth socket.
        carry: { itemId: `shiny_${k}`, bulky: false, prompt: 'Pick up', mouthPos: [0, -0.004, 0.008], mouthRot: k === 'ball' ? [0, 0, 0] : [0.35, 0, 0] },
      };
    },
    still(k) {
      const g = body(k);
      g.name = `m22_${k}_given`;
      return g;
    },
    where(k) {
      const g = props.get(k);
      return g ? [g.position.x, g.position.y - SHINY_BODY[k].half[1], g.position.z] : null;
    },
    setLying(k, on) {
      const sp = twinkles.get(k);
      if (sp) sp.visible = on;
    },
    dispose() {
      for (const g of geos.splice(0)) g.dispose();
      for (const m of mats.splice(0)) m.dispose();
      starTex?.dispose();
      twinkles.clear();
      props.clear();
    },
  };
}
