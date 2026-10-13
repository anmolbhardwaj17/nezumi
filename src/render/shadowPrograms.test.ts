import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { captureShadowDepth, compileShadowDepth, depthUseKey, type CaptureRenderer, type DepthUse } from './shadowPrograms';

const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });

function fakeRenderer(): CaptureRenderer & { drawn: number } {
  const r = {
    drawn: 0,
    renderBufferDirect(): void {
      r.drawn++;
    },
  };
  return r;
}

describe('captureShadowDepth', () => {
  it('records shadow pass draws (no scene), draws nothing, and gives the renderer back its call', () => {
    const r = fakeRenderer();
    const orig = r.renderBufferDirect;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const into = new Map<string, DepthUse>();
    captureShadowDepth(r, () => {
      depth.side = THREE.BackSide;
      r.renderBufferDirect({}, null, mesh.geometry, depth, mesh, null);
      r.renderBufferDirect({}, null, mesh.geometry, depth, mesh, null);
      r.renderBufferDirect({}, new THREE.Scene(), mesh.geometry, mesh.material, mesh, null);
    }, into);
    expect(r.drawn).toBe(0);
    expect(into.size).toBe(1);
    const use = [...into.values()][0] as DepthUse;
    expect(use.material).toBe(depth);
    expect(use.object).toBe(mesh);
    expect(use.state.side).toBe(THREE.BackSide);
    expect(r.renderBufferDirect).toBe(orig);
  });

  it('gives the call back when the render throws', () => {
    const r = fakeRenderer();
    const orig = r.renderBufferDirect;
    expect(() =>
      captureShadowDepth(r, () => {
        throw new Error('boom');
      }, new Map()),
    ).toThrow('boom');
    expect(r.renderBufferDirect).toBe(orig);
  });
});

describe('depthUseKey', () => {
  const geo = new THREE.BoxGeometry();
  const plain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
  const skinned = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  it('tells a skinned caster from a plain one, and the depth state apart', () => {
    const a = depthUseKey({ material: depth, object: plain, state: { side: THREE.BackSide } });
    expect(depthUseKey({ material: depth, object: new THREE.Mesh(geo), state: { side: THREE.BackSide } })).toBe(a);
    expect(depthUseKey({ material: depth, object: skinned, state: { side: THREE.BackSide } })).not.toBe(a);
    expect(depthUseKey({ material: depth, object: plain, state: { side: THREE.DoubleSide } })).not.toBe(a);
    const map = new THREE.Texture();
    expect(depthUseKey({ material: depth, object: plain, state: { side: THREE.BackSide, map, alphaTest: 0.5 } })).not.toBe(a);
  });
});

describe('compileShadowDepth', () => {
  it('compiles a childless stand-in of the caster with the recorded state and no fog, then puts the fog back', () => {
    const scene = new THREE.Scene();
    const fog = new THREE.Fog(0x000000, 1, 10);
    scene.fog = fog;
    const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    caster.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    const mat = new THREE.MeshDepthMaterial();
    mat.side = THREE.FrontSide;
    const seen: Array<{ material: unknown; children: number; fog: unknown; skinned: boolean; geometry: unknown }> = [];
    const r = {
      compile(o: THREE.Object3D, _c: THREE.Camera, target?: THREE.Scene | null): unknown {
        const m = o as THREE.Mesh;
        seen.push({ material: m.material, children: o.children.length, fog: target?.fog ?? null, skinned: !!(o as THREE.SkinnedMesh).isSkinnedMesh, geometry: m.geometry });
        return new Set([m.material]);
      },
    };
    const out = compileShadowDepth(r, { material: mat, object: caster, state: { side: THREE.BackSide, alphaTest: 0 } }, new THREE.PerspectiveCamera(), scene);
    expect(out).toBe(mat);
    expect(mat.side).toBe(THREE.BackSide);
    expect(seen).toEqual([{ material: mat, children: 0, fog: null, skinned: false, geometry: caster.geometry }]);
    expect(scene.fog).toBe(fog);
    // The caster itself is untouched.
    expect(caster.material).not.toBe(mat);
    expect(caster.children.length).toBe(1);
  });
});
