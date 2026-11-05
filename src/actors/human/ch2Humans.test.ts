import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ALL_HUMAN_IDS, CH2_HUMAN_IDS, CH3_HUMAN_IDS, CH5_HUMAN_IDS, HUMAN_SOCKET_NAMES, HUMAN_VARIANT_IDS, HumanAnimator, HumanModel, humanVariant, isHumanVariantId, neutralPose, solveCount, solveSit } from './index';
import { BONE_NAMES } from './skeleton';
import { FACES, STAIN, faceUniforms } from './face';
import { IDLE_ACTS } from './idleLayer';
import { ARCHETYPES } from '../ai/tuning';

// P3-011: the Chapter 2 humans of the Golden Dragon (pachinko staff, the bagman, a customer) meet the same rules as the
// Chapter 1 six (STYLE_BIBLE "Humans (seen from rat height)"): 1.70 m, a shoe longer than the rat, at most 3 draw calls and
// 25000 triangles, one skinned body, the sockets, a painted face.
const models = new Map(CH2_HUMAN_IDS.map((id) => [id, new HumanModel(id)] as const));
const model = (id: (typeof CH2_HUMAN_IDS)[number]): HumanModel => {
  const m = models.get(id);
  if (!m) throw new Error(id);
  return m;
};

describe('Chapter 2 humans (P3-011)', () => {
  it('are staff, bagman and customer, apart from the Chapter 1 six, and every id is a variant', () => {
    // P3-012 added the exterminator and the maintenance worker (M16, M18).
    expect([...CH2_HUMAN_IDS]).toEqual(['staff', 'bagman', 'customer', 'exterminator', 'maintenance_worker']);
    // P4-014 and P4-015 put the Chapter 3 humans after them, P6-013 the Chapter 5 humans.
    expect(ALL_HUMAN_IDS).toEqual([...HUMAN_VARIANT_IDS, ...CH2_HUMAN_IDS, ...CH3_HUMAN_IDS, ...CH5_HUMAN_IDS]);
    for (const id of ALL_HUMAN_IDS) expect(isHumanVariantId(id)).toBe(true);
    // The bark archetypes of CH2.json are the variant ids.
    for (const id of CH2_HUMAN_IDS) {
      expect(humanVariant(id).archetype).toBe(id);
      expect(ARCHETYPES[humanVariant(id).archetype]).toBeDefined();
      expect(IDLE_ACTS[id]).toBeDefined();
    }
    expect(humanVariant('customer').ambient).toBe(true);
    expect(humanVariant('staff').ambient).toBeFalsy();
    expect(humanVariant('bagman').ambient).toBeFalsy();
  });

  for (const id of CH2_HUMAN_IDS) {
    it(`${id}: height 1.70 m, shoe 0.25 to 0.30 m, at most 3 draw calls and 25000 triangles`, () => {
      const s = model(id).stats;
      expect(Math.abs(s.height - 1.7), `height ${s.height}`).toBeLessThan(0.012);
      expect(s.shoeLength).toBeGreaterThanOrEqual(0.25);
      expect(s.shoeLength).toBeLessThanOrEqual(0.3);
      expect(s.shoeWidth).toBeGreaterThan(0.09);
      expect(s.shoeWidth).toBeLessThan(0.13);
      expect(s.drawCalls).toBeLessThanOrEqual(3);
      expect(s.triangles, `${id} triangles`).toBeLessThanOrEqual(25000);
      expect(s.triangles).toBeGreaterThan(800);
    });
  }

  it('one skinned body each, skin weights sum to one, sockets, faces and detail attributes', () => {
    for (const id of CH2_HUMAN_IDS) {
      const m = model(id);
      let meshes = 0;
      m.object.traverse((o) => {
        const mesh = o as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        meshes++;
        expect(mesh.skeleton.bones).toHaveLength(BONE_NAMES.length);
      });
      expect(meshes).toBe(1);
      const g = m.mesh.geometry;
      const sw = g.getAttribute('skinWeight');
      for (let i = 0; i < sw.count; i += 7) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += sw.getComponent(i, k);
        expect(Math.abs(sum - 1)).toBeLessThan(1e-4);
      }
      for (const s of HUMAN_SOCKET_NAMES) expect(m.sockets[s], `${id}.${s}`).toBeDefined();
      expect(FACES[id]).toBeDefined();
      expect(STAIN[id]).toBeGreaterThan(0);
      expect(Object.keys(faceUniforms(id))).toEqual(expect.arrayContaining(['uBrow', 'uEye', 'uMouth', 'uBeard', 'uStainC']));
      expect(g.getAttribute('detail').count).toBe(g.getAttribute('position').count);
    }
  });

  it('the staff carries a ball tray in the right hand, the bagman a roll of notes in the left, the customer nothing', () => {
    expect(humanVariant('staff').holdR?.item).toBe('ball_tray');
    expect(humanVariant('staff').holdL?.item).toBeUndefined();
    expect(humanVariant('bagman').holdL?.item).toBe('cash');
    expect(humanVariant('customer').holdL?.item).toBeUndefined();
    expect(humanVariant('customer').holdR?.item).toBeUndefined();
  });

  it('the bagman is broader at the belly than the staff', () => {
    const width = (id: (typeof CH2_HUMAN_IDS)[number]): number => {
      const pos = model(id).mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      let w = 0;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 1.05 && pos.getY(i) < 1.15) w = Math.max(w, Math.abs(pos.getZ(i)));
      return w;
    };
    expect(width('bagman')).toBeGreaterThan(width('staff') + 0.03);
  });

  it('counting money: the head bows over the cash and comes up level on a glance; the right hand thumbs notes', () => {
    const p = neutralPose();
    const counting = solveCount(neutralPose(), 1.0, undefined, 0.5, 0.72, 0.36, 0.42, 0);
    const looking = solveCount(neutralPose(), 1.0, undefined, 0.5, 0.72, 0.36, 0.42, 1);
    expect(counting.headPitch).toBeGreaterThan(0.4);
    expect(looking.headPitch).toBeLessThan(0.05);
    // Seated like the plain sit pose (hips and legs), only the head, chest and arms differ.
    solveSit(p, 1.0, undefined, 0.5, 0.72, 0.36, 0.42);
    expect(counting.hipsY).toBeCloseTo(p.hipsY, 6);
    expect(counting.thighL).toBeCloseTo(p.thighL, 6);
    // The right arm moves between two moments of a stroke while counting, and is still while looking up.
    const a = solveCount(neutralPose(), 1.0, undefined, 0.5, 0.72, 0.36, 0.42, 0);
    const b = solveCount(neutralPose(), 1.0 + 0.5 / 2.4, undefined, 0.5, 0.72, 0.36, 0.42, 0);
    const counted = Math.abs(a.elbowR - b.elbowR) + Math.abs(a.armR - b.armR);
    expect(counted).toBeGreaterThan(0.05);
    const c = solveCount(neutralPose(), 1.0, undefined, 0.5, 0.72, 0.36, 0.42, 1);
    const d = solveCount(neutralPose(), 1.0 + 0.5 / 2.4, undefined, 0.5, 0.72, 0.36, 0.42, 1);
    // Looking up only the breathing of the seated pose moves the shoulder.
    expect(Math.abs(c.elbowR - d.elbowR) + Math.abs(c.armR - d.armR)).toBeLessThan(counted / 5);
  });

  it('the animator sits a counting human with the count pose', () => {
    const m = new HumanModel('bagman');
    const anim = new HumanAnimator(m, 0);
    for (let i = 0; i < 30; i++) anim.update(1 / 60, { state: 'sit', seat: 0.5, counter: 0.72, count: 0 });
    expect(anim.state).toBe('sit');
    expect(anim.pose.headPitch).toBeGreaterThan(0.4);
    m.dispose();
  });
});
