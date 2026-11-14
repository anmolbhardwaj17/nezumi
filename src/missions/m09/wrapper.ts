import * as THREE from 'three';
import { texAnisotropy } from '../../render/textureQuality';

/**
 * M09's chewed wrapper (P2-033): the paper band Haru tore off the capsule with her teeth in M04, dropped on the cardboard in
 * front of the tobacco machine. Old cream paper 7 by 4 cm with the clan's red seal, two half moon bite marks along one edge
 * and a ragged torn end (a canvas picture with alpha, cut by `alphaTest`), double sided. It still remembers the capsule's
 * roundness: the band curls up along its length (a loose 3 cm radius arc, about 2 cm tall, so it reads from rat height, where
 * a flat scrap on the floor is seen edge on), with a few creases. Without a DOM (unit tests) it is a plain cream sheet. Mori
 * picks it up in the wrapper cutscene; the same object moves from the floor into his hand.
 */
export const WRAPPER = { w: 0.07, d: 0.04, curl: 0.03 } as const;

export interface WrapperKit {
  readonly object: THREE.Object3D;
  dispose(): void;
}

function wrapperTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 140;
  c.height = 80;
  const g = c.getContext('2d');
  if (!g) return null;
  // Paper with a faint fibre and a damp stain.
  g.fillStyle = '#e8dcc0';
  g.fillRect(0, 0, 140, 80);
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(150,130,100,${0.05 + (i % 5) * 0.02})`;
    g.beginPath();
    const y = (i * 37) % 80;
    g.moveTo(0, y);
    g.lineTo(140, y + ((i * 13) % 7) - 3);
    g.stroke();
  }
  const stain = g.createRadialGradient(100, 52, 4, 100, 52, 34);
  stain.addColorStop(0, 'rgba(120,96,60,0.35)');
  stain.addColorStop(1, 'rgba(120,96,60,0)');
  g.fillStyle = stain;
  g.fillRect(0, 0, 140, 80);
  // Two printed rules and the clan's red seal (a ring with a bar: no lettering).
  g.fillStyle = 'rgba(60,40,30,0.55)';
  g.fillRect(8, 16, 124, 2);
  g.fillRect(8, 62, 124, 2);
  g.strokeStyle = '#c8281f';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(48, 40, 14, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#c8281f';
  g.fillRect(41, 37, 14, 6);
  // Cut out: two bite marks along the top edge (rows of small tooth notches round each) and the torn right end.
  g.globalCompositeOperation = 'destination-out';
  for (const [x, r] of [
    [72, 15],
    [102, 11],
  ] as const) {
    g.beginPath();
    g.arc(x, -2, r, 0, Math.PI);
    g.fill();
    for (let k = -3; k <= 3; k++) {
      const a = Math.PI / 2 + k * 0.38;
      g.beginPath();
      g.arc(x + Math.cos(a) * r, -2 + Math.sin(a) * r, 2.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.beginPath();
  g.moveTo(140, 0);
  for (let y = 0; y <= 80; y += 6) g.lineTo(126 + ((y * 7) % 11), y);
  g.lineTo(140, 80);
  g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = texAnisotropy();
  return t;
}

export function createWrapperKit(): WrapperKit {
  const geo = new THREE.PlaneGeometry(WRAPPER.w, WRAPPER.d, 10, 6);
  // Lie flat (local y up), then curl along its length (an arc of radius `WRAPPER.curl` rising at both ends) with creases.
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const R = WRAPPER.curl;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const crease = 0.0012 * Math.sin(x * 260 + z * 140) * Math.sin(z * 210 - x * 90);
    const th = x / R;
    const r = R - crease;
    pos.setXYZ(i, r * Math.sin(th), 0.0015 + R - r * Math.cos(th), z);
  }
  geo.computeVertexNormals();
  const map = wrapperTexture();
  const mat = new THREE.MeshStandardMaterial({
    color: map ? 0xffffff : 0xe8dcc0,
    ...(map ? { map } : {}),
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
    alphaTest: 0.5,
    // A little self light so the cream reads on the dark wet cardboard at rat height.
    emissive: 0x3a3428,
    emissiveIntensity: 1.1,
    ...(map ? { emissiveMap: map } : {}),
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'm09_wrapper';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return {
    object: mesh,
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      map?.dispose();
      mat.dispose();
    },
  };
}
