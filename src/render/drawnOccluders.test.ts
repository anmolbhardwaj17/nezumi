import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DrawnOccluders } from './drawnOccluders';

function scene(): { root: THREE.Group; rat: THREE.Mesh } {
  const root = new THREE.Group();
  // Double sided so three's Raycaster tests both faces, as the index does.
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.05), mat);
  box.position.set(0, 0.45, -1.85);
  root.add(box);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 8), mat);
  post.position.set(0.3, 0.5, -1.5);
  post.rotation.z = 0.3;
  root.add(post);
  const film = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 }));
  film.position.set(0, 0.5, -1.2);
  root.add(film);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 4).rotateX(-Math.PI / 2), mat);
  root.add(floor);
  const rat = new THREE.Mesh(new THREE.SphereGeometry(0.05), mat);
  rat.position.set(0, 0.45, -1.95);
  root.add(rat);
  return { root, rat };
}

describe('DrawnOccluders', () => {
  it('finds a drawn box on the line to the rat and nothing on a free line', () => {
    const { root, rat } = scene();
    const idx = DrawnOccluders.build(root, [rat]);
    const cam = new THREE.Vector3(0, 0.6, -1.25);
    const behind = new THREE.Vector3(0, 0.45, -1.95);
    const h = idx.segmentHit(cam, behind);
    expect(h).not.toBeNull();
    // Off to the side of the box: clear (the rat is skipped, the film is see-through).
    expect(idx.segmentHit(new THREE.Vector3(-0.5, 0.6, -1.25), new THREE.Vector3(-0.5, 0.45, -1.95))).toBeNull();
    // Stops before b: a segment that ends in front of the box is clear.
    expect(idx.segmentHit(cam, new THREE.Vector3(0, 0.5, -1.7))).toBeNull();
  });

  it('agrees with three Raycaster on random segments', () => {
    const { root, rat } = scene();
    root.remove(rat);
    const idx = DrawnOccluders.build(root);
    const ray = new THREE.Raycaster();
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const a = new THREE.Vector3(rnd() * 1 - 0.5, rnd() * 1.2 - 0.2, -1.2 - rnd() * 0.9);
      const b = new THREE.Vector3(rnd() * 1 - 0.5, rnd() * 1.2 - 0.2, -1.2 - rnd() * 0.9);
      const d = b.clone().sub(a);
      const len = d.length();
      ray.set(a, d.normalize());
      ray.far = len;
      const want = ray.intersectObject(root, true).filter((x) => !(x.object as THREE.Mesh).material || !((x.object as THREE.Mesh).material as THREE.Material).transparent)[0];
      const got = idx.segmentHit(a, b);
      if (want) {
        hits++;
        expect(got).not.toBeNull();
        expect(Math.abs((got as number) - want.distance)).toBeLessThan(1e-4);
      } else expect(got).toBeNull();
    }
    expect(hits).toBeGreaterThan(20);
  });

  it('P2-157: sphereTouches finds drawn triangles within the radius only', () => {
    const { root, rat } = scene();
    const idx = DrawnOccluders.build(root, [rat]);
    // The box is 0.2 x 0.1 x 0.05 at (0, 0.45, -1.85): its +z face is at z -1.825.
    expect(idx.sphereTouches({ x: 0, y: 0.45, z: -1.815 }, 0.012)).toBe(true);
    expect(idx.sphereTouches({ x: 0, y: 0.45, z: -1.8 }, 0.012)).toBe(false);
    // Off a corner: the closest point is the corner, 1 cm away on the diagonal.
    const c = { x: 0.1 + 0.006, y: 0.5 + 0.006, z: -1.825 + 0.006 };
    expect(idx.sphereTouches(c, 0.0105)).toBe(true);
    expect(idx.sphereTouches(c, 0.0102)).toBe(false);
    // The floor plane at y 0 and a point inside the box (5 cm from its faces) far from every face.
    expect(idx.sphereTouches({ x: 1, y: 0.01, z: 0 }, 0.012)).toBe(true);
    expect(idx.sphereTouches({ x: 0, y: 0.45, z: -1.85 }, 0.012)).toBe(false);
  });
});
