import type * as THREE from 'three';

/**
 * P3-044: textures that outlive any one region and have an owner of their own: the cached PMREM reflection environments
 * (RenderSystem), the shared label and prize atlases (ref counted by the prop kits that acquire them), the shared detail
 * grains. A region's material may hold one, so `deepDispose` (regionManager.ts) skips them: the den's sweep disposed the
 * label atlas the kitchen still drew, and three uploaded it again as a new GPU texture (region_travel 'uploads after
 * dispose label_atlas'). Their owner disposes them.
 */
const shared = new WeakSet<THREE.Texture>();

/** Marks a texture as owned outside the regions that draw it. Returns it. */
export function markSharedTexture<T extends THREE.Texture>(tex: T): T {
  shared.add(tex);
  return tex;
}

export function isSharedTexture(tex: THREE.Texture): boolean {
  return shared.has(tex);
}
