import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RatAnimator } from './animator';
import { makeChain, makeSunglasses } from './cosmetics';
import { neutralPose, solveGait } from './gait';
import { IDLE_LIFE } from './idleMotion';
import { RAT_VARIANT_IDS, RAT_VARIANTS, resolveRatParams } from './params';
import { RatModel, SOCKET_NAMES } from './ratModel';

describe('RatModel', () => {
  it('builds every variant as one skinned mesh with valid skin data', () => {
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const g = m.mesh.geometry;
      const pos = g.getAttribute('position');
      const si = g.getAttribute('skinIndex');
      const sw = g.getAttribute('skinWeight');
      expect(si.count).toBe(pos.count);
      const bones = m.mesh.skeleton.bones.length;
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(si.getX(i)).toBeLessThan(bones);
        expect(sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i)).toBeCloseTo(1, 4);
      }
      // Two material groups (fur, eyes) keep the rat at two draw calls.
      expect(g.groups.length).toBe(2);
      m.dispose();
    }
  });

  it('is smooth shaded: shared vertices and neighbouring normals that barely turn (no facets)', () => {
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const g = m.mesh.geometry;
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      const index = g.getIndex();
      expect(index).not.toBeNull();
      const tris = (index?.count ?? 0) / 3;
      // A closed smooth mesh has about half as many vertices as triangles; a flat shaded one has three per triangle.
      expect(pos.count).toBeLessThan(tris * 0.7);
      // Enough triangles that curves are round: the old low poly rat had a few thousand at most.
      expect(tris).toBeGreaterThan(8000);
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const angles: number[] = [];
      for (let t = 0; t < tris; t++) {
        for (const [i, j] of [[0, 1], [1, 2]] as const) {
          const p = index?.getX(t * 3 + i) ?? 0;
          const q = index?.getX(t * 3 + j) ?? 0;
          a.fromBufferAttribute(nor, p);
          b.fromBufferAttribute(nor, q);
          angles.push(Math.acos(Math.min(1, Math.max(-1, a.dot(b)))));
        }
      }
      angles.sort((x, y) => x - y);
      const at = (q: number): number => ((angles[Math.floor(angles.length * q)] ?? 0) * 180) / Math.PI;
      // Round forms: 95 percent of edges turn the normal by under 28 degrees and 99 percent by under 50 (ear rims, toe
      // tips and tube ends are the tight curves). A faceted model turns 40 degrees or more on most edges.
      expect(at(0.95)).toBeLessThan(28);
      expect(at(0.99)).toBeLessThan(50);
      m.dispose();
    }
  });

  it('is about 0.2 m from nose to tail base at scale 1', () => {
    const m = new RatModel('haru');
    m.rig.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const pos = m.mesh.geometry.getAttribute('position');
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (v.z > -0.09) box.expandByPoint(v);
    }
    const len = box.max.z - box.min.z;
    expect(len).toBeGreaterThan(0.18);
    expect(len).toBeLessThan(0.26);
    expect(box.max.y).toBeLessThan(0.115);
    m.dispose();
  });

  it('variants differ by params: size, ears, colors', () => {
    expect(RAT_VARIANTS.gonzo.scale).toBeGreaterThan(RAT_VARIANTS.haru.scale * 1.3);
    expect(RAT_VARIANTS.kobu.scale).toBeLessThan(0.7);
    expect(RAT_VARIANTS.kobu.earSize).toBeGreaterThan(RAT_VARIANTS.haru.earSize);
    expect(RAT_VARIANTS.tetsu.earDamage).toBeGreaterThan(0.4);
    expect(resolveRatParams({ scale: 2 }).scale).toBe(2);
    const big = new RatModel('gonzo');
    const small = new RatModel('kobu');
    expect(big.rig.scale.x).toBeGreaterThan(small.rig.scale.x * 2);
    big.dispose();
    small.dispose();
  });

  it('P7-393: a lowered head turns Gonzo\'s neck socket (his chain) with the neck; every other rat keeps it on the chest', () => {
    const neckDrop = (id: 'gonzo' | 'haru'): { tilt: number; neck0: number; follow: number } => {
      const m = new RatModel(id);
      const pose = neutralPose();
      solveGait('idle', 0, 0, pose);
      m.applyPose(pose);
      m.object.updateMatrixWorld(true);
      const up = m.sockets.neck.getWorldQuaternion(new THREE.Quaternion());
      pose.headPitch = 0.6; // nose down 34 degrees
      m.applyPose(pose);
      m.object.updateMatrixWorld(true);
      const down = m.sockets.neck.getWorldQuaternion(new THREE.Quaternion());
      const n0 = m.object.getObjectByName('neck0') as THREE.Bone;
      const r = { tilt: up.angleTo(down), neck0: n0.quaternion.angleTo(new THREE.Quaternion()), follow: m.neckFollow };
      m.dispose();
      return r;
    };
    const g = neckDrop('gonzo');
    const h = neckDrop('haru');
    expect(g.follow).toBe(0.6);
    expect(h.follow).toBe(0);
    expect(h.tilt).toBeCloseTo(0, 6);
    // Gonzo's chain turns with the lowered neck by its share of neck0's turn.
    expect(g.neck0).toBeGreaterThan(0.05);
    expect(g.tilt).toBeGreaterThan(g.neck0 * 0.5);
    expect(g.tilt).toBeLessThan(g.neck0 * 0.7);
  });

  it('attaches cosmetics to sockets that follow their bones', () => {
    const m = new RatModel('haru');
    m.setCosmetic('eyes', makeSunglasses());
    m.setCosmetic('neck', makeChain());
    expect(m.cosmeticIn('eyes')).toBeDefined();
    expect(m.sockets.eyes.children.length).toBe(1);
    for (const s of SOCKET_NAMES) expect(m.sockets[s]).toBeDefined();
    const before = m.socketWorld('eyes').clone();
    const pose = neutralPose();
    solveGait('idle', 0, 0, pose);
    pose.headPitch = 0.6; // nose down 34 degrees
    m.applyPose(pose);
    const after = m.socketWorld('eyes');
    expect(after.distanceTo(before)).toBeGreaterThan(0.01);
    // The neck socket sits on the chest and stays between the head and the hips.
    const neck = m.socketWorld('neck');
    expect(neck.z).toBeGreaterThan(0.02);
    expect(neck.z).toBeLessThan(0.09);
    m.setCosmetic('eyes', null);
    expect(m.sockets.eyes.children.length).toBe(0);
    m.dispose();
  });

  it('keeps tail bones finite and the tail lagging when the rat is moved', () => {
    const m = new RatModel('haru');
    const a = new RatAnimator(m);
    const scene = new THREE.Scene();
    scene.add(m.object);
    let lagMax = 0;
    for (let i = 0; i < 90; i++) {
      m.object.position.x += (1.8 / 60) * Math.cos(i * 0.1);
      m.object.position.z += 1.8 / 60;
      m.object.rotation.y = Math.sin(i * 0.12) * 0.6;
      m.object.updateMatrixWorld(true);
      a.update(1 / 60, { speed: 1.8, sprint: true });
      lagMax = Math.max(lagMax, m.tailLag());
      for (const name of m.skeletonDef.tail) {
        const q = m.bone(name).quaternion;
        expect(Number.isFinite(q.x + q.y + q.z + q.w)).toBe(true);
      }
    }
    expect(lagMax).toBeGreaterThan(0.01);
    // Segment lengths are preserved in world units.
    const seg = m.tail.segLen[0] ?? 0;
    for (let i = 0; i < m.tail.n - 1; i++) {
      const p = m.tail.point(i);
      const q = m.tail.point(i + 1);
      expect(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)).toBeCloseTo(seg, 5);
    }
    m.dispose();
  });
});

describe('RatAnimator', () => {
  it('advances the gait phase with distance and switches state by speed', () => {
    const m = new RatModel('haru');
    const a = new RatAnimator(m);
    a.update(1 / 60, { speed: 0 });
    expect(a.state).toBe('idle');
    const p0 = a.phase;
    for (let i = 0; i < 30; i++) a.update(1 / 60, { speed: 0.9 });
    expect(a.state).toBe('walk');
    const walked = a.phase - p0;
    const b = new RatAnimator(new RatModel('haru'));
    for (let i = 0; i < 30; i++) b.update(1 / 60, { speed: 1.8, sprint: true });
    expect(b.state).toBe('run');
    expect(walked).toBeGreaterThan(0);
    a.update(1 / 60, { speed: 0, forced: 'gnaw' });
    expect(a.state).toBe('gnaw');
    m.dispose();
  });
});

describe('RatModel fade and run gait', () => {
  it('fades fur, eyes and cosmetics together and restores them exactly', () => {
    const m = new RatModel('haru');
    m.setCosmetic('eyes', makeSunglasses());
    const mats: THREE.Material[] = [];
    m.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mats.push(...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]));
    });
    // Fur, eyes and the sunglasses (one merged mesh since P2-154).
    expect(mats.length).toBeGreaterThanOrEqual(3);
    m.setFade(0.4);
    for (const mat of mats) expect(mat.opacity).toBeCloseTo(0.4, 5);
    expect(m.fadeValue).toBeCloseTo(0.4, 5);
    m.setFade(1);
    for (const mat of mats) {
      expect(mat.opacity).toBe(1);
      expect(mat.transparent).toBe(false);
    }
    m.dispose();
  });

  it('only asks three to rebuild the shader when the rat crosses solid and see-through, never while fading', () => {
    const m = new RatModel('haru');
    const fur = (Array.isArray(m.mesh.material) ? m.mesh.material : [m.mesh.material])[0] as THREE.Material;
    const v0 = fur.version;
    m.setFade(0.8); // solid to see-through: one rebuild (without needsUpdate three keeps the opaque shader and ignores opacity)
    expect(fur.version).toBe(v0 + 1);
    for (const a of [0.7, 0.5, 0.3, 0.9, 0.2]) m.setFade(a);
    expect(fur.version).toBe(v0 + 1);
    m.setFade(1);
    expect(fur.version).toBe(v0 + 2);
    m.dispose();
  });

  it('the gallop arches and extends the whole back every stride (P2-055) and swings the legs far more than the walk', () => {
    let hi = -9;
    let lo = 9;
    for (let i = 0; i < 64; i++) {
      const f = solveGait('run', (i / 64) * Math.PI * 2, 0).spineFlex;
      hi = Math.max(hi, f);
      lo = Math.min(lo, f);
    }
    const deg = 180 / Math.PI;
    expect(hi * deg).toBeGreaterThanOrEqual(35);
    expect(-lo * deg).toBeGreaterThanOrEqual(10);
    expect((hi - lo) * deg).toBeGreaterThanOrEqual(45);
    // Front paws swing from behind the shoulder to well in front of it (the posed legs under the IK, for blends).
    const gather = solveGait('run', 0, 0);
    const extend = solveGait('run', Math.PI, 0);
    expect(gather.flUp - extend.flUp).toBeGreaterThan(2.2);
    const w0 = solveGait('walk', 0, 0);
    const w1 = solveGait('walk', Math.PI, 0);
    expect(Math.abs(gather.spineFlex - extend.spineFlex)).toBeGreaterThan(8 * Math.abs(w0.chestPitch - w1.chestPitch));
  });

  it('swings the tail out of a hard turn and keeps it whipping loose', () => {
    const m = new RatModel('haru');
    const a = new RatAnimator(m);
    for (let i = 0; i < 40; i++) a.update(1 / 60, { speed: 1.8, sprint: true, turn: 0 });
    let maxLag = 0;
    for (let i = 0; i < 40; i++) {
      m.object.rotation.y += (4 / 60) * 1;
      a.update(1 / 60, { speed: 1.8, sprint: true, turn: 4 });
      maxLag = Math.max(maxLag, m.tailLag());
    }
    expect(maxLag).toBeGreaterThan(0.03);
    m.dispose();
  });
});

describe('P7-260 the idle breath', () => {
  it('moves the back and the flanks, not the head: the skull stays within 1 mm and keeps its pitch under a look at', () => {
    const L = IDLE_LIFE as unknown as { first: readonly number[]; gap: readonly number[]; settle: { pitch: number; yaw: number; roll: number } };
    const keep = { first: L.first, gap: L.gap, settle: { ...L.settle } };
    // The breath alone: no beats, no head settle.
    L.first = [999, 999];
    L.gap = [999, 999];
    Object.assign(L.settle, { pitch: 0, yaw: 0, roll: 0 });
    try {
      const m = new RatModel('haru');
      const a = new RatAnimator(m);
      new THREE.Scene().add(m.object);
      const target = new THREE.Vector3(0, 0.06, 0.35);
      const v = new THREE.Vector3();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const skull: number[] = [];
      const back: number[] = [];
      const hips: number[] = [];
      const pitch: number[] = [];
      const flank: number[] = [];
      for (let i = 0; i < 60 * 6; i++) {
        a.look.target = target;
        a.update(1 / 60, { speed: 0, shot: true });
        m.object.updateMatrixWorld(true);
        if (i < 60) continue;
        skull.push(m.bone('skull').getWorldPosition(v).y);
        back.push(m.bone('spine1').getWorldPosition(v).y);
        hips.push(m.bone('hips').getWorldPosition(v).y);
        e.setFromQuaternion(m.bone('skull').getWorldQuaternion(q), 'YXZ');
        pitch.push(e.x);
        flank.push(m.breath);
      }
      const range = (x: number[]): number => Math.max(...x) - Math.min(...x);
      // The middle of the back rises over its two ends; the flanks swell over 2 mm; the head holds still.
      expect(range(back)).toBeGreaterThan(0.0018);
      expect(range(back) - (range(hips) + range(skull)) / 2).toBeGreaterThan(0.0008);
      expect(range(flank)).toBeGreaterThan(0.002);
      expect(range(skull)).toBeLessThan(0.001);
      expect((range(pitch) * 180) / Math.PI).toBeLessThan(0.2);
      m.dispose();
    } finally {
      L.first = keep.first;
      L.gap = keep.gap;
      Object.assign(L.settle, keep.settle);
    }
  });
});
