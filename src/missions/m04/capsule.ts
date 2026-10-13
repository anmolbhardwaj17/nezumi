import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';

/**
 * M04's message capsule at rat scale: a brass tube 7.6 cm long and 1.5 cm across with red lacquered end caps and a paper
 * band round the middle. It is wider than Haru (her body is about 6 cm across): carried crosswise in the mouth it sticks out
 * past both cheeks, which is why it is `bulky` (no squeeze gap and no hide spot takes a rat carrying it, GAME.md "Carry").
 * Plain standard materials with a little emissive so it reads on dark tile, plus a small warm glint (an additive sprite that
 * breathes slowly) while it lies on the floor; the glint goes out while it is in the mouth.
 */
export const CAPSULE = {
  /** Prop id (the player's `carrying`, the drop spot's delivery) and the items.json id the collect objective counts. */
  id: 'm04_capsule_prop',
  itemId: 'message_capsule',
  length: 0.076,
  radius: 0.0075,
} as const;

export interface CapsuleKit {
  /** The prop spec for the capsule lying at `pos` (the floor point under it), its long axis turned by `yaw`. */
  spec(pos: Vec3Tuple, yaw: number): PropSpec;
  /** The glint shows only while the capsule lies on the floor. */
  setLying(on: boolean): void;
  dispose(): void;
}

export function createCapsuleKit(): CapsuleKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = (color: number, emissive: number, roughness: number, metalness: number): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity: 0.35 });
    mats.push(m);
    return m;
  };
  // Brass at a low metalness (a dim room turns high metalness black), red lacquer, an old paper band.
  const brass = mat(0xc49a48, 0x4a3410, 0.38, 0.35);
  const lacquer = mat(0xc8281f, 0x4a0c08, 0.3, 0.05);
  const paper = mat(0xe6dcc4, 0x4a4436, 0.85, 0);
  const cord = mat(0x2a1a12, 0x080404, 0.8, 0);

  const L = CAPSULE.length;
  const R = CAPSULE.radius;
  const capLen = 0.011;
  const tube = geo(new THREE.CylinderGeometry(R, R, L - capLen * 2, 14));
  tube.rotateZ(Math.PI / 2);
  const cap = geo(new THREE.CapsuleGeometry(R * 1.06, capLen - R * 1.06, 4, 14));
  cap.rotateZ(Math.PI / 2);
  const band = geo(new THREE.CylinderGeometry(R * 1.04, R * 1.04, 0.018, 14, 1, true));
  band.rotateZ(Math.PI / 2);
  const tie = geo(new THREE.TorusGeometry(R * 1.1, 0.0009, 5, 16));
  tie.rotateY(Math.PI / 2);

  const shimmerTex = (() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    if (!g) return null;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  let glint: THREE.Sprite | null = null;

  return {
    spec(pos, yaw) {
      const g = new THREE.Group();
      g.name = 'm04_capsule';
      const body = new THREE.Mesh(tube, brass);
      const capA = new THREE.Mesh(cap, lacquer);
      capA.position.x = L / 2 - capLen / 2;
      const capB = new THREE.Mesh(cap, lacquer);
      capB.position.x = -(L / 2 - capLen / 2);
      const wrap = new THREE.Mesh(band, paper);
      const knotA = new THREE.Mesh(tie, cord);
      knotA.position.x = 0.0075;
      const knotB = new THREE.Mesh(tie, cord);
      knotB.position.x = -0.0075;
      g.add(body, capA, capB, wrap, knotA, knotB);
      for (const m of g.children) m.castShadow = true;
      const sm = new THREE.SpriteMaterial({ ...(shimmerTex ? { map: shimmerTex } : {}), color: 0xffd890, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      mats.push(sm);
      const sp = new THREE.Sprite(sm);
      sp.scale.setScalar(0.13);
      sp.name = 'm04_capsule_glint';
      // A slow breath, 0.26 to 0.5: a glint, not a beacon.
      sp.onBeforeRender = () => {
        sm.opacity = 0.38 + 0.12 * Math.sin(performance.now() / 560);
      };
      g.add(sp);
      glint = sp;
      return {
        id: CAPSULE.id,
        shape: 'box',
        half: [L / 2, R, R],
        pos: [pos[0], pos[1] + R, pos[2]],
        yaw,
        mass: 0.03,
        mesh: g,
        // Crosswise in the mouth, a little forward and down of the socket so the tube sits between the incisors.
        carry: { itemId: CAPSULE.itemId, bulky: true, prompt: 'Pick up', mouthPos: [0, -0.005, 0.006], mouthRot: [0, 0, 0] },
      };
    },
    setLying(on) {
      if (glint) glint.visible = on;
    },
    dispose() {
      for (const g of geos.splice(0)) g.dispose();
      for (const m of mats.splice(0)) m.dispose();
      shimmerTex?.dispose();
    },
  };
}
