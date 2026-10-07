// Side effect module: must be the first import of main.ts so the geometry registry sees every geometry (debug builds only).
import { installGeometryRegistry } from './geometryRegistry';
import { installTextureMemory } from './textureMemory';

if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')) {
  installGeometryRegistry();
  installTextureMemory();
}
