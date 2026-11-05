import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RatModel } from '../actors/rat/ratModel';
import { CLIPS } from '../actors/rat/clips/library';
import { bindClip, sampleClip } from '../actors/rat/clips/pose';
import { BonePose, gaitToBones } from '../actors/rat/clips/rig';
import { solveGait } from '../actors/rat/gait';
import type { GnawKind } from './gnaw';
import { GNAW_BITE_IN, GNAW_MID_FROM, GNAW_MOUTH, GNAW_PROMPTS, GNAW_SET_IDS, GNAW_SETS, GNAW_STAGE_AT, gnawClipName, gnawHeight, gnawPrompt, gnawSetOf, gnawStage, gnawStand, gnawWord, type GnawHeight } from './gnawSets';

const KINDS: readonly GnawKind[] = ['rope', 'string', 'wire', 'plastic', 'wood', 'bag', 'paper', 'cardboard'];
const HEIGHTS: readonly GnawHeight[] = ['low', 'mid'];

describe('the chew sets (P6-051)', () => {
  it('every material is in exactly one set, and the sets match the brief', () => {
    for (const k of KINDS) expect(GNAW_SET_IDS.filter((id) => GNAW_SETS[id].kinds.includes(k))).toHaveLength(1);
    expect(['rope', 'string'].map((k) => gnawSetOf(k as GnawKind).id)).toEqual(['fibre', 'fibre']);
    expect(['wire', 'plastic'].map((k) => gnawSetOf(k as GnawKind).id)).toEqual(['hard', 'hard']);
    expect(['wood', 'cardboard', 'paper', 'bag'].map((k) => gnawSetOf(k as GnawKind).id)).toEqual(['chip', 'chip', 'chip', 'chip']);
  });

  it('each set has its own rhythm, sound and particles, and hard bites are the shortest', () => {
    const list = GNAW_SET_IDS.map((id) => GNAW_SETS[id]);
    expect(new Set(list.map((s) => s.sfx)).size).toBe(3);
    expect(new Set(list.map((s) => s.fx)).size).toBe(3);
    expect(new Set(list.map((s) => s.biteEvery)).size).toBe(3);
    expect(GNAW_SETS.hard.biteEvery).toBeLessThan(Math.min(GNAW_SETS.fibre.biteEvery, GNAW_SETS.chip.biteEvery));
    // A wire is taken side on: the body stands off the line.
    expect(Math.abs(GNAW_SETS.hard.bodyTurn)).toBeGreaterThan(0.2);
    expect(GNAW_SETS.fibre.bodyTurn).toBe(0);
  });

  it('every set has a looping clip at both heights, a whole number of bites long', () => {
    for (const id of GNAW_SET_IDS)
      for (const h of HEIGHTS) {
        const c = CLIPS[gnawClipName(id, h)];
        expect(c.end).toBe('loop');
        const dur = c.keys.at(-1)?.t ?? 0;
        const bites = dur / GNAW_SETS[id].biteEvery;
        expect(Math.abs(bites - Math.round(bites))).toBeLessThan(1e-6);
      }
  });

  it('the mouth table matches where each clip really puts the mouth at the bite (within 4 mm)', () => {
    const m = new RatModel('haru');
    const at = new THREE.Vector3();
    const rows: string[] = [];
    for (const id of GNAW_SET_IDS)
      for (const h of HEIGHTS) {
        const def = CLIPS[gnawClipName(id, h)];
        const c = bindClip(def, m.rigInfo);
        const base = gaitToBones(solveGait('idle', 0, 0), new BonePose(m.rigInfo));
        base.blend(sampleClip(c, 0, new BonePose(m.rigInfo)), { body: 1, head: 1, tail: 1 });
        m.writeBones(base);
        m.socketWorld('mouth', at);
        const w = GNAW_MOUTH[id][h];
        const d = Math.hypot(at.x - w.x, at.y - w.y, at.z - w.z);
        if (d > 0.004) rows.push(`${id} ${h}: mouth ${at.x.toFixed(3)} ${at.y.toFixed(3)} ${at.z.toFixed(3)}, table ${w.x} ${w.y} ${w.z}`);
      }
    m.dispose();
    expect(rows).toEqual([]);
  });

  it('gnawStand puts the table mouth on the bite, whatever the side she comes from, at any scale', () => {
    for (const id of GNAW_SET_IDS)
      for (const yawIn of [0, 1, 2.5, -2]) {
        const bite: [number, number, number] = [1, 0.04, -2];
        const feet: [number, number, number] = [1 - Math.sin(yawIn) * 0.2, 0, -2 - Math.cos(yawIn) * 0.2];
        for (const sc of [1, 1.2]) {
          const st = gnawStand(feet, bite, GNAW_SETS[id], sc);
          const m = GNAW_MOUTH[id][st.height];
          const z = m.z - GNAW_BITE_IN;
          const mx = st.x + (Math.sin(st.yaw) * z + Math.cos(st.yaw) * m.x) * sc;
          const mz = st.z + (Math.cos(st.yaw) * z - Math.sin(st.yaw) * m.x) * sc;
          expect(Math.hypot(mx - bite[0], mz - bite[2])).toBeLessThan(1e-9);
        }
      }
    expect(gnawHeight(GNAW_MID_FROM - 0.001)).toBe('low');
    expect(gnawHeight(GNAW_MID_FROM)).toBe('mid');
  });

  it('the binding weakens in two steps, then through', () => {
    expect([0, GNAW_STAGE_AT[0] - 0.01, GNAW_STAGE_AT[0], GNAW_STAGE_AT[1] - 0.01, GNAW_STAGE_AT[1], 0.999, 1].map(gnawStage)).toEqual([0, 0, 1, 1, 2, 2, 3]);
    expect(gnawWord(GNAW_SETS.fibre, 1)).toBe('Fraying');
    expect(gnawWord(GNAW_SETS.hard, 1)).toBe('Nicked');
    expect(gnawWord(GNAW_SETS.chip, 2)).toBe('Nearly through');
  });
});

describe('chew prompts say what happens (P6-051)', () => {
  it('every material has plain words and none says gnaw', () => {
    for (const k of KINDS) {
      expect(GNAW_PROMPTS[k].length).toBeGreaterThan(5);
      expect(GNAW_PROMPTS[k]).not.toMatch(/gnaw/i);
    }
    expect(GNAW_PROMPTS.rope).toBe('Chew through the rope');
    expect(GNAW_PROMPTS.wire).toBe('Bite the wire');
  });

  it("a gnawable's own words win", () => {
    expect(gnawPrompt({ kind: 'paper', prompt: 'Free Kobu' })).toBe('Free Kobu');
    expect(gnawPrompt({ kind: 'string' })).toBe('Chew through the string');
  });

  it('no prompt carries an em dash', () => {
    for (const k of KINDS) expect(GNAW_PROMPTS[k]).not.toContain('—');
  });
});
