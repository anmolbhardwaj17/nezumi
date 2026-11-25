import * as THREE from 'three';
import { prefabDef } from './library';
import type { PrefabDef } from './library/types';
import { PartBuilder, boundsOf, triangleCount } from './parts';
import { SurfaceKit } from './geom';
import { castsShadow, propMatDef, type PropMatId } from './propMats';
import { clayBrickTextures, dustAlphaTexture, paintedMetalTextures, shreddedPaperTextures } from './overlayTex';
import { getTexture, releaseTexture } from '../../assets/registry';
import { softenMap } from '../../render/mapSoften';
import { grainRepeats, useDetail } from '../../render/detailTex';
import { detailOn } from '../../render/textureQuality';
import { acquireLabelAtlas, canVariantAt, canVariantGeometry, releaseLabelAtlas, useCanVariety } from './labelAtlas';

/** A prefab turned into geometry: one merged geometry per surface, origin on the floor. */
export interface BuiltPrefab {
  def: PrefabDef;
  geos: Map<PropMatId, THREE.BufferGeometry>;
  bounds: THREE.Box3;
  triangles: number;
}

/**
 * Materials and built geometry for props, shared by every batch of a region. One kit per region: it caches each
 * prefab's geometry and each surface's material, and releases the textures it acquired in `dispose`.
 */
export class PropKit {
  readonly surfaces = new SurfaceKit();
  private readonly mats = new Map<PropMatId, THREE.Material>();
  /** P7-346: each surface's twin for InstancedMesh draws (`instanced`). */
  private readonly instMats = new Map<PropMatId, THREE.Material>();
  private readonly subs = new Map<PropMatId, PropMatId>();
  private readonly built = new Map<string, BuiltPrefab>();
  /** Region local prefabs (the den's shrine, stove, bench) that are not in the shared library. */
  private readonly local = new Map<string, PrefabDef>();
  private dustAlpha: THREE.DataTexture | null = null;
  private paint: { map: THREE.DataTexture; normal: THREE.DataTexture } | null = null;
  private clay: { map: THREE.DataTexture; normal: THREE.DataTexture } | null = null;
  private shreds: { map: THREE.DataTexture; normal: THREE.DataTexture } | null = null;
  private readonly decalIds: Array<'decal_scratch_marks'> = [];
  private labelHeld = 0;
  private canVariety: THREE.Material | null = null;

  /** Adds region local prefab definitions. Ids must not clash with the library. */
  register(defs: readonly PrefabDef[]): this {
    for (const d of defs) this.local.set(d.id, d);
    return this;
  }

  /** The definition of a library or region local prefab. */
  def(id: string): PrefabDef {
    return this.local.get(id) ?? prefabDef(id);
  }

  /**
   * P7-213: draws every part of surface `from` with surface `to`'s material (same geometry and UVs, so a baked region's
   * layout hash is unchanged): the den's flashback era lays the aged tatami art over Tetsu's mat. Call before building.
   */
  substitute(from: PropMatId, to: PropMatId): this {
    this.subs.set(from, to);
    return this;
  }

  material(id: PropMatId): THREE.Material {
    const hit = this.mats.get(id);
    if (hit) return hit;
    const sub = this.subs.get(id);
    if (sub) {
      const m = this.material(sub);
      this.mats.set(id, m);
      return m;
    }
    const mat = this.make(id);
    mat.name = `prop_${id}`;
    this.mats.set(id, mat);
    return mat;
  }

  /**
   * P7-257: what an InstancedMesh of one prefab surface draws with. The label print of a `labelVariety` prefab (cans)
   * gets its own geometry copy carrying each instance's design shift and the kit's can variety material (one per kit),
   * so the cans vary at the same draw count; everything else is the kit's shared geometry and material. `owned`: the
   * caller disposes the geometry. `pos` per instance picks the design (where the placement stands).
   */
  instanced(id: string, mat: PropMatId, geo: THREE.BufferGeometry, pos: ReadonlyArray<readonly [number, number, number]>): { geo: THREE.BufferGeometry; material: THREE.Material; owned: boolean } {
    if (mat !== 'label' || !this.def(id).labelVariety) return { geo, material: this.instancedMaterial(mat), owned: false };
    this.canVariety ??= (() => {
      const m = this.ownMaterial('label', 'can_variety');
      useCanVariety(m);
      return m;
    })();
    return { geo: canVariantGeometry(geo, pos.map((p) => canVariantAt(p[0], p[2]))), material: this.canVariety, owned: true };
  }

  /**
   * P7-346: the material InstancedMesh batches of a surface draw with: a twin of `material(id)` (made the same way, same
   * name), never used by a plain mesh. three keeps one current program per material and looks it up again (its parameters
   * and the long cache key string) whenever the next draw differs in instancing, so a surface drawn both by an instanced
   * batch and by a merged mesh (the den's coins and bottle caps next to its merged metal) did that lookup twice a frame
   * for every such surface: CPU and garbage every frame (the hitch trace's program churn). Same programs, nothing compiles.
   */
  instancedMaterial(id: PropMatId): THREE.Material {
    const resolved = this.subs.get(id) ?? id;
    const hit = this.instMats.get(resolved);
    if (hit) return hit;
    const mat = this.make(resolved);
    mat.name = this.material(resolved).name;
    this.instMats.set(resolved, mat);
    return mat;
  }

  /**
   * P7-257: a placement's tint as drawn (a `labelVariety` prefab's design is its colour: no tint). P7-302: with `mat`, a
   * prefab that lists `tintSurfaces` takes the tint only on those surfaces.
   */
  tintOf(id: string, tint: number | undefined, mat?: PropMatId): number | undefined {
    const d = this.def(id);
    if (d.labelVariety) return undefined;
    if (mat !== undefined && d.tintSurfaces && !d.tintSurfaces.includes(mat)) return undefined;
    return tint;
  }

  /**
   * A new material of a surface, not shared with the batches (P2B-027: a wind mesh patches its own copy with the sway, so
   * the batches' program stays as it was). Disposed with the kit's other surfaces.
   */
  ownMaterial(id: PropMatId, name: string): THREE.Material {
    const mat = this.make(id);
    mat.name = `prop_${id}_${name}`;
    if (!this.surfaces.materials.includes(mat)) this.surfaces.track(mat);
    return mat;
  }

  private make(id: PropMatId): THREE.Material {
    const d = propMatDef(id);
    let mat: THREE.Material;
    if (d.overlay === 'haze') {
      // Additive light with no edge: black vertices add nothing, so a falloff to black at the rim cannot read as an object.
      mat = this.surfaces.track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    } else if (d.overlay === 'dust' || d.overlay === 'scratch') {
      const std = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: d.roughness ?? 0.9, metalness: 0 });
      if (d.overlay === 'dust') {
        this.dustAlpha ??= dustAlphaTexture();
        std.alphaMap = this.dustAlpha;
      } else {
        std.map = getTexture('decal_scratch_marks');
        this.decalIds.push('decal_scratch_marks');
      }
      std.polygonOffset = true;
      std.polygonOffsetFactor = -2;
      std.polygonOffsetUnits = -2;
      mat = this.surfaces.track(std);
    } else if (d.procedural === 'paintedMetal' || d.procedural === 'clayBrick' || d.procedural === 'shreddedPaper') {
      const tex =
        d.procedural === 'clayBrick' ? (this.clay ??= clayBrickTextures()) : d.procedural === 'shreddedPaper' ? (this.shreds ??= shreddedPaperTextures()) : (this.paint ??= paintedMetalTextures());
      const std = this.surfaces.surface({ roughness: d.roughness ?? 0.45, metalness: d.metalness ?? 0.2, wet: false });
      std.map = tex.map;
      std.normalMap = tex.normal;
      std.normalScale.set(d.normalScale ?? 0.5, d.normalScale ?? 0.5);
      std.vertexColors = true;
      // P7-264: the 256 px paint over 18 cm read soft at the rat's eye: the shared grain at low strength near the camera.
      if (d.detail && detailOn()) useDetail(std, { source: 'grain', k: d.detail.k ?? grainRepeats(d.tile ?? 0.18, tex.map.image.width), strength: d.detail.strength });
      mat = std;
    } else if (d.atlas === 'label') {
      // P7-241: the shared label atlas (one texture for every kit), tinted by vertex colour like any plain surface.
      const std = this.surfaces.surface({ roughness: d.roughness ?? 0.45, metalness: d.metalness ?? 0, wet: d.wet ? { ...d.wet } : false });
      std.map = acquireLabelAtlas();
      this.labelHeld++;
      std.vertexColors = true;
      mat = std;
    } else if (d.glow !== undefined) {
      // Unlit: vertex colour times a gain above 1, so LEDs and flames bloom and nothing else does.
      mat = this.surfaces.track(new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color().setScalar(d.glow) }));
    } else {
      const std = this.surfaces.surface(
        d.texture
          ? { texture: d.texture, ...(d.width !== undefined ? { width: d.width } : {}), ...(d.metalness !== undefined ? { metalness: d.metalness } : {}), ...(d.roughness !== undefined ? { roughness: d.roughness } : {}), ...(d.normalScale !== undefined ? { normalScale: d.normalScale } : {}) }
          : { roughness: d.roughness ?? 0.7, metalness: d.metalness ?? 0, wet: d.wet ? { ...d.wet } : false },
      );
      std.vertexColors = true;
      if (d.texture && d.soften) softenMap(std, d.soften);
      mat = std;
    }
    return mat;
  }

  prefab(id: string): BuiltPrefab {
    const hit = this.built.get(id);
    if (hit) return hit;
    const def = this.def(id);
    const b = new PartBuilder();
    def.build(b);
    return this.finish(id, def, b);
  }

  /**
   * P7-270: `prefab` with the frame given back (`slice`) between making the parts and merging them, for a background
   * build: a big prefab (a vending machine, 218 parts) was one 40 to 60 ms stretch.
   */
  async prefabSliced(id: string, slice: () => Promise<void>, overMs = 4): Promise<BuiltPrefab> {
    const hit = this.built.get(id);
    if (hit) return hit;
    const def = this.def(id);
    const b = new PartBuilder();
    let t = performance.now();
    if (def.steps) {
      // P7-272: a staged prefab gives the frame back between its stages too.
      for (const it = def.steps(b); !it.next().done; ) {
        if (performance.now() - t > overMs) {
          await slice();
          t = performance.now();
        }
      }
    } else def.build(b);
    if (performance.now() - t > overMs) {
      await slice();
      t = performance.now();
    }
    const out = this.built.get(id) ?? this.finish(id, def, b);
    // P7-442: the merge ends its own stretch too (a vending machine's merge ran on into the next prefab's parts: 172 ms
    // on a phone at 4x).
    if (performance.now() - t > overMs) await slice();
    return out;
  }

  private finish(id: string, def: PrefabDef, b: PartBuilder): BuiltPrefab {
    const geos = b.build();
    const out: BuiltPrefab = { def, geos, bounds: boundsOf(geos.values()), triangles: triangleCount(geos.values()) };
    this.built.set(id, out);
    return out;
  }

  /** A standalone, ready to use object for one prop (a pushable can, a carried capsule): one mesh per surface. */
  object(id: string): THREE.Group {
    const p = this.prefab(id);
    const g = new THREE.Group();
    g.name = id;
    const cast = p.def.shadow ?? p.def.size[1] >= 0.1;
    for (const [mat, geo] of p.geos) {
      const mesh = new THREE.Mesh(geo, this.material(mat));
      mesh.castShadow = cast && castsShadow(mat);
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    return g;
  }

  dispose(): void {
    for (const p of this.built.values()) for (const g of p.geos.values()) g.dispose();
    this.built.clear();
    this.mats.clear();
    this.instMats.clear();
    this.surfaces.dispose();
    this.dustAlpha?.dispose();
    this.dustAlpha = null;
    this.paint?.map.dispose();
    this.paint?.normal.dispose();
    this.paint = null;
    this.clay?.map.dispose();
    this.clay?.normal.dispose();
    this.clay = null;
    this.shreds?.map.dispose();
    this.shreds?.normal.dispose();
    this.shreds = null;
    for (; this.labelHeld > 0; this.labelHeld--) releaseLabelAtlas();
    for (const id of this.decalIds) releaseTexture(id);
    this.decalIds.length = 0;
  }
}
