import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RatModel } from '../../actors/rat/ratModel';
import { solveGait } from '../../actors/rat/gait';
import { RatBodyBox, ratHullIndices } from './ratBox';

/** Box of every non tail vertex on screen (the slow truth the hull points must match). */
function fullRect(mesh: THREE.SkinnedMesh, camera: THREE.Camera, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } {
  const tail = mesh.geometry.getAttribute('ratTail');
  const v = new THREE.Vector3();
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const n = mesh.geometry.getAttribute('position').count;
  for (let i = 0; i < n; i++) {
    if (tail && tail.getX(i) >= 0) continue;
    mesh.getVertexPosition(i, v);
    v.applyMatrix4(mesh.matrixWorld).project(camera);
    const sx = (v.x * 0.5 + 0.5) * w;
    const sy = (-v.y * 0.5 + 0.5) * h;
    x0 = Math.min(x0, sx);
    x1 = Math.max(x1, sx);
    y0 = Math.min(y0, sy);
    y1 = Math.max(y1, sy);
  }
  return { x0, y0, x1, y1 };
}

describe('RatBodyBox (P2-115)', () => {
  const rat = new RatModel('haru');
  const box = new RatBodyBox(rat.mesh);
  const W = 1280;
  const H = 720;

  it('keeps a few hundred points and no tail vertex', () => {
    const idx = ratHullIndices(rat.mesh.geometry);
    expect(idx.length).toBeGreaterThan(80);
    expect(idx.length).toBeLessThan(800);
    const tail = rat.mesh.geometry.getAttribute('ratTail');
    for (const i of idx) expect(tail.getX(i)).toBeLessThan(0);
  });

  const views: Array<{ name: string; pos: [number, number, number] }> = [
    { name: 'behind, low', pos: [0, 0.18, -0.75] },
    { name: 'high, looking down', pos: [0.1, 0.9, -0.45] },
    { name: 'side', pos: [0.7, 0.2, 0.05] },
  ];
  for (const state of ['idle', 'walk', 'run'] as const) {
    for (const view of views) {
      it(`matches the full body box within 3 px (${state}, ${view.name})`, () => {
        rat.applyPose(solveGait(state, 1.3, 0.4));
        box.refresh(rat.object);
        const cam = new THREE.PerspectiveCamera(62, W / H, 0.02, 50);
        cam.position.set(...view.pos);
        cam.lookAt(0, 0.04, 0);
        cam.updateMatrixWorld();
        const r = box.screenRect(cam, W, H);
        const f = fullRect(rat.mesh, cam, W, H);
        expect(r?.visible).toBe(true);
        expect(Math.abs((r?.x0 ?? 0) - f.x0)).toBeLessThan(3);
        expect(Math.abs((r?.x1 ?? 0) - f.x1)).toBeLessThan(3);
        expect(Math.abs((r?.y0 ?? 0) - f.y0)).toBeLessThan(3);
        expect(Math.abs((r?.y1 ?? 0) - f.y1)).toBeLessThan(3);
      });
    }
  }

  it('is shorter than the 12 x 23 cm proxy seen from high up', () => {
    rat.applyPose(solveGait('idle', 0, 0));
    box.refresh(rat.object);
    const cam = new THREE.PerspectiveCamera(62, W / H, 0.02, 50);
    cam.position.set(0, 0.9, -0.45);
    cam.lookAt(0, 0.04, 0);
    cam.updateMatrixWorld();
    const r = box.screenRect(cam, W, H);
    // The proxy: 9 cm wide, 0 to 12 cm tall, -13 to +10 cm long (RegionRuntime.projectRat).
    let py0 = Infinity;
    let py1 = -Infinity;
    const v = new THREE.Vector3();
    for (const lx of [-0.045, 0.045]) for (const ly of [0, 0.12]) for (const lz of [-0.13, 0.1]) {
      v.set(lx, ly, lz).project(cam);
      const sy = (-v.y * 0.5 + 0.5) * H;
      py0 = Math.min(py0, sy);
      py1 = Math.max(py1, sy);
    }
    expect((r?.y1 ?? 0) - (r?.y0 ?? 0)).toBeLessThan(py1 - py0);
  });
});

describe('swap frame work done once per look (P2-169)', () => {
  it('two rats of one look share the shape key and the hull points', () => {
    const a = new RatModel('haru');
    const b = new RatModel('haru');
    expect(b.shapeKey).toBe(a.shapeKey);
    const boxA = new RatBodyBox(a.mesh, a.shapeKey);
    const boxB = new RatBodyBox(b.mesh, b.shapeKey);
    expect(boxB.pointCount).toBe(boxA.pointCount);
    expect(boxA.pointCount).toBe(ratHullIndices(a.mesh.geometry).length);
  });

  it('a new rat has a bounding sphere already (three never skins every vertex to find one)', () => {
    const rat = new RatModel('haru');
    const s = rat.mesh.boundingSphere;
    expect(s).not.toBeNull();
    // Every rest vertex inside it, with room for the swinging tail.
    const pos = rat.mesh.geometry.getAttribute('position');
    const v = new THREE.Vector3();
    let far = 0;
    for (let i = 0; i < pos.count; i++) far = Math.max(far, v.fromBufferAttribute(pos, i).distanceTo(s!.center));
    expect(far).toBeLessThan(s!.radius);
    expect(s!.radius).toBeGreaterThan(far * 1.3);
  });
});
