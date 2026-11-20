// Side effect module: must be the first import of main.ts so the geometry registry sees every geometry (debug pages only; never in a ship build, P7-197).
import { installGeometryRegistry } from './geometryRegistry';
import { installTextureMemory } from './textureMemory';
import { installTextureRegistry } from './textureRegistry';

if (!__SHIP__ && typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')) {
  installGeometryRegistry();
  installTextureMemory();
  installTextureRegistry();
}
