import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HUMAN_VARIANT_IDS, HUMAN_SOCKET_NAMES, HumanModel, humanVariant, neutralPose, solveGait } from './index';
import { BONE_NAMES } from './skeleton';
import { FACES, STAIN, faceUniforms } from './face';

const models = new Map(HUMAN_VARIANT_IDS.map((id) => [id, new HumanModel(id)] as const));
const model = (id: (typeof HUMAN_VARIANT_IDS)[number]): HumanModel => {
  const m = models.get(id);
  if (!m) throw new Error(id);
  return m;
};

describe('human bounds and budget (STYLE_BIBLE Chapter 1)', () => {
  it('has the six archetypes of the look sheet', () => {
    expect([...HUMAN_VARIANT_IDS].sort()).toEqual(['jogger', 'mori', 'night_cook', 'officer', 'shopkeeper', 'sweeper']);
  });

  for (const id of HUMAN_VARIANT_IDS) {
    it(`${id}: height ${id === 'mori' ? '1.78' : '1.70'} m, shoe 0.25 to 0.30 m, at most 3 draw calls and 25000 triangles`, () => {
      const s = model(id).stats;
      const want = id === 'mori' ? 1.78 : 1.7;
      expect(Math.abs(s.height - want)).toBeLessThan(0.012);
      expect(humanVariant(id).height).toBe(want);
      expect(s.shoeLength).toBeGreaterThanOrEqual(0.25);
      expect(s.shoeLength).toBeLessThanOrEqual(0.3);
      expect(s.shoeWidth).toBeGreaterThan(0.09);
      expect(s.shoeWidth).toBeLessThan(0.13);
      expect(s.drawCalls).toBeLessThanOrEqual(3);
      expect(s.triangles).toBeLessThanOrEqual(25000);
      expect(s.triangles).toBeGreaterThan(800);
      // A shoe is longer than the rat (0.2 m nose to tail base).
      expect(s.shoeLength).toBeGreaterThan(0.2);
    });
  }

  it('one skinned body mesh per human, and the draw calls match the material groups really drawn', () => {
    for (const id of HUMAN_VARIANT_IDS) {
      const m = model(id);
      let meshes = 0;
      let calls = 0;
      m.object.traverse((o) => {
        const mesh = o as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        meshes++;
        calls += Array.isArray(mesh.material) ? mesh.geometry.groups.length : 1;
        expect(mesh.skeleton.bones).toHaveLength(BONE_NAMES.length);
      });
      expect(meshes).toBe(m.fxMesh ? 2 : 1);
      expect(calls).toBe(m.stats.drawCalls);
    }
  });

  it('skin weights sum to one and index real bones', () => {
    for (const id of HUMAN_VARIANT_IDS) {
      const g = model(id).mesh.geometry;
      const si = g.getAttribute('skinIndex');
      const sw = g.getAttribute('skinWeight');
      for (let i = 0; i < sw.count; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          sum += sw.getComponent(i, k);
          expect(si.getComponent(i, k)).toBeLessThan(BONE_NAMES.length);
        }
        expect(Math.abs(sum - 1)).toBeLessThan(1e-4);
      }
    }
  });

  it('each variant has the hand, head and foot sockets and holds what the look sheet says', () => {
    for (const id of HUMAN_VARIANT_IDS) for (const s of HUMAN_SOCKET_NAMES) expect(model(id).sockets[s], `${id}.${s}`).toBeDefined();
    const held = (id: (typeof HUMAN_VARIANT_IDS)[number]): string[] => [humanVariant(id).holdL?.item, humanVariant(id).holdR?.item].filter((x): x is NonNullable<typeof x> => !!x);
    expect(held('night_cook')).toContain('mop');
    expect(held('mori')).toEqual(expect.arrayContaining(['flashlight', 'notebook']));
    expect(held('sweeper')).toContain('hose');
    expect(held('shopkeeper')).toContain('cup');
  });

  it('a walking pose moves the feet but the sole of the standing foot stays on the floor (bone world positions)', () => {
    const m = model('officer');
    const p = neutralPose();
    solveGait(p, 0.3, 1.1);
    m.applyPose(p);
    m.object.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    m.sockets.footL.getWorldPosition(v);
    // The foot socket is at the sole: a flat standing foot has it on the floor.
    expect(Math.abs(v.y)).toBeLessThan(0.01);
  });

  it('dispose releases the geometry', () => {
    const m = new HumanModel('jogger');
    const geo = m.mesh.geometry;
    let disposed = false;
    geo.addEventListener('dispose', () => {
      disposed = true;
    });
    m.dispose();
    expect(disposed).toBe(true);
  });

  it('every variant has a painted face, a stain colour and per vertex detail, crease and rest attributes (P2-037)', () => {
    for (const id of HUMAN_VARIANT_IDS) {
      expect(FACES[id]).toBeDefined();
      expect(STAIN[id]).toBeGreaterThan(0);
      const u = faceUniforms(id);
      expect(Object.keys(u)).toEqual(expect.arrayContaining(['uBrow', 'uEye', 'uMouth', 'uBeard', 'uStainC']));
      const geo = model(id).mesh.geometry;
      const n = geo.getAttribute('position').count;
      expect(geo.getAttribute('detail').count).toBe(n);
      expect(geo.getAttribute('detail').itemSize).toBe(2);
      expect(geo.getAttribute('rest').count).toBe(n);
      const d = geo.getAttribute('detail') as THREE.BufferAttribute;
      let face = 0;
      let crease = 0;
      for (let i = 0; i < n; i++) {
        if (d.getX(i) > 1.75) face++;
        if (d.getY(i) > 0.2) crease++;
      }
      expect(face).toBeGreaterThan(300);
      expect(crease).toBeGreaterThan(50);
    }
  });

  it('builds differ: the cook and the sweeper are broader at the chest than the jogger', () => {
    const width = (id: (typeof HUMAN_VARIANT_IDS)[number]): number => {
      const pos = model(id).mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      let w = 0;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 1.2 && pos.getY(i) < 1.3) w = Math.max(w, Math.abs(pos.getX(i)));
      return w;
    };
    expect(width('night_cook')).toBeGreaterThan(width('jogger'));
    expect(width('sweeper')).toBeGreaterThan(width('jogger'));
  });
});
