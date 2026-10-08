import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assets } from '../../assets/registry';
import { type FixtureOptions, exportHumanGlb } from './glbFixture';
import { HumanAnimator } from './animator';
import { HumanActor } from './actor';
import { HUMAN_SOCKET_NAMES, HumanModel, humanModelId } from './humanModel';
import { checkHumanoid } from './glbRig';
import { copyPose, neutralPose, solveGait, solveIdle, solveStomp, type HumanPose, type HumanStyle } from './gait';
import { humanVariant } from './params';

const ID = 'officer' as const;
const MODEL = humanModelId(ID);

async function parse(buf: ArrayBuffer): Promise<THREE.Object3D> {
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  return gltf.scene;
}

function skinnedWorld(m: THREE.SkinnedMesh, out: Float32Array): void {
  m.updateMatrixWorld(true);
  m.skeleton.update();
  const v = new THREE.Vector3();
  const n = m.geometry.getAttribute('position').count;
  for (let i = 0; i < n; i++) {
    m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
}

function style(): HumanStyle {
  const v = humanVariant(ID);
  return { holdL: v.holdL?.pose ?? { arm: 0, ab: 0.1, elbow: 0.2 }, holdR: v.holdR?.pose ?? { arm: 0, ab: 0.1, elbow: 0.2 }, swingL: v.swing.L, swingR: v.swing.R, heavy: v.heavy, idle: v.idle };
}

const poses: Array<[string, HumanPose]> = [];
{
  const st = style();
  for (const [name, cycle] of [['walk 0', 0], ['walk 0.2', 0.2], ['walk 0.5', 0.5], ['walk 0.8', 0.8]] as const) {
    const p = neutralPose();
    solveGait(p, cycle, 1.1, st);
    poses.push([name, p]);
  }
  const run = neutralPose();
  solveGait(run, 0.3, 2.3, st);
  poses.push(['run', run]);
  const idle = neutralPose();
  solveIdle(idle, 1.3, st);
  poses.push(['idle', idle]);
  for (const t of [0.3, 0.6, 0.75]) {
    const p = neutralPose();
    solveStomp(p, t, st);
    poses.push([`stomp ${t}`, p]);
  }
}

const VARIANTS: Array<[string, FixtureOptions]> = [
  ['rest pose like ours', {}],
  ['T-pose rest (arms out)', { tpose: true }],
  ['model facing -z', { facing: 'back' }],
];

describe('rigged GLB humans (P2-042): exported procedural human, retargeted back onto our animation', () => {
  const procedural = new HumanModel(ID, { procedural: true });

  beforeAll(() => {
    assets.setManifest({ images: {}, audio: {}, models: {} });
  });
  afterAll(() => {
    assets.disposeAll();
    assets.setManifest({ images: {}, audio: {}, models: {} });
  });

  it('without a model in the manifest the procedural human is used', () => {
    const m = new HumanModel(ID);
    expect(m.source).toBe('procedural');
    expect(assets.hasModel(MODEL)).toBe(false);
    m.dispose();
  });

  for (const [label, opts] of VARIANTS) {
    describe(label, () => {
      let glbModel: HumanModel;
      beforeAll(async () => {
        const buf = await exportHumanGlb(ID, opts);
        if (process.env.NEZUMI_WRITE_FIXTURES) {
          const dir = process.env.NEZUMI_WRITE_FIXTURES;
          fs.mkdirSync(dir, { recursive: true });
          const name = opts.tpose ? 'officer_tpose' : opts.facing === 'back' ? 'officer_back' : 'officer_mixamo';
          if (opts.tpose) fs.writeFileSync(path.join(dir, 'officer_mixamo_tex.glb'), new Uint8Array(await exportHumanGlb(ID, { texture: true })));
          fs.writeFileSync(path.join(dir, `${name}.glb`), new Uint8Array(buf));
        }
        const scene = await parse(buf);
        expect(checkHumanoid(scene)).toEqual({ ok: true });
        assets.setManifest({ images: {}, audio: {}, models: { [MODEL]: { path: 'assets/models/x.glb' } } });
        assets.registerModelScene(MODEL, scene);
        glbModel = new HumanModel(ID);
      });
      afterAll(() => {
        glbModel.dispose();
        assets.unloadModel(MODEL, true);
        assets.setManifest({ images: {}, audio: {}, models: {} });
      });

      it('loads through the manifest and measures like the procedural human', () => {
        expect(glbModel.source).toBe('glb');
        expect(assets.modelRefCount(MODEL)).toBe(1);
        const g = glbModel.stats;
        const p = procedural.stats;
        expect(Math.abs(g.height - 1.7)).toBeLessThan(0.012);
        expect(g.triangles).toBe(p.triangles);
        expect(g.drawCalls).toBeLessThanOrEqual(3);
        expect(Math.abs(g.shoeLength - p.shoeLength)).toBeLessThan(0.01);
        expect(Math.abs(g.shoeWidth - p.shoeWidth)).toBeLessThan(0.01);
        for (const s of HUMAN_SOCKET_NAMES) expect(glbModel.sockets[s]).toBeTruthy();
      });

      it('every vertex follows the procedural pose within 4 mm for walk, run, idle and stomp', () => {
        const a = new Float32Array(procedural.mesh.geometry.getAttribute('position').count * 3);
        const b = new Float32Array(a.length);
        expect(glbModel.mesh.geometry.getAttribute('position').count).toBe(a.length / 3);
        for (const [name, pose] of poses) {
          procedural.applyPose(pose);
          glbModel.applyPose(pose);
          procedural.object.updateMatrixWorld(true);
          glbModel.object.updateMatrixWorld(true);
          skinnedWorld(procedural.mesh, a);
          skinnedWorld(glbModel.mesh, b);
          let worst = 0;
          let dbg = '';
          for (let i = 0; i < a.length; i += 3) {
            // The GLB mesh has its left and right the same; compare vertex by vertex.
            const e0 = Math.hypot((a[i] as number) - (b[i] as number), (a[i + 1] as number) - (b[i + 1] as number), (a[i + 2] as number) - (b[i + 2] as number));
            if (e0 > worst) dbg = `at y ${(a[i + 1] as number).toFixed(3)} x ${(a[i] as number).toFixed(3)} z ${(a[i + 2] as number).toFixed(3)} d ${((a[i] as number) - (b[i] as number)).toFixed(4)},${((a[i + 1] as number) - (b[i + 1] as number)).toFixed(4)},${((a[i + 2] as number) - (b[i + 2] as number)).toFixed(4)}`;
            worst = Math.max(worst, Math.hypot((a[i] as number) - (b[i] as number), (a[i + 1] as number) - (b[i + 1] as number), (a[i + 2] as number) - (b[i + 2] as number)));
          }
          expect(worst, `${name}: worst vertex error ${worst} ${dbg}`).toBeLessThan(0.004);
        }
      });

      it('sockets track the hands and the feet: foot plants and held items stay where our gait puts them', () => {
        for (const [name, pose] of poses) {
          procedural.applyPose(pose);
          glbModel.applyPose(pose);
          for (const s of ['footL', 'footR', 'head', 'back'] as const) {
            const e = procedural.socketWorld(s).distanceTo(glbModel.socketWorld(s));
            expect(e, `${name} ${s} ${e}`).toBeLessThan(0.012);
          }
          for (const s of ['handL', 'handR'] as const) {
            const e = procedural.socketWorld(s).distanceTo(glbModel.socketWorld(s));
            expect(e, `${name} ${s} ${e}`).toBeLessThan(0.03);
          }
        }
        // An item parented to the hand socket stays in the fist while walking.
        const marker = new THREE.Object3D();
        glbModel.sockets.handR.add(marker);
        const seen: THREE.Vector3[] = [];
        for (const [, pose] of poses.slice(0, 4)) {
          glbModel.applyPose(pose);
          glbModel.object.updateMatrixWorld(true);
          const hand = glbModel.bones.handR.getWorldPosition(new THREE.Vector3());
          void hand;
          const w = marker.getWorldPosition(new THREE.Vector3());
          seen.push(w);
          expect(w.distanceTo(glbModel.socketWorld('handR'))).toBeLessThan(1e-4);
        }
        expect(seen[0]?.distanceTo(seen[2] as THREE.Vector3) ?? 0).toBeGreaterThan(0.05);
        marker.removeFromParent();
      });

      it('the animator and actor drive it: plants and stomp beats still come out of our gait', () => {
        const actor = new HumanActor(ID, null, 0);
        expect(actor.model.source).toBe('glb');
        const events: string[] = [];
        for (let i = 0; i < 240; i++) for (const e of actor.update(1 / 60, { state: 'walk', speed: 1.1 })) events.push(e.type);
        expect(events.filter((e) => e === 'plant').length).toBeGreaterThanOrEqual(7);
        const stomp: string[] = [];
        for (let i = 0; i < 80; i++) for (const e of actor.update(1 / 60, { state: 'stomp' })) stomp.push(e.type);
        expect(stomp).toContain('stomp_windup');
        expect(stomp).toContain('stomp_contact');
        // The feet of the model are on the floor at heel strike (foot socket at floor height).
        const anim = new HumanAnimator(glbModel);
        for (let i = 0; i < 120; i++) anim.update(1 / 60, { state: 'walk', speed: 1.1 });
        glbModel.object.updateMatrixWorld(true);
        const lowest = Math.min(glbModel.socketWorld('footL').y, glbModel.socketWorld('footR').y);
        expect(lowest).toBeLessThan(0.02);
        actor.dispose();
      });

      it('dispose gives the model back to the registry and the shared geometry survives', () => {
        const extra = new HumanModel(ID);
        expect(assets.modelRefCount(MODEL)).toBe(2);
        const geo = extra.mesh.geometry;
        extra.dispose();
        expect(assets.modelRefCount(MODEL)).toBe(1);
        expect(geo.getAttribute('position').count).toBeGreaterThan(1000);
        void copyPose;
      });
    });
  }

  it('an unrigged mesh, a rig the matcher cannot read, and a missing bone all fall back to the procedural human', async () => {
    for (const opts of [{ unrigged: true }, { scramble: true }] as FixtureOptions[]) {
      const scene = await parse(await exportHumanGlb(ID, opts));
      expect(checkHumanoid(scene).ok).toBe(false);
      assets.setManifest({ images: {}, audio: {}, models: { [MODEL]: { path: 'assets/models/x.glb' } } });
      assets.registerModelScene(MODEL, scene);
      const m = new HumanModel(ID);
      expect(m.source).toBe('procedural');
      expect(assets.modelRefCount(MODEL)).toBe(0);
      m.dispose();
      assets.unloadModel(MODEL, true);
    }
    const scene = await parse(await exportHumanGlb(ID));
    const foot = scene.getObjectByName('mixamorigRightFoot');
    if (foot) foot.name = 'junk_bone';
    expect(checkHumanoid(scene)).toMatchObject({ ok: false });
    assets.setManifest({ images: {}, audio: {}, models: {} });
  });

  it('the registry owns a model\'s textures: counted, recognised by owns(), disposed on unload', () => {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    let disposed = 0;
    tex.addEventListener('dispose', () => disposed++);
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ map: tex })));
    assets.setManifest({ images: {}, audio: {}, models: { model_human_mori: { path: 'assets/models/x.glb' } } });
    assets.registerModelScene('model_human_mori', scene);
    expect(assets.owns(tex)).toBe(true);
    expect(assets.modelStats).toEqual({ models: 1, textures: 1 });
    expect(assets.acquireModel('model_human_mori')).toBe(scene);
    expect(assets.unloadModel('model_human_mori')).toBe(false);
    assets.releaseModel('model_human_mori');
    expect(assets.unloadModel('model_human_mori')).toBe(true);
    expect(disposed).toBe(1);
    expect(assets.owns(tex)).toBe(false);
    expect(assets.modelStats).toEqual({ models: 0, textures: 0 });
    assets.setManifest({ images: {}, audio: {}, models: {} });
  });

  it('scales to the archetype height (Mori 1.78 m), keeps his flashlight beam and fades with setFade', async () => {
    const scene = await parse(await exportHumanGlb(ID));
    assets.setManifest({ images: {}, audio: {}, models: { model_human_mori: { path: 'assets/models/x.glb' } } });
    assets.registerModelScene('model_human_mori', scene);
    const mori = new HumanModel('mori');
    expect(mori.source).toBe('glb');
    expect(Math.abs(mori.stats.height - 1.78)).toBeLessThan(0.002);
    expect(mori.fxMesh).not.toBeNull();
    mori.setBeam(false);
    expect(mori.fxMesh?.visible).toBe(false);
    const solid = mori.mesh.material as THREE.Material;
    mori.setFade(0.4);
    expect((Array.isArray(solid) ? solid[0] : solid)?.opacity).toBeCloseTo(0.4);
    mori.setFade(1);
    expect((Array.isArray(solid) ? solid[0] : solid)?.transparent).toBe(false);
    const box = new THREE.Box3().setFromObject(mori.mesh, true);
    expect(box.min.y).toBeGreaterThan(-0.01);
    expect(box.max.y).toBeLessThan(1.82);
    mori.dispose();
    assets.unloadModel('model_human_mori', true);
    // The jogger has reflective strips on the procedural mesh only, so a model brings no fx mesh.
    assets.setManifest({ images: {}, audio: {}, models: { model_human_jogger: { path: 'assets/models/x.glb' } } });
    assets.registerModelScene('model_human_jogger', await parse(await exportHumanGlb(ID)));
    const jog = new HumanModel('jogger');
    expect(jog.source).toBe('glb');
    expect(jog.fxMesh).toBeNull();
    jog.dispose();
    assets.unloadModel('model_human_jogger', true);
    assets.setManifest({ images: {}, audio: {}, models: {} });
  });

  it('loadModel never asks for an id the manifest does not list', async () => {
    assets.setManifest({ images: {}, audio: {}, models: {} });
    expect(await assets.loadModel('model_human_mori')).toBe(false);
    expect(assets.modelReady('model_human_mori')).toBe(false);
  });
});
