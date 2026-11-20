import * as THREE from 'three';

/**
 * P7-339: an intended session cache, never disposed. The first mission with a hidden wedge makes the shared wedge geometry and
 * material, the glint's 64x64 canvas texture (named `cheese_glint`) and sprite material, and three's own shared Sprite
 * geometry; their programs (the sprite program and the wedge's shadow depth program) stay with them. Every later mission
 * reuses them, so the count stays flat (memory_soak_phone checks the first mission leaves only these behind).
 */
let geo: THREE.BufferGeometry | null = null;
let mat: THREE.Material | null = null;
let glintMat: THREE.SpriteMaterial | null = null;

/** P6-006: the glint's width at full size (m) and how far over the wedge it hangs, so the floor never cuts the sprite. */
const GLINT_SIZE = 0.1;
const GLINT_RISE = 0.045;
const GLINT_NAME = 'cheese_glint';

/** A soft four point star, drawn once (no new art: the same kind of canvas sparkle as the M22 shinies). */
function glintMaterial(): THREE.SpriteMaterial {
  if (glintMat) return glintMat;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  let map: THREE.CanvasTexture | null = null;
  if (g) {
    const soft = g.createRadialGradient(32, 32, 0, 32, 32, 18);
    soft.addColorStop(0, 'rgba(255,255,255,0.9)');
    soft.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = soft;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (const [x, y, w, h] of [[32, 2, 2.6, 30], [2, 32, 30, 2.6]] as const) {
      g.beginPath();
      if (w < h) {
        g.moveTo(x, y);
        g.lineTo(x + w, 32);
        g.lineTo(x, y + h * 2);
        g.lineTo(x - w, 32);
      } else {
        g.moveTo(x, y);
        g.lineTo(32, y + h);
        g.lineTo(x + w * 2, y);
        g.lineTo(32, y - h);
      }
      g.closePath();
      g.fill();
    }
    map = new THREE.CanvasTexture(c);
    map.name = GLINT_NAME;
    map.colorSpace = THREE.SRGBColorSpace;
  }
  glintMat = new THREE.SpriteMaterial({ ...(map ? { map } : {}), color: 0xffe6a0, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  return glintMat;
}

/**
 * A hidden cheese wedge: a 3 cm triangular prism, warm yellow with a faint glow so it reads at night but stays small
 * (a rat sized find, not a beacon). Geometry and material are shared by every wedge. P6-006: it carries a small hidden
 * sprite for its glint (`setCheeseGlint`); hidden it is no draw call, drawn it is one, and it lights nothing.
 */
export function makeCheeseVisual(): THREE.Object3D {
  geo ??= new THREE.CylinderGeometry(0.018, 0.018, 0.016, 3);
  mat ??= new THREE.MeshStandardMaterial({ color: 0xe8b83a, roughness: 0.55, emissive: 0xc8861c, emissiveIntensity: 0.35 });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'cheese';
  m.castShadow = true;
  const glint = new THREE.Sprite(glintMaterial());
  glint.name = GLINT_NAME;
  glint.position.y = GLINT_RISE;
  glint.visible = false;
  m.add(glint);
  return m;
}

/** P6-006: shows a wedge's glint at `amount` (0 hides it); the size carries the fade and a slow twinkle, the material is shared. */
export function setCheeseGlint(visual: THREE.Object3D, amount: number, t: number): void {
  const glint = visual.getObjectByName(GLINT_NAME);
  if (!glint) return;
  glint.visible = amount > 0;
  if (amount <= 0) return;
  const twinkle = 0.72 + 0.28 * Math.sin(t * 3.1) ** 2;
  glint.scale.setScalar(GLINT_SIZE * amount * twinkle);
}
