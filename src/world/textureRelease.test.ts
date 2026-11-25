import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { AssetRegistry, assets, isReleasedTexture } from '../assets/registry';
import { isSharedTexture, markSharedTexture } from '../render/sharedTextures';
import { PropKit } from './prefabs/propKit';
import { deepDispose, disposeRegion } from './regionManager';
import type { BuiltRegion } from './region';

/**
 * P3-044: a texture released or disposed while something still draws it was uploaded again by three as a new GPU texture
 * that nothing freed (region_travel: '+1 DISPOSED tex_red_lacquer 0x0', 'uploads after dispose label_atlas').
 */

/** A built region with one mesh per prop surface, its kit released in `dispose` (as the den and the kitchen do). */
function regionWith(id: string, surfaces: Parameters<PropKit['material']>[0][]): { built: BuiltRegion; mats: THREE.Material[] } {
  const kit = new PropKit();
  const root = new THREE.Group();
  const mats = surfaces.map((s) => kit.material(s));
  for (const m of mats) root.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), m));
  const built = { id, root, anchors: {}, colliders: [], dispose: () => kit.dispose() } as unknown as BuiltRegion;
  return { built, mats };
}

const mapOf = (m: THREE.Material): THREE.Texture => (m as THREE.MeshStandardMaterial).map as THREE.Texture;

describe('P3-044 shared textures survive the region sweep', () => {
  it('the den leaving does not dispose the label atlas the kitchen still draws', () => {
    const den = regionWith('den', ['label', 'lacquer']);
    const kitchen = regionWith('ramen_kitchen', ['label', 'lacquer']);
    const atlas = mapOf(den.mats[0] as THREE.Material);
    expect(mapOf(kitchen.mats[0] as THREE.Material)).toBe(atlas);
    expect(isSharedTexture(atlas)).toBe(true);
    let disposed = 0;
    atlas.addEventListener('dispose', () => disposed++);
    const lacquer = mapOf(den.mats[1] as THREE.Material);
    disposeRegion(den.built);
    // Before the fix, deepDispose's sweep disposed the atlas here (not a registry texture) while the kitchen held it.
    expect(disposed).toBe(0);
    expect(isReleasedTexture(lacquer)).toBe(false);
    expect(assets.refCount('tex_red_lacquer')).toBeGreaterThan(0);
    disposeRegion(kitchen.built);
    expect(disposed).toBe(1);
    expect(isReleasedTexture(lacquer)).toBe(true);
  });

  it('deepDispose skips a marked texture (the cached PMREM environment) and frees an unmarked one', () => {
    const env = markSharedTexture(new THREE.WebGLRenderTarget(4, 4).texture);
    env.name = 'PMREM.cubeUv';
    const own = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    let flags = '';
    env.addEventListener('dispose', () => (flags += 'env,'));
    own.addEventListener('dispose', () => (flags += 'own,'));
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ envMap: env, map: own })));
    deepDispose(root);
    expect(flags).toBe('own,');
  });
});

describe('P3-044 a released registry texture never uploads again', () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const saved = { fetch: globals['fetch'], createImageBitmap: globals['createImageBitmap'], ImageBitmap: globals['ImageBitmap'] };
  afterEach(() => Object.assign(globals, saved));

  it('keeps version 0 after its release, whatever sets needsUpdate', () => {
    const reg = new AssetRegistry();
    const t = reg.getTexture('tex_red_lacquer');
    expect(t.version).toBeGreaterThan(0); // the placeholder is ready to upload
    reg.releaseTexture('tex_red_lacquer');
    expect(isReleasedTexture(t)).toBe(true);
    // three's gate (WebGLTextures.setTexture2D): it uploads only while version > 0. A stale material drawing `t` binds the
    // empty texture instead of making a new GPU texture from the closed bitmap.
    expect(t.version).toBe(0);
    t.needsUpdate = true;
    expect(t.version).toBe(0);
    const again = reg.getTexture('tex_red_lacquer');
    expect(again).not.toBe(t);
    expect(isReleasedTexture(again)).toBe(false);
    expect(again.version).toBeGreaterThan(0);
    reg.releaseTexture('tex_red_lacquer');
  });

  it('a file decoded after the release is closed, not handed to the texture', async () => {
    class FakeBitmap {
      closed = false;
      width = 8;
      height = 8;
      close(): void {
        this.closed = true;
        this.width = 0;
        this.height = 0;
      }
    }
    let decode: (b: FakeBitmap) => void = () => undefined;
    const decoded = new Promise<FakeBitmap>((r) => (decode = r));
    Object.assign(globals, {
      ImageBitmap: FakeBitmap,
      fetch: () => Promise.resolve({ ok: true, blob: () => Promise.resolve({}) }),
      createImageBitmap: () => decoded,
    });
    const reg = new AssetRegistry();
    reg.setManifest({ images: { tex_red_lacquer: { path: 'textures/tex_red_lacquer.webp', w: 8, h: 8 } } });
    const t = reg.getTexture('tex_red_lacquer');
    reg.releaseTexture('tex_red_lacquer');
    const bmp = new FakeBitmap();
    decode(bmp);
    await reg.whenLoaded(1000);
    expect(bmp.closed).toBe(true);
    expect(t.image).not.toBe(bmp);
    expect(t.version).toBe(0);
  });
});
