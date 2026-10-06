import * as THREE from 'three';
import { PlayerSystem, type PlayerSnapshot } from '../actors/player/player';
import type { Game } from '../core/game';
import type { InputManager } from '../core/input';
import { ColliderDebugDraw } from '../physics/debugDraw';
import { PhysicsWorld } from '../physics/world';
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
  private physics: PhysicsWorld | null = null;
  private player: PlayerSystem | null = null;
  private debugDraw: ColliderDebugDraw | null = null;
  private stopStep: (() => void) | null = null;
  /** Collider debug draw state survives region loads. */
  private colliderDebugOn = false;

  constructor(
    private readonly render: RenderSystem,
    private readonly getAspect: () => number,
    private readonly onWorld: (world: World, regionId: string) => void,
    private readonly game: Game,
    private readonly input: InputManager,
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
    this.teardownPhysics();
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
      pose: (t) => this.pose(world, t),
      resize: (w, h) => {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      },
    };
    this.world = world;
    this.setupPhysics(built, scene);
    this.applyPose(world, 'default');
    this.render.variant = variant;
    this.render.setScene(scene, camera, { practicals: built.practicals, shadow: built.shadow, groundY: built.groundY });
    this.onWorld(world, id);
  }

  private world: World | null = null;

  private setupPhysics(built: BuiltRegion, scene: THREE.Scene): void {
    const physics = new PhysicsWorld();
    physics.addStatics(built.colliders);
    const draw = new ColliderDebugDraw(physics);
    scene.add(draw.object);
    draw.setEnabled(this.colliderDebugOn);
    this.physics = physics;
    this.debugDraw = draw;
    const start = built.anchors['start'];
    if (built.colliders.length > 0 && start) {
      const pos = 'pos' in start ? start.pos : start;
      const yaw = 'pos' in start ? start.yaw : 0;
      const player = new PlayerSystem(physics, this.input, [pos.x, pos.y, pos.z], yaw);
      scene.add(player.object);
      this.player = player;
    }
    // One fixed-step system: player intent, then the physics step, then latch the new position for rendering.
    this.stopStep = this.game.addSystem((dt) => {
      this.player?.preStep(dt);
      physics.step(dt);
      this.player?.postStep();
    });
  }

  private teardownPhysics(): void {
    this.stopStep?.();
    this.stopStep = null;
    this.player?.dispose();
    this.player = null;
    this.debugDraw?.dispose();
    this.debugDraw = null;
    this.physics?.dispose();
    this.physics = null;
  }

  /** Per render frame: interpolate the player, follow it with the camera unless a pose was set, refresh debug lines. */
  private pose(world: World, simTime: number): void {
    const p = this.player;
    if (p) {
      const alpha = (simTime - this.game.loop.simTime) / this.game.loop.stepSec;
      const feet = p.sync(alpha);
      if (!world.manualCamera) p.updateCamera(world.camera, feet);
    }
    this.debugDraw?.update();
  }

  /** Debug: show or hide the Rapier collider lines. Returns the new state. */
  setColliderDebug(on: boolean): boolean {
    this.colliderDebugOn = on;
    this.debugDraw?.setEnabled(on);
    return on;
  }

  get colliderDebug(): boolean {
    return this.colliderDebugOn;
  }

  colliderCount(): number {
    return this.physics?.colliderCount() ?? 0;
  }

  playerSnapshot(): PlayerSnapshot | undefined {
    return this.player?.snapshot();
  }

  /** Debug and checkpoints: puts the player on a named anchor and hands the camera back to the follow rig. */
  respawn(anchor = 'start'): boolean {
    const a = this.built?.anchors[anchor];
    if (!a || !this.player || !this.world) return false;
    const pos = 'pos' in a ? a.pos : a;
    const yaw = 'pos' in a ? a.yaw : this.player.snapshot().yaw;
    this.player.place([pos.x, pos.y, pos.z], yaw);
    this.world.manualCamera = false;
    return true;
  }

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
