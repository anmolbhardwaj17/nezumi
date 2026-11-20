import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ALL_HUMAN_IDS, CH5_HUMAN_IDS, HumanModel, humanVariant, isHumanVariantId } from './index';
import { BONE_NAMES } from './skeleton';
import { FACES, STAIN } from './face';
import { IDLE_ACTS } from './idleLayer';
import { ARCHETYPES } from '../ai/tuning';
import { barkIdsFor } from '../../narrative/barks';
import { portraitIdFor } from '../../ui/dialogue/portraits';
import { humanName } from '../../missions/runtime/retry';
import CH5 from '../../data/dialogue/CH5.json';

// P6-013: the Chapter 5 humans (decisions 2026-11-04 art call 2: the exterminator body with tints and props): the Kujo hazmat staff
// and the dock worker meet the human rules (a shoe longer than the rat, at most 3 draw calls and 25000 triangles, one skinned body).
const models = new Map(CH5_HUMAN_IDS.map((id) => [id, new HumanModel(id)] as const));
const model = (id: (typeof CH5_HUMAN_IDS)[number]): HumanModel => {
  const m = models.get(id);
  if (!m) throw new Error(id);
  return m;
};

describe('Chapter 5 humans (P6-013)', () => {
  it('are their own list at the end of every human, each a variant with an archetype row, a face, a portrait and a name', () => {
    expect([...CH5_HUMAN_IDS]).toEqual(['kujo_staff', 'dock_worker']);
    expect(ALL_HUMAN_IDS.slice(-2)).toEqual(['kujo_staff', 'dock_worker']);
    for (const id of CH5_HUMAN_IDS) {
      expect(isHumanVariantId(id)).toBe(true);
      expect(ARCHETYPES[humanVariant(id).archetype], id).toBeDefined();
      expect(FACES[id]).toBeDefined();
      expect(STAIN[id]).toBeDefined();
      expect(IDLE_ACTS[id]).toEqual([]);
      expect(portraitIdFor(id)).toBe(`portrait_human_${id}`);
      expect(humanName(id)).not.toBe('Someone');
    }
    // The hazmat staff's filter breath: every 3 s, heard 5 m.
    expect(humanVariant('kujo_staff').breath).toEqual({ sfx: 'sfx_hazmat_breath_filter', every: 3, heard: 5 });
    expect(humanVariant('dock_worker').breath).toBeUndefined();
  });

  it('their barks resolve to the CH5 lines first (their own bank in any mission), then CH1', () => {
    const ids = new Set((CH5 as unknown as { barks: Array<{ id: string }> }).barks.map((d) => d.id));
    for (const id of CH5_HUMAN_IDS) {
      expect(humanVariant(id).barkChapter).toBe(5);
      for (const state of ['suspicious', 'investigating', 'alert', 'lost', 'back_to_work'] as const) {
        const tries = barkIdsFor(id, state, humanVariant(id).barkChapter ?? 1);
        expect(tries).toEqual([`CH5_bark_${id}_${state}`, `CH1_bark_${id}_${state}`]);
        expect(ids.has(tries[0] as string), `${tries[0]} in CH5.json`).toBe(true);
      }
    }
  });

  for (const id of CH5_HUMAN_IDS) {
    it(`${id}: a shoe longer than the rat, at most 3 draw calls and 25000 triangles`, () => {
      const s = model(id).stats;
      expect(s.shoeLength, `${id} shoe`).toBeGreaterThanOrEqual(0.24);
      expect(s.shoeLength).toBeLessThanOrEqual(0.31);
      expect(s.shoeWidth).toBeGreaterThan(0.08);
      expect(s.shoeWidth).toBeLessThan(0.13);
      expect(s.drawCalls).toBeLessThanOrEqual(3);
      expect(s.triangles, `${id} triangles`).toBeLessThanOrEqual(25000);
      expect(s.triangles).toBeGreaterThan(800);
      expect(s.height).toBeGreaterThan(humanVariant(id).height - 0.03);
      expect(s.height).toBeLessThan(1.9);
    });
  }

  it('one skinned body each (plus the shield glass) with every bone, skin weights summing to one, the sockets', () => {
    for (const id of CH5_HUMAN_IDS) {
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
      // P7-170: the hazmat staff's clear shield is a second skinned mesh on the same skeleton (the `glass` draw).
      expect(meshes, id).toBe(m.variant.fx === 'glass' ? 2 : 1);
      for (const s of ['handL', 'handR', 'head', 'footL', 'footR', 'back'] as const) expect(m.sockets[s]).toBeDefined();
    }
  });
});
