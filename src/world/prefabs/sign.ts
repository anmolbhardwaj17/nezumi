import * as THREE from 'three';
import type { Practical } from '../../render/materials';
import { disposeSignTextures, makeSignTextures, type SignSpec, type SignTextures } from '../signage/draw';
import type { SurfaceKit } from './geom';

export interface SignBuild {
  group: THREE.Group;
  /** Present for glowing signs; push it into the region's practicals. */
  practical?: Practical;
  /** The face material (its textures are this sign's own unless it was built with `faceOf`). */
  face: THREE.MeshStandardMaterial;
  /** The dark frame box (null for posters and stickers): a region whose signs never move may merge it with its statics. */
  frame: THREE.Mesh | null;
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
/** The dark painted steel of a sign's frame box. */
export function signFrameMaterial(kit: SurfaceKit): THREE.MeshStandardMaterial {
  return kit.surface({ color: 0x0c0d11, roughness: 0.6, metalness: 0.5 });
}

export function buildSign(spec: SignSpec, kit: SurfaceKit, o: { faceOf?: SignBuild; frameMat?: THREE.Material } = {}): SignBuild {
  // P3-023: a second copy of a sign (`faceOf`, the same words and look) draws with the first one's face material and its
  // textures (no second canvas in GPU memory); the first one's practical drives both.
  const shared = o.faceOf?.face ?? null;
  const tex: SignTextures | null = shared ? null : makeSignTextures(spec);
  const glow = spec.style === 'neon' ? GLOW.neon : spec.style === 'box' ? GLOW.box : null;
  const face = shared ?? kit.track(
    new THREE.MeshStandardMaterial({
      map: tex?.map ?? null,
      color: 0xffffff,
      roughness: spec.style === 'plate' ? 0.5 : spec.style === 'neon' || spec.style === 'box' ? 0.35 : 0.85,
      metalness: spec.style === 'plate' ? 0.25 : 0,
      emissive: glow ? 0xffffff : 0x000000,
      emissiveMap: tex?.emissiveMap ?? null,
      emissiveIntensity: glow ? glow.base : 0,
      // P3-023: the face lies 0.5 mm in front of its frame box; from 10 m and more the depth buffer cannot part them and the
      // dark frame fought through the face in stripes (the arcade's arch signs seen down its length). A depth bias keeps
      // the face on top at any distance.
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    }),
  );
  const group = new THREE.Group();
  const depth = spec.style === 'poster' || spec.style === 'sticker' ? 0.002 : 0.045;
  // P7-247: a region may hand every sign one frame material (`frameMat`, the same dark painted steel), so the frames merge.
  const thick = spec.style === 'poster' || spec.style === 'sticker' ? 0 : 0.02;
  let frame: THREE.Mesh | null = null;
  if (depth > 0.01) {
    frame = new THREE.Mesh(new THREE.BoxGeometry(spec.width + thick, spec.height + thick, depth), o.frameMat ?? signFrameMaterial(kit));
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
  const practical: Practical | undefined = glow && !shared ? { material: face, emissiveBase: glow.base, minOn: glow.minOn } : undefined;
  return {
    group,
    face,
    frame,
    ...(practical ? { practical } : {}),
    dispose: () => {
      if (tex) disposeSignTextures(tex);
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
    },
  };
}
