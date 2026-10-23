import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from './quality';
import {
  allocateMotes,
  budgetScale,
  frameRise,
  VOLUME_FRAME,
  chordThrough,
  densityAt,
  MOTE_SLOTS,
  MOTES_PER_PRESET,
  motesFor,
  motesPerSlot,
  updateVolumes,
  validateVolume,
  volumeBasis,
  VolumeEffect,
  volumeFrameInfo,
  VolumeSet,
  VOLUME_MAX_ACTIVE,
  VOLUME_STRENGTH_MAX,
  type LightVolume,
  type VolumeFrame,
} from './volumes';

const box: LightVolume = { id: 'b', shape: 'box', from: [0, 2, 0], dir: [0, -1, 0], length: 2, half: [0.5, 0.25], side: [1, 0, 0], up: [0, 0, 1], color: 0xffffff, strength: 0.3 };
const cone: LightVolume = { id: 'c', shape: 'cone', from: [0, 3, 0], dir: [0, -1, 0], length: 3, radius: [0.1, 1], color: 0xffa040, strength: 0.1 };

describe('volumes: per preset caps (TECH "Shafts and motes")', () => {
  it('draws no motes on Low, 48 on Medium and 120 on High (P4-049: fewer); Medium is at most 40 percent of High', () => {
    expect(motesFor('low')).toBe(0);
    expect(motesFor(QUALITY_PRESETS.medium)).toBe(48);
    expect(motesFor(QUALITY_PRESETS.high)).toBe(120);
    expect(MOTES_PER_PRESET.medium / MOTES_PER_PRESET.high).toBeLessThanOrEqual(0.4);
  });

  it('caps what a frame draws per preset (the probe numbers), Low none even with an effect', () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    scene.add(root);
    const set = new VolumeSet(root, [box, cone], MOTES_PER_PRESET.high);
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.02, 100);
    camera.position.set(0, 0.25, 3);
    camera.lookAt(0, 0.5, 0);
    camera.updateMatrixWorld();
    const effect = new VolumeEffect(null);
    const frame = (level: 'low' | 'medium' | 'high', pin: boolean | null = null): VolumeFrame => ({
      dt: 1 / 60,
      time: 1,
      quality: QUALITY_PRESETS[level],
      exposure: 1,
      fogDensity: 0,
      calm: false,
      pin,
      occ: null,
      bufferHeight: 720,
    });
    try {
      updateVolumes(scene, camera, effect, frame('high'));
      expect(volumeFrameInfo.motesDrawn).toBe(120);
      expect(effect.count).toBe(2);
      expect(volumeFrameInfo.drawCalls).toBe(1);
      updateVolumes(scene, camera, effect, frame('medium'));
      expect(volumeFrameInfo.motesDrawn).toBe(48);
      expect(set.points?.geometry.drawRange.count).toBe(48);
      updateVolumes(scene, camera, effect, frame('low'));
      expect(volumeFrameInfo.motesDrawn).toBe(0);
      expect(set.points?.visible).toBe(false);
      // No post stack (Low) means no effect: nothing at all, whatever the preset says.
      updateVolumes(scene, camera, null, frame('high'));
      expect(volumeFrameInfo.motesDrawn).toBe(0);
      expect(volumeFrameInfo.active).toBe(0);
      // The debug pin (the same page A/B) holds both off.
      updateVolumes(scene, camera, effect, frame('high', false));
      expect(effect.count).toBe(0);
      expect(set.points?.visible).toBe(false);
    } finally {
      set.dispose();
      effect.dispose();
    }
    expect(root.children.length).toBe(0);
  });

  it('never adds a light: a volume set is render only (the light gem samples lights)', () => {
    const root = new THREE.Group();
    const lamp = new THREE.PointLight(0xffffff, 2, 3);
    root.add(lamp);
    const count = (): number => {
      let n = 0;
      root.traverse((o) => {
        if ((o as THREE.Light).isLight) n++;
      });
      return n;
    };
    const before = count();
    const set = new VolumeSet(root, [{ ...cone, light: lamp, lightBase: 2 }], 300);
    expect(count()).toBe(before);
    expect(lamp.intensity).toBe(2);
    set.dispose();
  });
});

describe('volumes: motes', () => {
  it('spreads the motes over the nearest volumes the same way for any prefix (Medium is the first 120 of High)', () => {
    const high = allocateMotes(300);
    const med = allocateMotes(120);
    expect(high.length).toBe(300);
    expect(high.slice(0, 120)).toEqual(med);
    const per = motesPerSlot(120);
    expect(per.length).toBe(MOTE_SLOTS);
    expect(per.reduce((a, b) => a + b, 0)).toBe(120);
    expect(per[0]).toBe(60);
    for (const m of high) {
      // P4-049: gathered in the beam's core (none in the fringe where the haze is too faint to light a speck).
      expect(Math.hypot(m.local[0], m.local[2])).toBeLessThanOrEqual(0.62 + 1e-9);
      expect(m.local[1]).toBeGreaterThanOrEqual(0);
      expect(m.local[1]).toBeLessThanOrEqual(1);
    }
  });
});

describe('volumes: shapes', () => {
  it('a box is cut by a ray down its axis along its whole length, and missed beside it', () => {
    const inv = volumeBasis(box).invert();
    const c = chordThrough(box, inv, new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, -1, 0));
    expect(c).not.toBeNull();
    expect((c as [number, number])[0]).toBeCloseTo(3, 5);
    expect((c as [number, number])[1]).toBeCloseTo(5, 5);
    expect(chordThrough(box, inv, new THREE.Vector3(0.6, 5, 0), new THREE.Vector3(0, -1, 0))).toBeNull();
    // Across it: the full width (2 x half[0]).
    const across = chordThrough(box, inv, new THREE.Vector3(-3, 1, 0), new THREE.Vector3(1, 0, 0)) as [number, number];
    expect(across[1] - across[0]).toBeCloseTo(1, 5);
  });

  it('a cone is as wide as its radius at each height and missed outside it', () => {
    const inv = volumeBasis(cone).invert();
    // At the far end (y 0): diameter 2.
    const end = chordThrough(cone, inv, new THREE.Vector3(-5, 0.0001, 0), new THREE.Vector3(1, 0, 0)) as [number, number];
    expect(end[1] - end[0]).toBeCloseTo(2, 2);
    // Half way down (y 1.5): radius 0.1 + 0.9 x 0.5 = 0.55.
    const mid = chordThrough(cone, inv, new THREE.Vector3(-5, 1.5, 0), new THREE.Vector3(1, 0, 0)) as [number, number];
    expect(mid[1] - mid[0]).toBeCloseTo(1.1, 3);
    expect(chordThrough(cone, inv, new THREE.Vector3(-5, 1.5, 0.6), new THREE.Vector3(1, 0, 0))).toBeNull();
    // From inside: the span starts behind the origin.
    const inside = chordThrough(cone, inv, new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(1, 0, 0)) as [number, number];
    expect(inside[0]).toBeLessThan(0);
    expect(inside[1]).toBeCloseTo(0.55, 3);
  });

  it('a slanted shaft keeps its aperture in the wall plane (the window case)', () => {
    const win: LightVolume = { id: 'w', shape: 'box', from: [0, 1.7, -2], dir: [0, -0.62, 1], length: 3, half: [0.4, 0.5], side: [1, 0, 0], up: [0, 1, 0], color: 0x8fb8ff, strength: 0.4 };
    const m = volumeBasis(win);
    const corner = new THREE.Vector3(1, 0, 1).applyMatrix4(m);
    expect(corner.z).toBeCloseTo(-2, 6);
    expect(corner.y).toBeCloseTo(2.2, 6);
    const far = new THREE.Vector3(0, 1, 0).applyMatrix4(m);
    expect(far.distanceTo(new THREE.Vector3(...win.from))).toBeCloseTo(3, 6);
  });

  it('has a soft density: zero at the sides and both ends, highest inside near the source end', () => {
    const p = (x: number, y: number, z: number): number => densityAt(cone, new THREE.Vector3(x, y, z));
    expect(p(0, 0, 0)).toBe(0);
    expect(p(0, 1, 0)).toBe(0);
    const r = 0.1 / 1 + (1 - 0.1) * 0.5;
    expect(p(r, 0.5, 0)).toBeCloseTo(0, 6);
    expect(p(0, 0.5, 0)).toBeGreaterThan(0.4);
    expect(p(r * 0.5, 0.5, 0)).toBeLessThan(p(0, 0.5, 0));
    expect(densityAt(box, new THREE.Vector3(1, 0.5, 0))).toBe(0);
    expect(densityAt(box, new THREE.Vector3(0, 0.5, 0))).toBeGreaterThan(0.4);
  });
});

describe('volumes: frame budget (rubric 11, the 0.03 mean cap)', () => {
  it('scales a whole frame wash down to the budget and leaves a narrow shaft alone', () => {
    const n = VOLUME_FRAME.grid[0] * VOLUME_FRAME.grid[1];
    // A camera inside a lamp cone: every ray gets 0.05.
    const wash = new Float32Array(n).fill(0.05);
    expect(frameRise(wash)).toBeGreaterThan(VOLUME_FRAME.budget);
    const s = budgetScale(wash);
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThan(1);
    expect(frameRise(wash, s)).toBeLessThanOrEqual(VOLUME_FRAME.budget + 1e-6);
    expect(frameRise(wash, s)).toBeGreaterThan(VOLUME_FRAME.budget * 0.98);
    // A bright shaft over a tenth of the frame: within budget, untouched.
    const shaft = new Float32Array(n);
    for (let i = 0; i < n / 10; i++) shaft[i] = 0.12;
    expect(budgetScale(shaft)).toBe(1);
    // The estimate grows with the scale (the bisection needs it).
    expect(frameRise(wash, 0.5)).toBeLessThan(frameRise(wash, 1));
    expect(frameRise(new Float32Array(n))).toBe(0);
  });
});

describe('volumes: data', () => {
  it('rejects broken data', () => {
    expect(validateVolume(box)).toEqual([]);
    expect(validateVolume(cone)).toEqual([]);
    expect(validateVolume({ ...box, strength: VOLUME_STRENGTH_MAX + 0.1 })).not.toEqual([]);
    expect(validateVolume({ ...cone, radius: [1, 0.5] })).not.toEqual([]);
    expect(validateVolume({ ...box, dir: [0, 0, 0] })).not.toEqual([]);
    expect(validateVolume({ ...box, fade: [0.7, 0.5] })).not.toEqual([]);
    expect(VOLUME_MAX_ACTIVE).toBeLessThanOrEqual(8);
  });
});
