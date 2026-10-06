import * as THREE from 'three';
import type { Practical } from '../../render/materials';
import { disposeSignTextures, makeSignTextures, type SignSpec, type SignTextures } from '../signage/draw';
import type { SurfaceKit } from './geom';

export interface SignBuild {
  group: THREE.Group;
  /** Present for glowing signs; push it into the region's practicals. */
  practical?: Practical;
  dispose(): void;
}

/** Emissive strength at night and the share still lit by day, per glowing style. */
const GLOW = {
  neon: { base: 3.6, minOn: 0.03 },
  box: { base: 1.35, minOn: 0.06 },
} as const;

/**
 * A sign: thin dark frame box plus one textured face plane (2 draw calls). The group origin is the face centre; the
 * face looks along +z, so place it on a wall with `group.position` and `rotation.y` as needed. Signage fonts must be
 * loaded (`ensureSignageFonts`) before calling.
 */
export function buildSign(spec: SignSpec, kit: SurfaceKit): SignBuild {
  const tex: SignTextures = makeSignTextures(spec);
  const glow = spec.style === 'neon' ? GLOW.neon : spec.style === 'box' ? GLOW.box : null;
  const face = kit.track(
    new THREE.MeshStandardMaterial({
      map: tex.map,
      color: 0xffffff,
      roughness: spec.style === 'plate' ? 0.5 : spec.style === 'neon' || spec.style === 'box' ? 0.35 : 0.85,
      metalness: spec.style === 'plate' ? 0.25 : 0,
      emissive: glow ? 0xffffff : 0x000000,
      emissiveMap: tex.emissiveMap ?? null,
      emissiveIntensity: glow ? glow.base : 0,
    }),
  );
  const group = new THREE.Group();
  const depth = spec.style === 'poster' || spec.style === 'sticker' ? 0.002 : 0.045;
  const frameMat = kit.surface({ color: 0x0c0d11, roughness: 0.6, metalness: 0.5 });
  const thick = spec.style === 'poster' || spec.style === 'sticker' ? 0 : 0.02;
  if (depth > 0.01) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(spec.width + thick, spec.height + thick, depth), frameMat);
    frame.position.z = -depth / 2 - 0.0005;
    group.add(frame);
  }
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(spec.width, spec.height), face);
  plane.name = `sign:${spec.lines.join('/')}`;
  group.add(plane);
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = false;
      o.receiveShadow = spec.style !== 'neon';
    }
  });
  const practical: Practical | undefined = glow ? { material: face, emissiveBase: glow.base, minOn: glow.minOn } : undefined;
  return {
    group,
    practical,
    dispose: () => {
      disposeSignTextures(tex);
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
    },
  };
}
