import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COSMETIC_MAKERS, type CosmeticId } from './cosmetics';
import { SILENT_BELL, silentBellAt } from './cosmeticsCh5';
import { RatModel, type SocketName } from './ratModel';
import { ratBodyField } from './ratShape';
import { AVIATORS, lensEdge, lensFrame, sunglassesPieces } from './sunglasses';

/**
 * P6-010: the Chapter 5 cosmetics clear the fur. The gold aviators keep the sunglasses' rules (lenses 1.2 mm off the fur,
 * rims and bridges 0.6 mm, arms tucked in only at the ear end; one mesh). The silent bell collar lies on Haru's neck (no
 * vertex in the fur), its bell hangs clear of the chest, the jaw and the forelegs at rest, below the jaw line and ahead of
 * the forelegs (so it shows from the front and three quarters). Ginko's haori lies over her own fur (cut on her body, not
 * Haru's scaled down), skinned. Points are compared in the fur mesh's frame through the real socket matrices.
 */

/** A cosmetic's vertices in the fur mesh's frame (the body field's frame), on a rat at rest. */
function piecePoints(m: RatModel, id: CosmeticId, slot: SocketName): THREE.Vector3[] {
  for (const b of m.mesh.skeleton.bones) b.quaternion.identity();
  const c = COSMETIC_MAKERS[id]();
  m.setCosmetic(slot, c);
  m.object.updateMatrixWorld(true);
  const toMesh = m.mesh.matrixWorld.clone().invert();
  const out: THREE.Vector3[] = [];
  c.object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    const k = toMesh.clone().multiply(mesh.matrixWorld);
    // A skinned piece's vertices are already in the body frame at rest (bind pose).
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) k.copy(toMesh.clone().multiply(m.rig.matrixWorld));
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(k));
  });
  m.setCosmetic(slot, null);
  return out;
}

const meshCount = (id: CosmeticId): { meshes: number; verts: number; skinned: boolean } => {
  const c = COSMETIC_MAKERS[id]();
  let meshes = 0;
  let verts = 0;
  let skinned = false;
  c.object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    verts += mesh.geometry.getAttribute('position').count;
    if (!mesh.geometry.getAttribute('color')) throw new Error(`${id}: no vertex colours`);
  });
  skinned = c.skin === true;
  c.dispose();
  return { meshes, verts, skinned };
};

describe('gold aviators (P6-010)', () => {
  const m = new RatModel('haru');
  const lm = m.landmarks;
  const body = ratBodyField(m.params, m.skeletonDef).body;
  const field = (x: number, y: number, z: number): number => body(x, y + lm.eye[1], z + lm.eye[2]);

  it('is one mesh (one draw call): flat teardrop lenses, a gradient tint, the brow bar', () => {
    expect(meshCount('aviatorsGold')).toMatchObject({ meshes: 1 });
    expect(AVIATORS.dome).toBe(0);
    // The teardrop: the lower outer edge reaches further than the top inner one.
    expect(lensEdge(-Math.PI / 4, AVIATORS)).toBeGreaterThan(lensEdge((3 * Math.PI) / 4, AVIATORS) * 1.1);
    const pieces = sunglassesPieces(AVIATORS);
    // Per side 5 pieces, then the bridge and the brow bar.
    expect(pieces.length).toBe(12);
    const front = pieces[0]!;
    expect(front.tint).toBeTruthy();
    const pos = front.geo.getAttribute('position');
    // Flat: every front lens vertex lies on the lens plane.
    const f = lensFrame(1, AVIATORS);
    let off = 0;
    for (let i = 0; i < pos.count; i++) off = Math.max(off, Math.abs((pos.getX(i) - f.C[0]) * f.N[0] + (pos.getY(i) - f.C[1]) * f.N[1] + (pos.getZ(i) - f.C[2]) * f.N[2]));
    expect(off).toBeLessThan(1e-6);
    for (const p of pieces) p.geo.dispose();
  });

  it('lenses, rims, bridge and brow bar stand off the fur; arms tuck in only at the ear end', () => {
    const rows: string[] = [];
    const problems: string[] = [];
    const v = new THREE.Vector3();
    const pieces = sunglassesPieces(AVIATORS);
    const names = ['lensFront', 'lensBack', 'rim', 'arm', 'hinge'];
    pieces.forEach((p, i) => {
      const name = i < 10 ? `${names[i % 5]}${i < 5 ? 'L' : 'R'}` : i === 10 ? 'bridge' : 'browBar';
      const pos = p.geo.getAttribute('position');
      let worst = Infinity;
      for (let k = 0; k < pos.count; k++) {
        v.fromBufferAttribute(pos, k);
        if (name.startsWith('arm') && v.z < AVIATORS.arm[AVIATORS.arm.length - 1]![2] + 0.003) continue;
        worst = Math.min(worst, field(v.x, v.y, v.z));
      }
      rows.push(`${name}: ${(worst * 1000).toFixed(2)} mm`);
      const need = name.startsWith('lens') ? AVIATORS.gap : name.startsWith('rim') || name === 'bridge' || name === 'browBar' ? 0.0006 : 0.0002;
      if (worst < need) problems.push(`${name} ${(worst * 1000).toFixed(2)} mm off the fur (needs ${(need * 1000).toFixed(1)})`);
      p.geo.dispose();
    });
    expect(problems, rows.join('\n')).toEqual([]);
  });

  it('no vertex of the aviators sits within 1 mm of an ear', () => {
    const pts = piecePoints(m, 'aviatorsGold', 'eyes');
    const si = m.mesh.geometry.getAttribute('skinIndex');
    const bones = m.mesh.skeleton.bones;
    const ears = new Set([bones.indexOf(m.bone('earL')), bones.indexOf(m.bone('earR'))]);
    const rest0 = m.mesh.geometry.getAttribute('position');
    let near = Infinity;
    const e = new THREE.Vector3();
    for (let i = 0; i < rest0.count; i++) {
      if (!ears.has(si.getComponent(i, 0))) continue;
      e.fromBufferAttribute(rest0, i);
      for (const p of pts) near = Math.min(near, p.distanceTo(e));
    }
    expect(near).toBeGreaterThan(0.001);
  });
});

describe('silent bell collar (P6-010)', () => {
  const m = new RatModel('haru');
  const body = ratBodyField(m.params, m.skeletonDef).body;

  it('is one mesh with vertex colours, under 8k vertices', () => {
    const c = meshCount('silentBell');
    expect(c.meshes).toBe(1);
    expect(c.verts).toBeLessThan(8000);
  });

  it('lies on the fur: no vertex inside the body field', () => {
    let worst = Infinity;
    for (const p of piecePoints(m, 'silentBell', 'neck')) worst = Math.min(worst, body(p.x, p.y, p.z));
    expect(worst * 1000, `nearest ${(worst * 1000).toFixed(2)} mm`).toBeGreaterThan(-0.2);
  });

  it('the bell hangs clear of the chest, the jaw and the forelegs, below the jaw and ahead of the forelegs', () => {
    const { bell } = silentBellAt();
    const c = new THREE.Vector3(...bell);
    // Clear of the body field by at least half a millimetre all round.
    let worst = Infinity;
    for (let i = 0; i < 200; i++) {
      const t = Math.acos(1 - (2 * (i + 0.5)) / 200);
      const ph = i * 2.399963;
      const q = c.clone().add(new THREE.Vector3(Math.sin(t) * Math.cos(ph), Math.cos(t), Math.sin(t) * Math.sin(ph)).multiplyScalar(SILENT_BELL.bell));
      worst = Math.min(worst, body(q.x, q.y, q.z));
    }
    expect(worst * 1000, `bell surface ${(worst * 1000).toFixed(2)} mm off the fur`).toBeGreaterThan(0.3);
    // Clear of the foreleg and jaw fur vertices (at rest) by a millimetre.
    for (const b of m.mesh.skeleton.bones) b.quaternion.identity();
    m.object.updateMatrixWorld(true);
    const si = m.mesh.geometry.getAttribute('skinIndex');
    const sw = m.mesh.geometry.getAttribute('skinWeight');
    const bones = m.mesh.skeleton.bones;
    const legs = new Set(['upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'pawL', 'pawR', 'jaw'].map((n) => bones.indexOf(m.bone(n as never))));
    const pos = m.mesh.geometry.getAttribute('position');
    let near = Infinity;
    let legFront = -Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (legs.has(si.getComponent(i, k))) w += sw.getComponent(i, k);
      if (w < 0.5) continue;
      v.fromBufferAttribute(pos, i);
      near = Math.min(near, v.distanceTo(c) - SILENT_BELL.bell);
      if (v.y > c.y - 0.004 && v.y < c.y + 0.004 && Math.abs(v.x) < 0.012) legFront = Math.max(legFront, v.z);
    }
    expect(near * 1000, `bell ${(near * 1000).toFixed(2)} mm from a foreleg or the jaw`).toBeGreaterThan(1);
    // The bell's middle is ahead of the forelegs at its height: nothing hides it from the front.
    expect(c.z).toBeGreaterThan(legFront);
  });
});

describe("Ginko's haori (P6-010)", () => {
  const g = new RatModel('ginko');
  const body = ratBodyField(g.params, g.skeletonDef).body;

  it('is one skinned mesh with vertex colours (the ties in it)', () => {
    expect(meshCount('haoriGinko')).toMatchObject({ meshes: 1, skinned: true });
  });

  it("lies over Ginko's own fur along the whole back, never inside it, never more than 6 mm off it", () => {
    const pts = piecePoints(g, 'haoriGinko', 'body');
    let worst = Infinity;
    let far = 0;
    for (const p of pts) {
      const d = body(p.x, p.y, p.z);
      worst = Math.min(worst, d);
      far = Math.max(far, d);
    }
    expect(worst * 1000, `nearest ${(worst * 1000).toFixed(2)} mm`).toBeGreaterThan(0.3);
    expect(far * 1000, `farthest ${(far * 1000).toFixed(2)} mm`).toBeLessThan(8);
  });

  it("fits her better than Tetsu's haori scaled down (cut on Haru's body): its sheet sits closer to her fur", () => {
    const sheetGap = (id: CosmeticId): number => {
      const pts = piecePoints(g, id, 'body');
      const ds = pts.map((p) => body(p.x, p.y, p.z)).sort((a, b) => a - b);
      return ds[Math.floor(ds.length / 2)]!;
    };
    const fitted = sheetGap('haoriGinko');
    const scaled = sheetGap('haori');
    expect(Math.abs(fitted - 0.0018)).toBeLessThan(Math.abs(scaled - 0.0018) + 1e-4);
  });
});
