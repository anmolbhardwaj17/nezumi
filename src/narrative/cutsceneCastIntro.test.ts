import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CutsceneCast } from './cutsceneCast';
import type { ActorSpawn } from '../actors/ai/spawn';

// P7-358: what the Chapter 2 intros added to the cast: a capsule with its paper band (and M11's gold banded one), and a
// staged human seated at his anchor (M11's bagman counting at the staff desk) instead of standing in an act.
const world = () => {
  const scene = new THREE.Scene();
  const spawns: ActorSpawn[] = [];
  const acts: string[] = [];
  return {
    scene,
    spawns,
    acts,
    w: {
      addObject: (o: THREE.Object3D) => {
        scene.add(o);
        return () => o.removeFromParent();
      },
      spawnHuman: (spec: ActorSpawn) => {
        spawns.push(spec);
        return () => undefined;
      },
      actHuman: (id: string) => !!acts.push(id),
    },
  };
};

const bandOf = (o: THREE.Object3D): THREE.Mesh | null => {
  let band: THREE.Mesh | null = null;
  o.traverse((c) => {
    if (c instanceof THREE.Mesh && (c.geometry as THREE.CylinderGeometry).parameters?.openEnded === true) band = c;
  });
  return band;
};

describe('Chapter 2 intro cast (P7-358)', () => {
  it('places a capsule with its paper band, and a gold banded one, with no floor glint', () => {
    const { scene, w } = world();
    const cast = new CutsceneCast(() => w);
    cast.prop('cap', 'capsule', [0, 0, 0], 0);
    cast.prop('gcap', 'capsule_gold', [0.2, 0, 0], 0);
    const cap = cast.propObject('cap');
    const gold = cast.propObject('gcap');
    expect(cap && gold).toBeTruthy();
    if (!cap || !gold) return;
    expect(scene.getObjectByName('m04_capsule_glint')).toBeUndefined();
    const paper = bandOf(cap);
    const goldBand = bandOf(gold);
    expect(paper).not.toBeNull();
    expect(goldBand).not.toBeNull();
    const c = (m: THREE.Mesh | null) => (m?.material as THREE.MeshStandardMaterial).color.getHex();
    expect(c(paper)).toBe(0xe6dcc4);
    expect(c(goldBand)).toBe(0xe0b04a);
    cast.clear();
  });

  it('a seated human sits at his anchor and is not held in an act; a standing one is', () => {
    const { spawns, acts, w } = world();
    const cast = new CutsceneCast(() => w);
    expect(cast.human('bagman', 'bagman', 'm11_bagman_chair', false, { seat: 0.46, counter: 0.72, count: true })).toBe(true);
    expect(cast.human('ext1', 'exterminator', 'pest_n_mouth', false)).toBe(true);
    const bag = spawns[0] as { seat?: { at: string; seat: number; counter: number; count?: boolean }; staged?: boolean };
    expect(bag.seat).toEqual({ at: 'm11_bagman_chair', seat: 0.46, counter: 0.72, count: true });
    expect(bag.staged).toBe(true);
    expect((spawns[1] as { seat?: unknown }).seat).toBeUndefined();
    expect(acts).toEqual(['cut_ext1']);
  });
});

describe('Chapter 3 intro cast (P7-358)', () => {
  it("places Karasu's feather: a dark vane with a pale quill and a red thread, 7.5 cm long, scalable", () => {
    const { w } = world();
    const cast = new CutsceneCast(() => w);
    expect(cast.prop('feather', 'feather', [0, 0, 0], 0, undefined, 1.3)).toBe(true);
    const f = cast.propObject('feather');
    expect(f).toBeTruthy();
    if (!f) return;
    const colors = new Set<number>();
    f.traverse((c) => {
      if (c instanceof THREE.Mesh) colors.add((c.material as THREE.MeshStandardMaterial).color.getHex());
    });
    expect(colors).toEqual(new Set([0x171b26, 0x8a8072, 0xd02a2e]));
    f.scale.set(1, 1, 1);
    f.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(f);
    expect(box.max.x - box.min.x).toBeGreaterThan(0.07);
    expect(box.max.x - box.min.x).toBeLessThan(0.08);
    expect(box.max.y - box.min.y).toBeLessThan(0.01);
    cast.clear();
  });
});

describe('Chapter 4 intro cast (P7-358)', () => {
  it("places the Dobu-kai's pull tab token: bare aluminium, about 2.2 cm long, flat", () => {
    const { w } = world();
    const cast = new CutsceneCast(() => w);
    expect(cast.prop('tab', 'pull_tab', [0, 0, 0], 0)).toBe(true);
    const f = cast.propObject('tab');
    expect(f).toBeTruthy();
    if (!f) return;
    const colors = new Set<number>();
    f.traverse((c) => {
      if (c instanceof THREE.Mesh) colors.add((c.material as THREE.MeshStandardMaterial).color.getHex());
    });
    expect(colors).toEqual(new Set([0xc9ccd2, 0x7a7e86]));
    f.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(f);
    expect(box.max.x - box.min.x).toBeGreaterThan(0.02);
    expect(box.max.x - box.min.x).toBeLessThan(0.024);
    expect(box.max.y - box.min.y).toBeLessThan(0.004);
    cast.clear();
  });
});

describe('Chapter 1 intro polish cast (P7-359)', () => {
  it("places the cook's sake flask (13 cm, white with blue bands) and his small cup", () => {
    const { w } = world();
    const cast = new CutsceneCast(() => w);
    expect(cast.prop('flask', 'tokkuri', [0, 0, 0], 0)).toBe(true);
    expect(cast.prop('cup', 'ochoko', [0.1, 0, 0], 0)).toBe(true);
    const f = cast.propObject('flask');
    const c = cast.propObject('cup');
    expect(f && c).toBeTruthy();
    if (!f || !c) return;
    const fb = new THREE.Box3().setFromObject(f);
    expect(fb.max.y - fb.min.y).toBeCloseTo(0.13, 2);
    expect(fb.max.x - fb.min.x).toBeGreaterThan(0.07);
    expect(fb.max.x - fb.min.x).toBeLessThan(0.1);
    const blues = f.children.filter((m) => m instanceof THREE.Mesh && (m.material as THREE.MeshStandardMaterial).color.getHex() === 0x2c4a7a);
    expect(blues.length).toBe(2);
    const cb = new THREE.Box3().setFromObject(c);
    expect(cb.max.y - cb.min.y).toBeCloseTo(0.03, 2);
    cast.clear();
  });

  it('a bare handed human spawns without his mop', () => {
    const { spawns, w } = world();
    const cast = new CutsceneCast(() => w);
    expect(cast.human('cook', 'night_cook', 'm10_intro_cook', false, undefined, true)).toBe(true);
    expect(cast.human('cook2', 'night_cook', 'mop_bucket', false)).toBe(true);
    expect((spawns[0] as { bareHands?: boolean }).bareHands).toBe(true);
    expect((spawns[1] as { bareHands?: boolean }).bareHands).toBeUndefined();
  });
});
