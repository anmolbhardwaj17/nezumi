import * as THREE from 'three';
import type { ColliderDesc } from '../../physics/colliders';
import type { Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';
import { FISH_CAKE } from './data';

/**
 * M24's fish cake at real scale (P4-029): the old cook's hinoki cutting board (20 x 13 cm, 1.2 cm thick) with a narutomaki
 * log on it (3.6 cm across, 11 cm long, the ridged outside the bamboo mat leaves) and one slice cut off it (4 cm across, 7 mm
 * thick: white fish paste with the pink swirl), lying in front of the log. The slice is the carry prop; the board and the
 * log stay (the log has a small collider so the rat walks round it). Plain standard materials with a little emissive so the
 * white reads under the flashback's sepia; the swirl is a canvas texture (none in a headless test).
 */
export interface FishCakeKit {
  /** The board and the log on counter B (a still group). */
  board(): THREE.Object3D;
  /** The log's collider (the rat walks round it, not through it). */
  colliders(): ColliderDesc[];
  /** The slice lying at `pos` (the surface under it), as a carry prop. */
  spec(pos: Vec3Tuple): PropSpec;
  /** A still copy of the slice (in the kitten's basket while it eats). */
  still(): THREE.Object3D;
  dispose(): void;
}

const LOG = { r: 0.018, len: 0.11, ridges: 18 } as const;
const BOARD = { w: 0.2, d: 0.13, h: 0.012 } as const;

/** A ridged cylinder along x (the narutomaki's scalloped outside): radius `r` +- 6 percent in `n` ridges. */
function ridgedCylinder(r: number, len: number, n: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, len, n * 4, 1, false);
  const pos = g.attributes['position'] as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const d = Math.hypot(x, z);
    if (d < r * 0.5) continue;
    const a = Math.atan2(z, x);
    const k = 1 + 0.06 * Math.cos(a * n);
    pos.setX(i, (x / d) * r * k);
    pos.setZ(i, (z / d) * r * k);
  }
  g.computeVertexNormals();
  g.rotateZ(Math.PI / 2);
  return g;
}

/** The pink swirl on white (the cut face of a naruto slice), drawn once. */
function swirlTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#f4efe6';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#e0607e';
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.beginPath();
  for (let t = 0; t <= 1; t += 0.01) {
    const a = t * Math.PI * 5;
    const rr = 6 + t * 40;
    const x = 64 + Math.cos(a) * rr;
    const y = 64 + Math.sin(a) * rr;
    if (t === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createFishCakeKit(): FishCakeKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial(o);
    mats.push(m);
    return m;
  };
  const swirl = swirlTexture();
  // Fish paste: a soft off white, matte; the cut face with the swirl; the board pale hinoki with a knife scored top.
  const paste = mat({ color: 0xece6da, roughness: 0.62, metalness: 0, emissive: 0x2a2620, emissiveIntensity: 0.4 });
  const face = mat({ color: 0xffffff, roughness: 0.55, metalness: 0, emissive: 0x2a2620, emissiveIntensity: 0.35, ...(swirl ? { map: swirl } : {}) });
  // An old, oiled board darker than the pale counter steel, so the white log and slice stand out on it under the sepia.
  const wood = mat({ color: 0x7a5636, roughness: 0.8, metalness: 0, emissive: 0x140c06, emissiveIntensity: 0.3 });
  const woodEdge = mat({ color: 0x4e3420, roughness: 0.85, metalness: 0 });

  const logSide = geo(ridgedCylinder(LOG.r, LOG.len, LOG.ridges));
  const logCap = geo(new THREE.CircleGeometry(LOG.r * 1.02, 32));
  const sliceSide = geo(ridgedCylinder(FISH_CAKE.radius, FISH_CAKE.thick, LOG.ridges));
  const sliceCap = geo(new THREE.CircleGeometry(FISH_CAKE.radius * 1.03, 32));
  const boardGeo = geo(new THREE.BoxGeometry(BOARD.w, BOARD.h, BOARD.d));
  const scoreGeo = geo(new THREE.BoxGeometry(0.05, 0.0006, 0.0012));

  /** The slice standing on its edge axis (along x), its two cut faces facing +x and -x. */
  const sliceMesh = (): THREE.Group => {
    const s = new THREE.Group();
    s.name = 'm24_fish_cake';
    s.add(new THREE.Mesh(sliceSide, paste));
    const a = new THREE.Mesh(sliceCap, face);
    a.rotation.y = Math.PI / 2;
    a.position.x = FISH_CAKE.thick / 2 + 0.0002;
    const b = new THREE.Mesh(sliceCap, face);
    b.rotation.y = -Math.PI / 2;
    b.position.x = -FISH_CAKE.thick / 2 - 0.0002;
    s.add(a, b);
    for (const m of s.children) m.castShadow = true;
    return s;
  };

  return {
    board() {
      const g = new THREE.Group();
      g.name = 'm24_cutting_board';
      const b = new THREE.Mesh(boardGeo, wood);
      b.position.y = BOARD.h / 2;
      b.receiveShadow = true;
      g.add(b);
      // A few knife scores on the top and a darker end grain line along the front edge.
      for (const [x, z, r] of [
        [-0.04, 0.02, 0.4],
        [0.03, -0.01, -0.3],
        [0.05, 0.035, 0.9],
      ] as const) {
        const s = new THREE.Mesh(scoreGeo, woodEdge);
        s.position.set(x, BOARD.h + 0.0003, z);
        s.rotation.y = r;
        g.add(s);
      }
      // The log on the board's back half, along x, its cut end toward the slice.
      const log = new THREE.Group();
      log.add(new THREE.Mesh(logSide, paste));
      const cap = new THREE.Mesh(logCap, face);
      cap.rotation.y = -Math.PI / 2;
      cap.position.x = -LOG.len / 2 - 0.0002;
      const capB = new THREE.Mesh(logCap, paste);
      capB.rotation.y = Math.PI / 2;
      capB.position.x = LOG.len / 2 + 0.0002;
      log.add(cap, capB);
      log.position.set(0.035, BOARD.h + LOG.r, -0.03);
      for (const m of log.children) m.castShadow = true;
      g.add(log);
      g.position.set(FISH_CAKE.board[0], FISH_CAKE.board[1], FISH_CAKE.board[2]);
      return g;
    },
    colliders() {
      const [x, y, z] = FISH_CAKE.board;
      return [{ shape: 'box', pos: [x + 0.035, y + BOARD.h + LOG.r, z - 0.03], half: [LOG.len / 2, LOG.r, LOG.r], tag: 'm24_naruto', surface: 'wood' }];
    },
    spec(pos) {
      const m = sliceMesh();
      // Lying flat: the cut faces up and down.
      const flat = new THREE.Group();
      m.rotation.z = Math.PI / 2;
      flat.add(m);
      return {
        id: FISH_CAKE.prop,
        shape: 'cylinder',
        half: [FISH_CAKE.radius, FISH_CAKE.thick / 2, FISH_CAKE.radius],
        pos: [pos[0], pos[1] + FISH_CAKE.thick / 2 + 0.0005, pos[2]],
        yaw: 0,
        mass: 0.01,
        mesh: flat,
        noisy: false,
        // Held by its edge between the incisors, upright across the mouth (a cut face to each side).
        carry: { itemId: FISH_CAKE.itemId, prompt: 'Take the fish cake', mouthPos: [0, -0.006, 0.012], mouthRot: [0, 0, Math.PI / 2] },
      };
    },
    still() {
      const m = sliceMesh();
      const g = new THREE.Group();
      m.rotation.z = Math.PI / 2;
      g.add(m);
      return g;
    },
    dispose() {
      for (const g of geos.splice(0)) g.dispose();
      for (const m of mats.splice(0)) m.dispose();
      swirl?.dispose();
    },
  };
}
