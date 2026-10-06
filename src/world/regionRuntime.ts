import * as THREE from 'three';
import { parseVariant, type RegionVariant } from '../render/look';
import type { RenderSystem } from '../render/renderSystem';
import { REGION_LOADERS } from './regions';
import type { BuiltRegion } from './region';
import type { TestScene as World } from './testScene';

/**
 * Minimal region hook for the render baseline: builds a region module, wraps it as a World the main loop can drive,
 * and keeps the render system's look (time, weather, era) in sync. P1-006 replaces this with streaming and links.
 */
export class RegionRuntime {
  private built: BuiltRegion | null = null;
  private lastVariant: RegionVariant | null = null;

  constructor(
    private readonly render: RenderSystem,
    private readonly getAspect: () => number,
    private readonly onWorld: (world: World, regionId: string) => void,
  ) {}

  get regionId(): string | undefined {
    return this.built?.id;
  }

  async load(id: string, input?: Record<string, string>): Promise<void> {
    const loader = REGION_LOADERS[id];
    if (!loader) throw new Error(`unknown region: ${id}`);
    const variant = parseVariant(input, this.lastVariant ?? this.render.variant);
    const mod = await loader();
    const built = await mod.build({ quality: this.render.quality }, variant);
    this.built?.dispose();
    this.built = built;
    this.lastVariant = variant;

    const scene = new THREE.Scene();
    scene.add(built.root);
    const camera = new THREE.PerspectiveCamera(70, this.getAspect(), 0.02, 120);
    const world: World = {
      scene,
      camera,
      manualCamera: false,
      update: (t) => built.update?.(t, 1 / 60, this.render.look),
      pose: () => undefined,
      resize: (w, h) => {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      },
    };
    this.applyPose(world, 'default');
    this.render.variant = variant;
    this.render.setScene(scene, camera, { practicals: built.practicals, shadow: built.shadow, groundY: built.groundY });
    this.onWorld(world, id);
    this.world = world;
  }

  private world: World | null = null;

  private applyPose(world: World, name: string): boolean {
    const p = this.built?.cameraPoses[name];
    if (!p) return false;
    world.camera.position.set(...p.pos);
    world.camera.lookAt(new THREE.Vector3(...p.target));
    world.manualCamera = true;
    return true;
  }

  /** `debug.setCamera('name')` or `'region.name'`. Returns false when the pose is unknown. */
  setPose(name: string): boolean {
    if (!this.world) return false;
    const short = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
    return this.applyPose(this.world, short);
  }

  poses(): string[] {
    return this.built ? Object.keys(this.built.cameraPoses).map((k) => `${this.built?.id}.${k}`) : [];
  }

  setTime(time: string): void {
    this.render.setVariant(parseVariant({ time }, this.render.variant));
  }

  setWeather(weather: string): void {
    this.render.setVariant(parseVariant({ weather }, this.render.variant));
  }

  setEra(era: string): void {
    this.render.setVariant(parseVariant({ era }, this.render.variant));
  }
}
