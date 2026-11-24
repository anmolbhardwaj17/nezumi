import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_CARDS, ReflectionCards, collectCardSources, facingOf, meshIslands, mirrorSpan, puddlesUnder, textureAverage } from './reflectionCards';
import type { Practical } from './materials';

/** P2B-009: the Medium reflection cards (which emitters, where their mirror lies, one draw call). */

function emissive(color = 0xff2a1a, k = 2): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ emissive: color, emissiveIntensity: k });
}

describe('card sources', () => {
  it('a sign plane faces its normal; a lantern is omni; tiny and dim emitters are left out', () => {
    const root = new THREE.Group();
    const signMat = emissive(0x2ee6d6, 3);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), signMat);
    sign.position.set(2, 2, -1);
    sign.rotation.y = Math.PI; // faces -z
    const lanternMat = emissive(0xff5a2a, 1.1);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), lanternMat);
    lantern.position.set(0, 2.1, 0);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 4), lanternMat);
    bead.position.set(3, 1, 0);
    const dimMat = emissive(0x101010, 0.2);
    const dim = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dimMat);
    root.add(sign, lantern, bead, dim);
    const practicals: Practical[] = [
      { material: signMat, emissiveBase: 3 },
      { material: lanternMat, emissiveBase: 1.1 },
      { material: dimMat, emissiveBase: 0.2 },
    ];
    const s = collectCardSources(root, practicals);
    expect(s.length).toBe(2);
    const sg = s.find((x) => x.center.x > 1)!;
    expect(sg.facing).not.toBeNull();
    expect(sg.facing!.z).toBeCloseTo(-1, 3);
    expect(sg.center.y).toBeCloseTo(2, 3);
    const ln = s.find((x) => x.center.x < 1)!;
    expect(ln.facing).toBeNull();
    // The level follows the practical: half the base strength is level 0.5; hidden is 0.
    lanternMat.emissiveIntensity = 0.55;
    expect(ln.level()).toBeCloseTo(0.5, 6);
    lantern.visible = false;
    expect(ln.level()).toBe(0);
  });

  it('each instance of an instanced emitter and each island of a merged one is its own card', () => {
    const root = new THREE.Group();
    const mat = emissive();
    const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), mat, 3);
    for (let i = 0; i < 3; i++) inst.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 1.5, 2, 0));
    const a = new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(10, 2, 0);
    const b = new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(14, 2, 0);
    const merged = new THREE.Mesh(mergeTwo(a, b), mat);
    root.add(inst, merged);
    const s = collectCardSources(root, [{ material: mat, emissiveBase: 2 }]);
    expect(s.length).toBe(5);
    const xs = s.map((x) => Math.round(x.center.x * 10) / 10).sort((p, q) => p - q);
    expect(xs).toEqual([0, 1.5, 3, 10, 14]);
    expect(meshIslands(merged.geometry, merged.matrixWorld).length).toBe(2);
  });

  it('explicit cards follow their practical light; never more than the shader holds', () => {
    const light = new THREE.PointLight(0xffa04a, 14);
    const s = collectCardSources(new THREE.Group(), [], [{ center: [1, 2.4, -1], half: [0.03, 0.03, 0.03], color: 0xffa04a, intensity: 3, practical: { light, lightBase: 14 } }]);
    expect(s.length).toBe(1);
    light.intensity = 7;
    expect(s[0]!.level()).toBeCloseTo(0.5, 6);
    const many = Array.from({ length: MAX_CARDS + 10 }, (_, i) => ({ center: [i, 2, 0] as [number, number, number], half: [0.1, 0.1, 0.1] as [number, number, number], color: 0xffffff, intensity: 1 }));
    expect(collectCardSources(new THREE.Group(), [], many).length).toBe(MAX_CARDS);
  });

  it('facing needs a clear horizontal mean normal', () => {
    expect(facingOf(new THREE.Vector3(0, 0, 0))).toBeNull();
    expect(facingOf(new THREE.Vector3(0.1, 0.9, 0))).toBeNull();
    expect(facingOf(new THREE.Vector3(0.8, 0, 0))!.x).toBeCloseTo(1, 6);
  });

  it('averages a data texture in linear colour', () => {
    const t = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255]), 2, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    const c = textureAverage(t)!;
    expect(c.r).toBeCloseTo(1, 3);
    expect(c.g).toBe(0);
    expect(textureAverage(new THREE.Texture())).toBeNull(); // not decoded yet: resolved later
  });
});

describe('card colours read ahead (P7-150)', () => {
  it('resolveAhead reads one texture a frame in the background, a shared texture once, before the first update', () => {
    const tex = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255]), 2, 1);
    let reads = 0;
    const img = tex.image as { data: Uint8Array };
    const data = img.data;
    Object.defineProperty(img, 'data', { get: () => (reads++, data) });
    const late = new THREE.Texture(); // not decoded yet
    const root = new THREE.Group();
    const mats = [0, 1, 2].map((i) => {
      const m = emissive(0xffffff, 2);
      m.emissiveMap = i < 2 ? tex : late;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), m);
      mesh.position.set(i * 2, 1.5, 0);
      root.add(mesh);
      return m;
    });
    const src = collectCardSources(root, mats.map((m) => ({ material: m, emissiveBase: 2 })));
    expect(src.length).toBe(3);
    const cards = new ReflectionCards(src, []);
    const queue: FrameRequestCallback[] = [];
    const g = globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number };
    const had = g.requestAnimationFrame;
    g.requestAnimationFrame = (cb) => queue.push(cb);
    try {
      cards.resolveAhead();
      for (let f = 0; f < 4 && queue.length > 0; f++) queue.splice(0).forEach((cb) => cb(0));
      const col = (cards.mesh.geometry.getAttribute('iColor') as THREE.BufferAttribute).array;
      const at = src.findIndex((x) => x.center.x < 1);
      expect(col[at * 3 + 1]).toBe(0); // red texture: green gone
      const readsAfter = reads;
      expect(readsAfter).toBeGreaterThan(0);
      // The texture decodes later: the loop is still running and reads it; the shared texture is never read again.
      late.image = { data: new Uint8Array([0, 0, 255, 255]), width: 1, height: 1 };
      for (let f = 0; f < 4 && queue.length > 0; f++) queue.splice(0).forEach((cb) => cb(0));
      expect(queue.length).toBe(0); // all read: the loop stopped
      expect(reads).toBe(readsAfter);
      const lt = src.findIndex((x) => x.center.x > 3);
      expect(col[lt * 3]).toBe(0);
    } finally {
      if (had) g.requestAnimationFrame = had;
      else delete g.requestAnimationFrame;
      cards.dispose();
    }
  });
});

describe('mirror geometry', () => {
  it('a point h over the floor mirrors at D x c / (c + h) for an eye c up: tall things mirror close to the camera', () => {
    // A sign 2.0 to 2.6 m up, 5 m away, eye 0.2 m up: its mirror lies 0.37 to 0.45 m in front of the camera.
    const sp = mirrorSpan(5, 0, 0.2, 2.0, 2.6, 0);
    expect(sp.near).toBeCloseTo((5 * 0.2) / 2.8, 6);
    expect(sp.far).toBeCloseTo((5 * 0.2) / 2.2, 6);
    // A vending display down to 0.3 m mirrors from 0.32 m to 1.2 m.
    const vm = mirrorSpan(3, 0, 0.2, 0.3, 1.7, 0);
    expect(vm.far).toBeCloseTo(1.2, 6);
    // Something touching the floor mirrors up to its own foot.
    expect(mirrorSpan(3, 0.2, 0.2, 0, 1, 0).far).toBeCloseTo(3.35, 6);
  });
});

describe('the card set', () => {
  it('is one draw call, takes the region puddles and hides with nothing wet', () => {
    const root = new THREE.Group();
    const puddle = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    puddle.userData['puddleSpots'] = [{ x: 1, z: 1, rx: 0.3, rz: 0.2 }];
    root.add(puddle);
    const src = collectCardSources(new THREE.Group(), [], [{ center: [0, 1, 0], half: [0.1, 0.1, 0.1], color: 0xffffff, intensity: 2 }]);
    const cards = new ReflectionCards(src, puddlesUnder(root));
    root.add(cards.mesh);
    expect((cards.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(1);
    const cam = new THREE.Vector3(3, 0.2, 3);
    cards.update(cam, 1 / 60, 0, 0, 1, null);
    expect(cards.mesh.visible).toBe(false); // dry floor, dry puddles
    cards.update(cam, 1 / 60, 0, 1, 1, null);
    expect(cards.mesh.visible).toBe(true); // the puddle is wet
    expect(cards.stats()).toMatchObject({ cards: 1, puddles: 1, visible: 1, drawCalls: 1 });
    cards.update(cam, 1 / 60, 1, 1, 0, null);
    expect(cards.mesh.visible).toBe(false); // not on this preset
    // Blocked from the camera (a wall in the way): the card is not mirrored.
    cards.update(new THREE.Vector3(9, 0.2, 9), 1 / 60, 1, 1, 1, () => 0.5);
    expect(cards.stats().visible).toBe(0);
    cards.dispose();
  });
});

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const ai = a.toNonIndexed();
  const bi = b.toNonIndexed();
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) {
    const pa = ai.getAttribute(name).array as Float32Array;
    const pb = bi.getAttribute(name).array as Float32Array;
    const out = new Float32Array(pa.length + pb.length);
    out.set(pa, 0);
    out.set(pb, pa.length);
    g.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  return g;
}
