/**
 * recast-navigation WASM, loaded once at boot next to Rapier (and in vitest). The modules are imported dynamically so the
 * WASM lands in its own chunk. Use `recast()` after `await initNav()`.
 */
type Core = typeof import('recast-navigation');
type Generators = typeof import('recast-navigation/generators');
type ThreeGlue = typeof import('@recast-navigation/three');

export interface Recast {
  core: Core;
  generators: Generators;
  three: ThreeGlue;
}

let ready: Promise<Recast> | null = null;
let loaded: Recast | null = null;

export function initNav(): Promise<Recast> {
  ready ??= (async () => {
    const [core, generators, three] = await Promise.all([import('recast-navigation'), import('recast-navigation/generators'), import('@recast-navigation/three')]);
    await core.init();
    loaded = { core, generators, three };
    return loaded;
  })();
  return ready;
}

export function recast(): Recast {
  if (!loaded) throw new Error('recast-navigation is not initialised: await initNav() first');
  return loaded;
}

export const navReady = (): boolean => loaded !== null;
