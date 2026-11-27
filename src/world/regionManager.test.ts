import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { assets } from '../assets/registry';
import type { RegionDef } from '../data/regions';
import type { RegionVariant } from '../render/look';
import type { BuildContext, BuiltRegion, RegionModule } from './region';
import { anchorPose, deepDispose, disposeRegion, missingAnchors, RegionDisposal, RegionManager, resolveVariant } from './regionManager';

const V: RegionVariant = { time: 'night', weather: 'clear', era: 'present' };
const ctx = (): BuildContext => ({ quality: {} as BuildContext['quality'] });

interface Spy {
  disposed: string[];
  built: string[];
}

/** A fake region: one mesh, one registry texture, a named anchor set and links. */
function fake(id: string, spy: Spy, anchors: string[], links: BuiltRegion['links'] = []): RegionModule {
  return {
    id,
    async build(_c, variant) {
      spy.built.push(`${id}:${variant.time}`);
      const root = new THREE.Group();
      const geo = new THREE.BoxGeometry(1, 1, 1);
      geo.addEventListener('dispose', () => spy.disposed.push(`${id}:geo`));
      const tex = assets.getTexture('tex_cardboard');
      const mat = new THREE.MeshStandardMaterial({ map: tex });
      mat.addEventListener('dispose', () => spy.disposed.push(`${id}:mat`));
      root.add(new THREE.Mesh(geo, mat));
      return {
        id,
        root,
        colliders: [],
        anchors: Object.fromEntries(anchors.map((a, i) => [a, new THREE.Vector3(i, 0, 0)])),
        links,
        cameraPoses: {},
        practicals: [],
        shadow: { center: new THREE.Vector3(), halfSize: 5 },
        groundY: 0,
        dispose: () => {
          spy.disposed.push(`${id}:region`);
          assets.releaseTexture('tex_cardboard');
        },
      };
    },
  };
}

const defs: Record<string, RegionDef> = {
  a: { id: 'a', name: 'A', anchors: ['spawn', 'door'], links: [{ to: 'b', via: 'door' }], times: ['night', 'day'], weathers: ['clear', 'rain', 'storm'], eras: ['present'] },
  b: { id: 'b', name: 'B', anchors: ['spawn_b', 'back'], links: [{ to: 'a', via: 'back' }], times: ['night'], weathers: ['clear'], eras: ['present', 'past'] },
};

function setup() {
  const spy: Spy = { disposed: [], built: [] };
  const loaders = {
    a: async () => fake('a', spy, ['spawn', 'door']),
    b: async () => fake('b', spy, ['spawn_b', 'back'], [{ to: 'c', via: 'extra' }]),
    c: async () => fake('c', spy, ['start']),
  };
  return { spy, mgr: new RegionManager(loaders, ctx, defs) };
}

describe('resolveVariant', () => {
  it('keeps supported looks and substitutes unsupported ones', () => {
    expect(resolveVariant(defs['a'], { time: 'day', weather: 'rain', era: 'present' })).toEqual({ time: 'day', weather: 'rain', era: 'present' });
    // a has no heavy_rain: storm is the nearest; no dusk: night; no past: present
    expect(resolveVariant(defs['a'], { time: 'dusk', weather: 'heavy_rain', era: 'past' })).toEqual({ time: 'night', weather: 'storm', era: 'present' });
    expect(resolveVariant(defs['b'], { time: 'day', weather: 'storm', era: 'past' })).toEqual({ time: 'night', weather: 'clear', era: 'past' });
  });
  it('passes everything through for regions without a definition', () => {
    expect(resolveVariant(undefined, { time: 'dawn', weather: 'fog', era: 'past' })).toEqual({ time: 'dawn', weather: 'fog', era: 'past' });
  });
});

describe('anchors', () => {
  it('reports the anchors a region fails to define', () => {
    const built = { anchors: { spawn: new THREE.Vector3() } } as unknown as BuiltRegion;
    expect(missingAnchors(defs['a'] as RegionDef, built)).toEqual(['door']);
    expect(missingAnchors({ anchors: [] }, built)).toEqual([]);
  });
  it('anchorPose gives a position copy and a yaw', () => {
    const v = new THREE.Vector3(1, 2, 3);
    const p = anchorPose(v);
    expect(p.pos).toEqual(v);
    expect(p.pos).not.toBe(v);
    expect(anchorPose({ pos: v, yaw: 1.5 }).yaw).toBe(1.5);
  });
});

describe('RegionManager', () => {
  it('disposes the previous region (geometry, material, region hook) and releases registry textures', async () => {
    const { spy, mgr } = setup();
    const base = assets.residentCount;
    await mgr.load('a', V);
    expect(assets.refCount('tex_cardboard')).toBe(1);
    await mgr.load('b', V);
    expect(spy.disposed).toEqual(expect.arrayContaining(['a:region', 'a:geo', 'a:mat']));
    expect(mgr.currentId).toBe('b');
    expect(assets.refCount('tex_cardboard')).toBe(1);
    mgr.disposeAll();
    expect(assets.residentCount).toBe(base);
  });

  it('hands the previous region back with keepOld (P7-098) and disposes it only when asked', async () => {
    const { spy, mgr } = setup();
    await mgr.load('a', V);
    const b = await mgr.prepare('b', V);
    const old = mgr.commit(b, V, true);
    expect(old?.id).toBe('a');
    expect(spy.disposed).toEqual([]);
    expect(mgr.currentId).toBe('b');
    if (old) disposeRegion(old);
    expect(spy.disposed).toContain('a:region');
    expect(mgr.commit(await mgr.prepare('c', V), V)).toBeNull();
    expect(spy.disposed).toContain('b:region');
    mgr.disposeAll();
  });

  it('gives a slice only to a build in the background (P7-098)', async () => {
    const seen: Array<boolean> = [];
    const mod = (id: string): RegionModule => ({ id, build: async (c) => (seen.push(typeof c.slice === 'function'), (await fake(id, { disposed: [], built: [] }, ['spawn']).build(c, V))) });
    const mgr = new RegionManager({ a: async () => mod('a'), b: async () => mod('b') }, ctx, defs);
    await mgr.preload('b', V);
    await mgr.load('a', V);
    expect(seen).toEqual([true, false]);
    mgr.disposeAll();
  });

  it('never disposes a texture the registry still holds for another region', async () => {
    const { mgr } = setup();
    await mgr.load('a', V);
    await mgr.preload('b', V);
    expect(assets.refCount('tex_cardboard')).toBe(2);
    const tex = assets.getTexture('tex_cardboard');
    let disposed = false;
    tex.addEventListener('dispose', () => (disposed = true));
    await mgr.load('b', V); // a goes away, b (preloaded) stays
    expect(disposed).toBe(false);
    assets.releaseTexture('tex_cardboard');
    mgr.disposeAll();
    expect(disposed).toBe(true);
  });

  it('preload builds once and load reuses it; a different look rebuilds', async () => {
    const { spy, mgr } = setup();
    await mgr.load('a', V);
    await mgr.preload('b', V);
    await mgr.preload('b', V);
    expect(spy.built.filter((x) => x.startsWith('b'))).toHaveLength(1);
    expect(mgr.resident().sort()).toEqual(['a', 'b']);
    await mgr.load('b', V);
    expect(spy.built.filter((x) => x.startsWith('b'))).toHaveLength(1);
    expect(mgr.resident()).toEqual(['b']);
    // a preloaded for night, asked for day: dispose and rebuild
    await mgr.preload('a', V);
    await mgr.load('a', { ...V, time: 'day' });
    expect(spy.built.filter((x) => x.startsWith('a'))).toEqual(['a:night', 'a:night', 'a:day']);
    mgr.disposeAll();
  });

  it('sweeps preloaded regions the mission does not need, keeps the needed ones', async () => {
    const { mgr } = setup();
    await mgr.load('a', V);
    await mgr.preload('b', V);
    mgr.setNeeded(['b']);
    expect(mgr.resident().sort()).toEqual(['a', 'b']);
    mgr.setNeeded([]);
    expect(mgr.resident()).toEqual(['a']);
    await mgr.preload('c', V);
    await mgr.load('b', V); // committing sweeps c (not needed)
    expect(mgr.resident()).toEqual(['b']);
    mgr.disposeAll();
  });

  it('merges built links with regions.json links and finds the arrival anchor', async () => {
    const { mgr } = setup();
    await mgr.load('b', V);
    expect(mgr.links().map((l) => `${l.via}>${l.to}`).sort()).toEqual(['back>a', 'extra>c']);
    expect(mgr.linkVia('back')?.to).toBe('a');
    expect(mgr.linkVia('nope')).toBeUndefined();
    const a = await mgr.prepare('a', V);
    // coming from b: a has a link to b via 'door' and defines it
    expect(mgr.arrivalAnchor(a, 'b')).toBe('door');
    // coming from nowhere: no start, so the first spawn* anchor
    expect(mgr.arrivalAnchor(a, 'zzz')).toBe('spawn');
    // P7-423: `arriveAt` moves a link's arrival to another anchor (an unknown one is ignored)
    a.arriveAt = { door: 'spawn' };
    expect(mgr.arrivalAnchor(a, 'b')).toBe('spawn');
    a.arriveAt = { door: 'nowhere' };
    expect(mgr.arrivalAnchor(a, 'b')).toBe('door');
    disposeRegion(a);
    mgr.disposeAll();
  });

  it('rejects unknown regions and keeps the current one', async () => {
    const { mgr } = setup();
    await mgr.load('a', V);
    await expect(mgr.load('nope', V)).rejects.toThrow('unknown region');
    expect(mgr.currentId).toBe('a');
    mgr.disposeAll();
  });

  it('looks anchors up by name', async () => {
    const { mgr } = setup();
    await mgr.load('a', V);
    expect(mgr.anchor('door')?.pos.x).toBe(1);
    expect(mgr.anchor('missing')).toBeUndefined();
    mgr.disposeAll();
  });
});

describe('deepDispose', () => {
  it('disposes geometry, materials and canvas-like textures it finds, but not registry textures', () => {
    const root = new THREE.Group();
    const own = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const shared = assets.getTexture('tex_cardboard');
    const geo = new THREE.BoxGeometry();
    let flags = '';
    own.addEventListener('dispose', () => (flags += 'own,'));
    shared.addEventListener('dispose', () => (flags += 'shared,'));
    geo.addEventListener('dispose', () => (flags += 'geo,'));
    root.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: own, emissiveMap: shared })));
    deepDispose(root);
    expect(flags).toContain('own');
    expect(flags).toContain('geo');
    expect(flags).not.toContain('shared');
    assets.releaseTexture('tex_cardboard');
  });
});

describe('RegionDisposal (P7-448)', () => {
  const region = (n: number): { built: BuiltRegion; log: string[] } => {
    const log: string[] = [];
    const root = new THREE.Group();
    const scene = new THREE.Scene();
    scene.add(root);
    const shared = new THREE.MeshStandardMaterial({ map: new THREE.DataTexture(new Uint8Array(4), 1, 1) });
    shared.map?.addEventListener('dispose', () => log.push('tex'));
    shared.addEventListener('dispose', () => log.push('mat'));
    for (let i = 0; i < n; i++) {
      const g = new THREE.BoxGeometry();
      g.addEventListener('dispose', () => log.push('geo'));
      root.add(new THREE.Mesh(g, shared));
    }
    const built = { id: 'x', root, anchors: {}, dispose: () => log.push('region') } as unknown as BuiltRegion;
    return { built, log };
  };

  it('frees what disposeRegion frees, in the same order, over several steps', () => {
    const a = region(40);
    const b = region(40);
    disposeRegion(a.built);
    const job = new RegionDisposal(b.built);
    let steps = 0;
    // A zero budget: one piece of work a step (the first step also runs the region's own dispose and the walk).
    while (!job.step(0)) steps++;
    expect(steps).toBeGreaterThan(40);
    expect(b.log).toEqual(a.log);
    expect(b.log[0]).toBe('region');
    expect(b.log.filter((x) => x === 'geo')).toHaveLength(40);
    expect(b.built.root.parent).toBeNull();
    expect(job.stats.steps).toBe(steps + 1);
  });

  it('finishes at once when asked, and a done job does nothing more', () => {
    const b = region(10);
    const job = new RegionDisposal(b.built);
    job.step(0);
    job.step(0);
    job.finish();
    expect(job.done).toBe(true);
    const n = b.log.length;
    expect(b.log.filter((x) => x === 'geo')).toHaveLength(10);
    job.finish();
    expect(b.log.length).toBe(n);
  });

  it('still frees the scene graph when the region\'s own dispose throws, then throws', () => {
    const b = region(3);
    (b.built as { dispose: () => void }).dispose = () => {
      throw new Error('boom');
    };
    const job = new RegionDisposal(b.built);
    expect(() => job.finish()).toThrow('boom');
    expect(b.log.filter((x) => x === 'geo')).toHaveLength(3);
  });
});
