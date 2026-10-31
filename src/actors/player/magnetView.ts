import * as THREE from 'three';
import type { RatModel } from '../rat/ratModel';
import { makeMagnetCharm } from '../rat/magnetCharm';

/**
 * P5-016 the magnet charm on the player (GAME.md "Chapter 4 systems"): the horseshoe strapped to the right foreleg while the
 * magnet is the gadget in the slot (`RatModel.setArmGear(.., 'R')`). Render side only (the rules are `systems/magnet.ts`).
 * P5-069/P5-070 rule: a hidden mesh the rat may show later is compiled by the warm up from `parts` (a charm with the same
 * material in a hidden group on the player: a region's background precompile reaches it through the player's object, and the
 * load's warm up compiles it by mesh), so putting the magnet in the slot mid region (Denki's bench) links no new program.
 */
export class MagnetGear {
  /** The warm up charm's meshes (`player.warmParts`), in `holder` (hidden, never drawn). */
  readonly parts: readonly THREE.Object3D[];
  private readonly warm = makeMagnetCharm();
  private readonly holder = new THREE.Group();
  private worn = false;

  constructor(
    root: THREE.Object3D,
    private readonly model: RatModel,
  ) {
    this.parts = [...this.warm.object.children];
    this.holder.name = 'magnet_warm';
    this.holder.visible = false;
    this.holder.add(this.warm.object);
    root.add(this.holder);
  }

  /** The charm on the right foreleg while the magnet is in the slot (off with any other gadget). */
  wear(on: boolean): void {
    if (on === this.worn) return;
    this.worn = on;
    this.model.setArmGear(on ? makeMagnetCharm() : null, 'R');
  }

  get wearing(): boolean {
    return this.worn;
  }

  info(): { worn: boolean } {
    return { worn: this.worn && this.model.armGearRObject !== null };
  }

  dispose(): void {
    this.retire().dispose();
  }

  /** Takes the charm off now; the handle frees the warm up charm (held with the old rat's model, as the shield's arc). */
  retire(): { dispose(): void } {
    this.wear(false);
    this.holder.removeFromParent();
    return { dispose: () => this.warm.dispose() };
  }
}
