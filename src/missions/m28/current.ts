import * as THREE from 'three';
import { DRAIN } from './data';

/**
 * M28's drain current made visible (P4-032): pale foam streaks pouring north out of the culvert's mouth over the current's
 * footprint (`DRAIN.box`), riding the flood's surface and drifting with the flow, faded toward the patch's edges and its
 * north end (vertex alpha). The player sees the water there is too fast to swim, and a swimmer in it stands out dark against
 * the foam. The streaks are a canvas texture made once (none in a headless test: a faint flat patch).
 */
export interface CurrentFx {
  object: THREE.Mesh;
  /** The flood's surface (m, world) and the step's seconds: rides the water, scrolls the streaks. */
  update(surface: number, dt: number): void;
  dispose(): void;
}

/** Flow speed of the drawn streaks (texture lengths a second along the patch). */
const SCROLL = 0.55;

function streakTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 128, 256);
  // Seeded positions (no Math.random in game code): long thin streaks along the flow and a few round bubbles.
  let s = 17;
  const rnd = (): number => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 46; i++) {
    const x = rnd() * 128;
    const y = rnd() * 256;
    const len = 14 + rnd() * 46;
    const w = 1.2 + rnd() * 2.6;
    const a = 0.35 + rnd() * 0.55;
    for (const dy of [-256, 0, 256]) {
      const grad = g.createLinearGradient(x, y + dy - len / 2, x, y + dy + len / 2);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, `rgba(255,255,255,${a.toFixed(2)})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x, y + dy, w, len / 2, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (let i = 0; i < 18; i++) {
    const x = rnd() * 128;
    const y = rnd() * 256;
    g.fillStyle = `rgba(255,255,255,${(0.3 + rnd() * 0.4).toFixed(2)})`;
    g.beginPath();
    g.arc(x, y, 1 + rnd() * 2, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createCurrentFx(): CurrentFx {
  const [x0, z0] = DRAIN.box.min;
  const [x1, z1] = DRAIN.box.max;
  const w = x1 - x0;
  const d = z1 - z0;
  const geo = new THREE.PlaneGeometry(w + 0.12, d + 0.1, 8, 8);
  geo.rotateX(-Math.PI / 2);
  // Alpha: full in the middle of the patch at the mouth (south), fading to the sides and toward the north end.
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const u = Math.abs(pos.getX(i)) / ((w + 0.12) / 2);
    const v = (pos.getZ(i) + (d + 0.1) / 2) / (d + 0.1); // 0 north end, 1 at the mouth
    const side = Math.max(0, 1 - u * u);
    const along = Math.min(1, v * 1.4) * (0.55 + 0.45 * v);
    col.set([1, 0.97, 0.9, side * along], i * 4);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const map = streakTexture();
  const mat = new THREE.MeshBasicMaterial({ color: 0xf0e6d2, map, vertexColors: true, transparent: true, opacity: map ? 0.75 : 0.25, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'm28_drain_current';
  mesh.position.set((x0 + x1) / 2, -0.6, (z0 + z1) / 2 + 0.03);
  mesh.renderOrder = 3;
  if (map) map.repeat.set(1.6, 1.2);
  let scroll = 0;
  return {
    object: mesh,
    update(surface: number, dt: number): void {
      mesh.position.y = surface + 0.004;
      scroll = (scroll + SCROLL * Math.max(0, dt)) % 1;
      // The streaks run north, away from the mouth (texture v grows northward: a falling offset carries them that way).
      if (map) map.offset.y = -scroll;
    },
    dispose(): void {
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
      map?.dispose();
    },
  };
}
