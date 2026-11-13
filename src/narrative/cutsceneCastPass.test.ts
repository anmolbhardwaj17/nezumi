import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CutsceneCast } from './cutsceneCast';
import { castDressOf, castLooksOf, validateCutscene, type CutsceneDef } from './cutscene';
import { RAT_VARIANTS } from '../actors/rat';
import ch5 from '../data/cutscenes/CH5_end.json';

// P7-169: the elder look under a cast name and the haori passing from one cast rat to another (CH5_end_haori).
const world = () => {
  const scene = new THREE.Scene();
  return {
    scene,
    w: {
      addObject: (o: THREE.Object3D) => {
        scene.add(o);
        return () => o.removeFromParent();
      },
      spawnHuman: () => () => undefined,
      actHuman: () => false,
    },
  };
};

describe('CutsceneCast pass and look (P7-169)', () => {
  it('places a cast name with another look and passes the haori across in an arc', () => {
    const { scene, w } = world();
    const cast = new CutsceneCast(() => w);
    expect(cast.place('tetsu', [0, 0, 0], Math.PI / 2, 'tetsu_elder')).toBe(true);
    expect(cast.place('ginko', [0.4, 0, 0], -Math.PI / 2)).toBe(true);
    const rats = () => (cast.describe() as { rats: Array<{ who: string; look: string; worn: Record<string, string | null> }> }).rats;
    expect(rats().find((r) => r.who === 'tetsu')?.look).toBe('tetsu_elder');
    expect(cast.pass('tetsu', 'ginko', 'body', null, 1)).toBe(true);
    // He is bare at once, his own piece is in the air (one flight object in the scene), she is not dressed yet.
    expect(rats().find((r) => r.who === 'tetsu')?.worn.body).toBeNull();
    expect(rats().find((r) => r.who === 'ginko')?.worn.body).toBeUndefined();
    expect(scene.getObjectByName('cast_pass_body')).toBeTruthy();
    const ys: number[] = [];
    const xs: number[] = [];
    for (let i = 0; i < 9; i++) {
      cast.step(0.1);
      const p = (cast.describe() as { passing: Array<{ pos: number[] }> }).passing[0]?.pos;
      if (p) {
        xs.push(p[0] as number);
        ys.push(p[1] as number);
      }
    }
    // It travels from him toward her and rises over the straight line in the middle.
    expect(xs.length).toBeGreaterThan(5);
    expect(xs.at(-1) as number).toBeGreaterThan(xs[0] as number);
    expect(Math.max(...ys)).toBeGreaterThan((ys[0] as number) + 0.02);
    for (let i = 0; i < 4; i++) cast.step(0.1);
    expect((cast.describe() as { passing: unknown[] }).passing).toHaveLength(0);
    // It lands on her as the same piece (nothing new meshed): `haori` on her body socket.
    expect(rats().find((r) => r.who === 'ginko')?.worn.body).toBe('haori');
    expect(scene.getObjectByName('cast_pass_body')).toBeUndefined();
    expect(scene.getObjectByName('cosmetic:haori')?.parent).toBeTruthy();
    cast.clear();
  });

  it('with her own cut named, she wears that on landing', () => {
    const { w } = world();
    const cast = new CutsceneCast(() => w);
    cast.place('tetsu', [0, 0, 0], 0, 'tetsu_elder');
    cast.place('ginko', [0.4, 0, 0], 0);
    cast.pass('tetsu', 'ginko', 'body', 'haoriGinko', 0.3);
    for (let i = 0; i < 5; i++) cast.step(0.1);
    const rats = (cast.describe() as { rats: Array<{ who: string; worn: Record<string, string | null> }> }).rats;
    expect(rats.find((r) => r.who === 'ginko')?.worn.body).toBe('haoriGinko');
    cast.clear();
  });

  it('a skip passes it at once', () => {
    const { w } = world();
    const cast = new CutsceneCast(() => w);
    cast.place('tetsu', [0, 0, 0], 0, 'tetsu_elder');
    cast.place('ginko', [0.4, 0, 0], 0);
    cast.pass('tetsu', 'ginko', 'body', null, 1.5, true);
    const rats = (cast.describe() as { rats: Array<{ who: string; worn: Record<string, string | null> }> }).rats;
    expect(rats.find((r) => r.who === 'ginko')?.worn.body).toBe('haori');
    expect(rats.find((r) => r.who === 'tetsu')?.worn.body).toBeNull();
    cast.clear();
  });

  it('P7-216: a cut warmed as dress is built on the rat when placed and only shown by the equip', () => {
    const { scene, w } = world();
    const cast = new CutsceneCast(() => w);
    cast.warm([], [{ who: 'ginko', slot: 'body', id: 'haoriGinko' }]);
    cast.place('ginko', [0.4, 0, 0], 0, 'ginko_oyabun');
    const made = scene.getObjectByName('cosmetic:haori_ginko');
    expect(made).toBeTruthy();
    expect(made?.visible).toBe(false);
    expect(cast.equip('ginko', 'body', 'haoriGinko')).toBe(true);
    // The very same object, now shown: nothing new meshed or skinned at the swap.
    expect(scene.getObjectByName('cosmetic:haori_ginko')).toBe(made);
    expect(made?.visible).toBe(true);
    const rats = (cast.describe() as { rats: Array<{ who: string; look: string; worn: Record<string, string | null> }> }).rats;
    expect(rats.find((r) => r.who === 'ginko')?.worn.body).toBe('haoriGinko');
    expect(rats.find((r) => r.who === 'ginko')?.look).toBe('ginko_oyabun');
    cast.clear();
  });

  it('CH5_end is valid, warms the elder look and passes the haori in its own shot', () => {
    const def = ch5 as unknown as CutsceneDef;
    expect(validateCutscene(def)).toEqual([]);
    expect(castLooksOf(def)).toEqual(['tetsu_elder', 'ginko_oyabun']);
    expect('tetsu_elder' in RAT_VARIANTS).toBe(true);
    // P7-216: every Ginko row draws the oyabun look (one rat all through), and her cut is made ahead (`dress`).
    for (const s of def.shots) for (const a of s.actors ?? []) if (a.who === 'ginko' && a.do === 'place') expect(a.look, s.id).toBe('ginko_oyabun');
    expect(castDressOf(def)).toEqual([{ who: 'ginko', slot: 'body', id: 'haoriGinko' }]);
    const shot = def.shots.find((s) => s.id === 'CH5_end_haori');
    expect(shot?.actors?.some((a) => a.do === 'pass' && a.who === 'tetsu' && a.to === 'ginko' && a.slot === 'body')).toBe(true);
    // Her own cut goes on at the cut to s5 (a new mesh and skin, ~0.3 s of work, kept off the middle of a shot).
    const s5 = def.shots.find((s) => s.id === 'CH5_end_s5');
    expect(s5?.actors?.some((a) => a.do === 'equip' && a.who === 'ginko' && a.cosmetic === 'haoriGinko' && !a.t)).toBe(true);
    expect(def.shots.map((s) => s.id).indexOf('CH5_end_haori')).toBe(def.shots.map((s) => s.id).indexOf('CH5_end_s5') - 1);
  });
});
