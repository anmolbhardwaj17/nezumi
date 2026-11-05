import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ALL_HUMAN_IDS, CH2_HUMAN_IDS, CH3_HUMAN_IDS, CH5_HUMAN_IDS, HUMAN_VARIANT_IDS, HumanModel, humanVariant, isHumanVariantId } from './index';
import { BONE_NAMES } from './skeleton';
import { FACES, STAIN } from './face';
import { IDLE_ACTS } from './idleLayer';
import { ARCHETYPES } from '../ai/tuning';
import { barkIdsFor } from '../../narrative/barks';
import CH3 from '../../data/dialogue/CH3.json';

// P4-014 and P4-015: the Chapter 3 humans (the shrine priest, the old cook, the dogcatcher, the sento attendant, a bather and Mori at
// the bath) meet the human rules (STYLE_BIBLE "Humans (seen from rat height)"): a shoe longer than the rat, at most 3 draw calls and
// 25000 triangles, one skinned body with the sockets and a painted face.
const models = new Map(CH3_HUMAN_IDS.map((id) => [id, new HumanModel(id)] as const));
const model = (id: (typeof CH3_HUMAN_IDS)[number]): HumanModel => {
  const m = models.get(id);
  if (!m) throw new Error(id);
  return m;
};

describe('Chapter 3 humans (P4-014, P4-015)', () => {
  it('are their own list after Chapter 1 and 2, each a variant with an archetype row, a face and idle acts', () => {
    expect([...CH3_HUMAN_IDS]).toEqual(['priest', 'old_cook', 'dogcatcher', 'attendant', 'bather', 'mori_bath']);
    expect(ALL_HUMAN_IDS).toEqual([...HUMAN_VARIANT_IDS, ...CH2_HUMAN_IDS, ...CH3_HUMAN_IDS, ...CH5_HUMAN_IDS]);
    for (const id of CH3_HUMAN_IDS) {
      expect(isHumanVariantId(id)).toBe(true);
      expect(ARCHETYPES[humanVariant(id).archetype], id).toBeDefined();
      expect(FACES[id]).toBeDefined();
      expect(STAIN[id]).toBeDefined();
      expect(IDLE_ACTS[id]).toBeDefined();
    }
    // The old cook wipes counters with his hip towel like the night cook.
    expect(IDLE_ACTS.old_cook).toContain('wipe');
  });

  it('their barks resolve to the CH3 lines first, then CH1 (Mori at the bath barks as Mori)', () => {
    const ids = new Set((CH3 as unknown as { barks: Array<{ id: string }> }).barks.map((d) => d.id));
    for (const id of CH3_HUMAN_IDS) {
      const arch = humanVariant(id).bark ?? id;
      for (const state of ['suspicious', 'investigating', 'alert', 'lost', 'back_to_work'] as const) {
        const tries = barkIdsFor(arch, state, 3);
        expect(tries).toEqual([`CH3_bark_${arch}_${state}`, `CH1_bark_${arch}_${state}`]);
        expect(ids.has(tries[0] as string), `${tries[0]} in CH3.json`).toBe(true);
      }
    }
    expect(humanVariant('mori_bath').bark).toBe('mori');
  });

  for (const id of CH3_HUMAN_IDS) {
    it(`${id}: a shoe longer than the rat, at most 3 draw calls and 25000 triangles`, () => {
      const s = model(id).stats;
      expect(s.shoeLength, `${id} shoe`).toBeGreaterThanOrEqual(0.24);
      expect(s.shoeLength).toBeLessThanOrEqual(0.31);
      expect(s.shoeWidth).toBeGreaterThan(0.08);
      expect(s.shoeWidth).toBeLessThan(0.13);
      expect(s.drawCalls).toBeLessThanOrEqual(3);
      expect(s.triangles, `${id} triangles`).toBeLessThanOrEqual(25000);
      expect(s.triangles).toBeGreaterThan(800);
      // The body (without the hat or a tall tool) is the variant's height; a hat or a pole reaches higher.
      expect(s.height).toBeGreaterThan(humanVariant(id).height - 0.03);
      expect(s.height).toBeLessThan(2.3);
    });
  }

  it('one skinned body each with every bone, skin weights summing to one, the sockets', () => {
    for (const id of CH3_HUMAN_IDS) {
      const m = model(id);
      let meshes = 0;
      m.object.traverse((o) => {
        const mesh = o as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        meshes++;
        expect(mesh.skeleton.bones).toHaveLength(BONE_NAMES.length);
        const w = mesh.geometry.getAttribute('skinWeight');
        for (let i = 0; i < w.count; i += 97) expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 4);
      });
      expect(meshes, id).toBe(1);
      for (const s of ['handL', 'handR', 'head', 'footL', 'footR', 'back'] as const) expect(m.sockets[s]).toBeDefined();
    }
  });

  it('carry: the dogcatcher can carry the basket in his left hand (its own build), and bare hands drops what a bather holds', () => {
    const plain = model('dogcatcher');
    const withBasket = new HumanModel('dogcatcher', { carry: 'basket' });
    expect(withBasket.variant.holdL?.item).toBe('basket');
    expect(withBasket.stats.triangles).toBeGreaterThan(plain.stats.triangles);
    expect(withBasket.stats.triangles).toBeLessThanOrEqual(25000);
    const sleeper = new HumanModel('bather', { bareHands: true });
    expect(sleeper.variant.holdL?.item).toBeUndefined();
    withBasket.dispose();
    sleeper.dispose();
  });
});
