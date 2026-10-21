import * as THREE from 'three';
import { PartBuilder } from './prefabs/parts';
import { PropKit } from './prefabs/propKit';
import { castsShadow } from './prefabs/propMats';
import { buildSpoonBase, buildSpoonLever, SPOON_LAUNCHER } from './prefabs/spoonLauncher';
import { launcherFlip, type Launcher } from '../systems/launcher';

interface Item {
  l: Launcher;
  /** The part that flips about the hinge (null for kinds the region draws itself). */
  lever: THREE.Object3D | null;
  /** Sim time of the last shot (s), or -Infinity. */
  fired: number;
}

/**
 * The region's spring launchers drawn by the runtime (P2-064): a spoon launcher is the `spoon_launcher` prefab's pieces,
 * the block, brick and handle fixed and the neck and bowl on a pivot at the block's edge, flipped by `launcherFlip` from
 * the sim time it fired (`fire`, on the `launcher:fire` event), so a held shot shows the same angle every run. Other kinds
 * (chopstick levers, sponges) are drawn by their region; only their data is here. Lives under the region root.
 */
export class LauncherView {
  readonly object = new THREE.Group();
  private readonly kit = new PropKit();
  private readonly items: Item[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];

  constructor(list: readonly Launcher[]) {
    this.object.name = 'launchers';
    for (const l of list) {
      if (l.kind !== 'spoon') {
        this.items.push({ l, lever: null, fired: -Infinity });
        continue;
      }
      const hinge = l.hinge ?? l.pad;
      const yaw = l.yaw ?? Math.atan2(l.dir[0], l.dir[1]);
      const base = new THREE.Group();
      base.name = `launcher:${l.id}`;
      base.position.set(hinge[0], hinge[1] - SPOON_LAUNCHER.block.h, hinge[2]);
      base.rotation.y = yaw;
      this.meshes(base, (b) => buildSpoonBase(b));
      const lever = new THREE.Group();
      lever.name = `launcher:${l.id}:lever`;
      lever.position.set(0, SPOON_LAUNCHER.block.h, 0);
      this.meshes(lever, (b) => buildSpoonLever(b));
      base.add(lever);
      this.object.add(base);
      this.items.push({ l, lever, fired: -Infinity });
    }
  }

  private meshes(into: THREE.Group, build: (b: PartBuilder) => void): void {
    const b = new PartBuilder();
    build(b);
    for (const [mat, geo] of b.build()) {
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, this.kit.material(mat));
      m.castShadow = castsShadow(mat);
      m.receiveShadow = true;
      into.add(m);
    }
  }

  /** A launcher fired at sim time `at` (s). */
  fire(id: string, at: number): void {
    const it = this.items.find((x) => x.l.id === id);
    if (it) it.fired = at;
  }

  /** Per render frame at the (interpolated) sim time: each spoon's free end at its flip angle. */
  update(simTime: number): void {
    for (const it of this.items) if (it.lever) it.lever.rotation.x = -launcherFlip(simTime - it.fired);
  }

  /** Debug read: each launcher, when it last fired and its drawn flip now (deg, + the free end up). */
  info(simTime: number): Array<{ id: string; kind: string; fired: number | null; flip: number }> {
    return this.items.map((it) => ({ id: it.l.id, kind: it.l.kind, fired: Number.isFinite(it.fired) ? Math.round(it.fired * 1000) / 1000 : null, flip: Math.round(((launcherFlip(simTime - it.fired) * 180) / Math.PI) * 100) / 100 }));
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    this.kit.dispose();
  }
}
