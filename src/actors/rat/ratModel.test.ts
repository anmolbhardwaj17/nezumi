import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RatAnimator } from './animator';
import { makeChain, makeSunglasses } from './cosmetics';
import { neutralPose, solveGait } from './gait';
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
        expect(sw.getX(i) + sw.getY(i)).toBeCloseTo(1, 4);
      }
      // Two material groups (fur, eyes) keep the rat at two draw calls.
      expect(g.groups.length).toBe(2);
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
      for (let t = 0; t < 8; t++) {
        const q = m.bones[`tail${t}` as 'tail0'].quaternion;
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
