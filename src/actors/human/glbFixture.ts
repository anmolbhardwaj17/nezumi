import { crc32, deflateSync } from 'node:zlib';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { HumanModel } from './humanModel';
import type { HumanVariantId } from './params';
import type { BoneName } from './skeleton';

/**
 * Test and verification helper (P2-042, not used by the game): exports a procedural human as a rigged GLB the way Mixamo
 * or an image-to-3D rigger would deliver one, so the whole pipeline can be proven without Anmol's files.
 */

/** Our bone names to Mixamo style names. The pelvis and the cloth flaps have no Mixamo twin and get names that match nothing. */
export const MIXAMO_NAMES: Record<BoneName, string> = {
  root: 'Armature_root',
  hips: 'mixamorig:Hips',
  pelvis: 'pelvis_extra',
  spine: 'mixamorig:Spine',
  chest: 'mixamorig:Spine1',
  head: 'mixamorig:Head',
  armL: 'mixamorig:LeftArm',
  foreL: 'mixamorig:LeftForeArm',
  handL: 'mixamorig:LeftHand',
  armR: 'mixamorig:RightArm',
  foreR: 'mixamorig:RightForeArm',
  handR: 'mixamorig:RightHand',
  thighL: 'mixamorig:LeftUpLeg',
  shinL: 'mixamorig:LeftLeg',
  footL: 'mixamorig:LeftFoot',
  thighR: 'mixamorig:RightUpLeg',
  shinR: 'mixamorig:RightLeg',
  footR: 'mixamorig:RightFoot',
  coatFL: 'cloth_FL',
  coatFR: 'cloth_FR',
  coatBL: 'cloth_BL',
  coatBR: 'cloth_BR',
  coatFL2: 'cloth_FL2',
  coatFR2: 'cloth_FR2',
  coatBL2: 'cloth_BL2',
  coatBR2: 'cloth_BR2',
  towel: 'prop_towel',
};

export interface FixtureOptions {
  /** Pose the arms into a T-pose before export, so the file's rest pose differs from ours (like a real Mixamo T-pose rig). */
  tpose?: boolean;
  /** Turn the whole model around (a model that faces -z). */
  facing?: 'front' | 'back';
  /** Leave the skin out (an unrigged mesh). */
  unrigged?: boolean;
  /** Names of bones to rename to nonsense (a rig the matcher cannot read). */
  scramble?: boolean;
  /** Embed a small white PNG as the base colour texture of every material (so the texture ownership and leak paths run). */
  texture?: boolean;
}

/** A solid white RGBA PNG, 4 x 4. */
function whitePng(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = cat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td as unknown as string) >>> 0);
    return cat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(4 * (1 + 16), 255);
  for (let y = 0; y < 4; y++) raw[y * 17] = 0;
  return cat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk("IDAT", deflateSync(raw as unknown as Uint8Array) as unknown as Buffer), chunk('IEND', Buffer.alloc(0))]);
}

/** Adds one embedded PNG texture to a GLB and points every material's base colour at it. */
function addTexture(glb: ArrayBuffer): ArrayBuffer {
  const buf = Buffer.from(glb);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Record<string, any>;
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLen));
  const png = whitePng();
  const pad = (n: number): number => (n + 3) & ~3;
  const at = pad(bin.length);
  json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: png.length });
  json.images = [{ bufferView: json.bufferViews.length - 1, mimeType: 'image/png' }];
  json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  json.textures = [{ source: 0, sampler: 0 }];
  for (const m of json.materials ?? []) (m.pbrMetallicRoughness ??= {}).baseColorTexture = { index: 0 };
  const newBin = cat([bin, Buffer.alloc(at - bin.length), png, Buffer.alloc(pad(png.length) - png.length)]);
  json.buffers[0].byteLength = newBin.length;
  const jb = Buffer.from(JSON.stringify(json), 'utf8');
  const jp = cat([jb, Buffer.alloc(pad(jb.length) - jb.length, 0x20)]);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + jp.length + 8 + newBin.length, 8);
  head.writeUInt32LE(jp.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(newBin.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  const out = cat([head, jp, bh, newBin]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer;
}

/** Buffer.concat with the typing quirks of @types/node out of the way. */
function cat(parts: unknown[]): Buffer {
  return Buffer.concat(parts as Uint8Array[]);
}

class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(b: Blob): void {
    void b.arrayBuffer().then((r) => {
      this.result = r;
      this.onloadend?.();
    });
  }
  readAsDataURL(b: Blob): void {
    void b.arrayBuffer().then((r) => {
      this.result = `data:${b.type};base64,${Buffer.from(r).toString('base64')}`;
      this.onloadend?.();
    });
  }
}

/** The exported model: the scene that was exported (for comparisons) and the GLB bytes. */
export async function exportHumanGlb(id: HumanVariantId, o: FixtureOptions = {}): Promise<ArrayBuffer> {
  if (typeof FileReader === 'undefined') (globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader;
  const model = new HumanModel(id, { procedural: true });
  const geo = model.mesh.geometry;
  // Only the attributes a glTF viewer knows: position, normal, colour, skin.
  geo.deleteAttribute('detail');
  geo.deleteAttribute('rest');
  const plain = (rough: number, metal: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, side: THREE.DoubleSide });
  const mats = Array.isArray(model.mesh.material) ? model.mesh.material.map((m) => ((m as THREE.MeshStandardMaterial).roughness < 0.3 ? plain(0.13, 0.15) : plain(0.9, 0))) : [plain(0.9, 0)];
  model.mesh.material = mats;
  const scene = new THREE.Group();
  scene.name = 'Scene';
  const rigRoot = model.object;
  if (o.unrigged) {
    const flat = new THREE.Mesh(model.mesh.geometry.clone(), mats);
    flat.geometry.deleteAttribute('skinIndex');
    flat.geometry.deleteAttribute('skinWeight');
    scene.add(flat);
  } else {
    for (const [k, b] of Object.entries(model.bones)) b.name = o.scramble ? `b${k.length}_${Math.abs(hash(k))}` : MIXAMO_NAMES[k as BoneName];
    model.mesh.name = 'Body';
    if (o.tpose) {
      model.bones.armL.rotation.z = Math.PI / 2;
      model.bones.armR.rotation.z = -Math.PI / 2;
    }
    if (o.facing === 'back') rigRoot.rotation.y = Math.PI;
    scene.add(rigRoot);
  }
  scene.updateMatrixWorld(true);
  const out = (await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: false })) as ArrayBuffer;
  return o.texture ? addTexture(out) : out;
}

function hash(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
