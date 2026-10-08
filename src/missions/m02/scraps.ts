import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';
import type { ScrapDef } from './data';

/**
 * The three scraps of M02 as carryable props at rat scale (a 20 cm rat): a chashu end, a noodle clump and a cheese rind, each
 * 4 to 6 cm long. Built from a few primitives with plain standard materials, a little emissive so they read on the dark tile
 * (they are the objects the player looks for), plus a small warm shimmer (a soft additive sprite that breathes slowly) so a scrap
 * reads at night from across the kitchen and is not mistaken for litter. `dispose` frees what `spec` made.
 */
export interface ScrapKit {
  /** Builds the prop spec for a scrap standing at `pos` (x, z; the floor is y 0). */
  spec(def: ScrapDef, pos: Vec3Tuple, yaw: number): PropSpec;
  dispose(): void;
}

export function createScrapKit(): ScrapKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = (color: number, emissive: number, roughness: number): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, emissive, emissiveIntensity: 0.4 });
    mats.push(m);
    return m;
  };
  const glaze = mat(0x6a3320, 0x3a1a10, 0.35);
  const fat = mat(0xf0dcc0, 0x6a5a40, 0.5);
  const noodle = mat(0xe9d28c, 0x7a6428, 0.55);
  const cheese = mat(0xf3c442, 0x6a4a08, 0.45);
  const rindMat = mat(0xc4741f, 0x4a2808, 0.6);

  const chashu = (): { mesh: THREE.Group; half: [number, number, number] } => {
    const g = new THREE.Group();
    // A rounded slab of braised pork with a pale fat stripe on top.
    const body = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.013, 0.034, 4, 10)), glaze);
    body.rotation.z = Math.PI / 2;
    body.scale.set(1, 1.15, 1.1);
    body.position.y = 0.0135;
    const stripe = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.0045, 0.03, 3, 8)), fat);
    stripe.rotation.z = Math.PI / 2;
    stripe.position.set(0, 0.0245, 0.003);
    g.add(body, stripe);
    for (const m of g.children) m.castShadow = true;
    return { mesh: g, half: [0.03, 0.014, 0.016] };
  };

  const noodleClump = (): { mesh: THREE.Group; half: [number, number, number] } => {
    const g = new THREE.Group();
    // Four loops of noodle lying on each other.
    const loop = geo(new THREE.TorusGeometry(0.014, 0.0035, 6, 14));
    const tilts: Array<[number, number, number, number]> = [
      [0, 0.005, 0, 0],
      [0.5, 0.009, 0.004, 0.7],
      [-0.4, 0.012, -0.004, 1.4],
      [0.2, 0.016, 0.002, 2.2],
    ];
    for (const [tx, y, x, ry] of tilts) {
      const m = new THREE.Mesh(loop, noodle);
      m.rotation.set(Math.PI / 2 + tx, ry, 0);
      m.position.set(x, y, 0);
      m.castShadow = true;
      g.add(m);
    }
    return { mesh: g, half: [0.02, 0.01, 0.02] };
  };

  const rind = (): { mesh: THREE.Group; half: [number, number, number] } => {
    const g = new THREE.Group();
    // A wedge of cheese with the waxy rind along the outside.
    const wedge = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.026, 0.026, 0.014, 3)), cheese);
    wedge.position.y = 0.007;
    wedge.rotation.y = 0.5;
    const edge = new THREE.Mesh(geo(new THREE.BoxGeometry(0.046, 0.015, 0.005)), rindMat);
    edge.position.set(0.004, 0.0075, -0.0235);
    edge.rotation.y = 0.5;
    g.add(wedge, edge);
    for (const m of g.children) m.castShadow = true;
    return { mesh: g, half: [0.025, 0.0075, 0.025] };
  };

  // The shimmer: a radial gradient (white centre, clear edge) tinted warm, additive, never written to depth.
  const shimmerTex = (() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    if (g) {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const shimmer = (tint: number, phase: number): THREE.Sprite => {
    const m = new THREE.SpriteMaterial({ ...(shimmerTex ? { map: shimmerTex } : {}), color: tint, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    mats.push(m);
    const sp = new THREE.Sprite(m);
    sp.scale.setScalar(0.15);
    sp.position.y = 0.02;
    sp.name = 'scrap_shimmer';
    // A slow breath, 0.27 to 0.57 (a glint, not a beacon); the phase differs per scrap so they do not pulse together.
    sp.onBeforeRender = () => {
      m.opacity = 0.42 + 0.15 * Math.sin(performance.now() / 520 + phase);
    };
    return sp;
  };

  return {
    spec(def, pos, yaw) {
      const made = def.kind === 'chashu' ? chashu() : def.kind === 'noodle' ? noodleClump() : rind();
      // The prop world puts the mesh origin at the body centre: the pieces above are built from the floor up, so lower them by half the height.
      const centred = new THREE.Group();
      made.mesh.position.y = -made.half[1];
      centred.add(made.mesh);
      centred.add(shimmer(def.kind === 'chashu' ? 0xffb070 : def.kind === 'noodle' ? 0xffe8a0 : 0xffe070, pos[0] * 3 + pos[2]));
      return {
        id: def.id,
        shape: 'box',
        half: made.half,
        pos: [pos[0], pos[1] + made.half[1], pos[2]],
        yaw,
        mass: 0.015,
        mesh: centred,
        carry: { itemId: def.itemId, bulky: false, prompt: 'Pick up' },
        // A scrap thumping on tile is not what the cook listens for.
        noisy: false,
      };
    },
    dispose() {
      for (const g of geos.splice(0)) g.dispose();
      for (const m of mats.splice(0)) m.dispose();
      shimmerTex?.dispose();
    },
  };
}
