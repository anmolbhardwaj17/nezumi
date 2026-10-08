// Reads, checks and shrinks rigged character .glb files (P2-042). Node only, no dependencies beyond three's bundled
// meshopt simplifier. Used by ingest.mjs; the bone name matching is the one the game uses (src/actors/human/boneMap.mjs).
import { matchHumanoid, describeMissing } from '../../src/actors/human/boneMap.mjs';

const MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

export class GlbError extends Error {}

/** Splits a .glb into its JSON and binary chunk. Throws GlbError with a plain message for anything that is not a good .glb. */
export function parseGlb(buf) {
  if (buf.length < 20) throw new GlbError('This file is too small to be a .glb model.');
  const head = buf.subarray(0, 24).toString('latin1');
  if (buf.readUInt32LE(0) !== MAGIC) {
    if (head.startsWith('Kaydara FBX')) throw new GlbError('This is an FBX file with a .glb name. Download or convert it as glTF Binary (.glb) with the skin included.');
    if (head.trimStart().startsWith('{')) throw new GlbError('This is a text .gltf file, not a .glb. Export it as "glTF Binary (.glb)" so the textures are inside one file.');
    throw new GlbError('This is not a .glb file (it does not start with the glTF header). Export or download the model as glTF Binary (.glb).');
  }
  const version = buf.readUInt32LE(4);
  if (version !== 2) throw new GlbError(`This .glb is glTF version ${version}. Version 2 is needed.`);
  const total = buf.readUInt32LE(8);
  if (total > buf.length) throw new GlbError('The file is cut off (the upload or the download stopped early). Download the model again and upload it again.');
  let json = null;
  let bin = null;
  let binOffset = 0;
  let off = 12;
  while (off + 8 <= total) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const start = off + 8;
    if (start + len > total) throw new GlbError('The file is damaged (a data block runs past the end).');
    if (type === CHUNK_JSON && json === null) {
      try { json = JSON.parse(buf.subarray(start, start + len).toString('utf8')); }
      catch { throw new GlbError('The model description inside this .glb is damaged. Export or download it again.'); }
    } else if (type === CHUNK_BIN && bin === null) { bin = buf.subarray(start, start + len); binOffset = start; }
    off = start + ((len + 3) & ~3);
  }
  if (!json) throw new GlbError('This .glb has no model description inside. Export or download it again.');
  if (!json.asset || String(json.asset.version).split('.')[0] !== '2') throw new GlbError('This file does not say it is glTF 2.0.');
  return { json, bin, binOffset, total };
}

const UNSUPPORTED = {
  KHR_draco_mesh_compression: 'Draco compression',
  EXT_meshopt_compression: 'meshopt compression',
  KHR_texture_basisu: 'KTX2 textures',
};

const TYPE_N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/** Facts about the model: skinned primitives, triangles, materials, joint names. */
export function inspect(json) {
  const nodes = json.nodes || [];
  const meshes = json.meshes || [];
  const accessors = json.accessors || [];
  const skinnedNodes = nodes.filter((n) => n.mesh !== undefined && n.skin !== undefined);
  const jointIdx = new Set();
  for (const sk of json.skins || []) for (const j of sk.joints || []) jointIdx.add(j);
  const jointNames = [...jointIdx].map((j) => nodes[j]?.name || '').filter(Boolean);
  const prims = [];
  const usedMeshes = new Set();
  for (const n of nodes) if (n.mesh !== undefined) usedMeshes.add(n.mesh);
  for (const mi of usedMeshes) {
    for (const [pi, p] of (meshes[mi]?.primitives || []).entries()) {
      const skinned = skinnedNodes.some((n) => n.mesh === mi);
      prims.push({ mesh: mi, index: pi, prim: p, skinned });
    }
  }
  let triangles = 0;
  const materials = new Set();
  let unweighted = 0;
  let badMode = 0;
  for (const { prim, skinned } of prims) {
    const mode = prim.mode ?? 4;
    const pos = accessors[prim.attributes?.POSITION];
    const count = prim.indices !== undefined ? accessors[prim.indices]?.count : pos?.count;
    if (!count) continue;
    if (mode === 4) triangles += Math.floor(count / 3);
    else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
    else badMode++;
    materials.add(prim.material ?? -1);
    if (skinned && (prim.attributes?.JOINTS_0 === undefined || prim.attributes?.WEIGHTS_0 === undefined)) unweighted++;
  }
  return { skinnedNodes: skinnedNodes.length, skins: (json.skins || []).length, jointNames, prims, triangles, materials: materials.size, unweighted, badMode };
}

/**
 * Checks a .glb as a game character. Returns `{ ok, errors, warnings, stats, glb }`; a file with any error is rejected.
 * Messages are written for a person who made the model with an image to 3D tool and Mixamo.
 */
export function validateModel(buf, limits = {}) {
  const maxTriangles = limits.maxTriangles ?? 25000;
  const maxMaterials = limits.maxMaterials ?? 3;
  const hardTriangles = limits.hardTriangles ?? 400000;
  const errors = [];
  const warnings = [];
  let glb;
  try { glb = parseGlb(buf); }
  catch (e) {
    if (e instanceof GlbError) return { ok: false, errors: [e.message], warnings, stats: null, glb: null };
    throw e;
  }
  const { json } = glb;
  for (const ext of json.extensionsRequired || []) {
    if (UNSUPPORTED[ext]) errors.push(`This model uses ${UNSUPPORTED[ext]} (${ext}), which the game cannot read. Download it again without compression.`);
  }
  for (const b of json.buffers || []) if (b.uri && !String(b.uri).startsWith('data:')) { errors.push('This model points at separate files (a .bin or textures). Export it as one .glb with everything inside.'); break; }
  for (const im of json.images || []) if (im.uri && !String(im.uri).startsWith('data:')) { errors.push('The textures are separate files, not inside the .glb. Export as glTF Binary (.glb) with textures embedded.'); break; }
  const info = inspect(json);
  if (!info.prims.length) errors.push('There is no 3D mesh in this file.');
  if (info.prims.length && !info.skinnedNodes) errors.push('The model has no skeleton (no skin). It must be rigged first: upload the model to Mixamo (or use the 3D tool\'s auto-rig), then download it again as .glb with the skin included.');
  if (info.skinnedNodes && info.unweighted) errors.push('The mesh is not weighted to the skeleton (no joint weights). Rig it again and download it with the skin included.');
  if (info.badMode) errors.push('This file draws lines or points, not a solid model.');
  if (info.skinnedNodes) {
    const m = matchHumanoid(info.jointNames);
    if (m.missing.length) {
      const names = m.missing.map(describeMissing).join(', ');
      errors.push(`The skeleton is not a humanoid the game can use. Missing: ${names}. Use the standard Mixamo skeleton (bones named like mixamorig:Hips, mixamorig:LeftArm, mixamorig:RightUpLeg). Found bones: ${info.jointNames.slice(0, 12).join(', ') || 'none with names'}.`);
    }
  }
  if (info.triangles > hardTriangles) errors.push(`The model has ${info.triangles} triangles. That is far too many (the game allows ${maxTriangles}). Set a lower face or polygon limit in the 3D tool and generate it again.`);
  else if (info.triangles > maxTriangles) warnings.push(`The model has ${info.triangles} triangles (limit ${maxTriangles}); it will be reduced.`);
  if (info.materials > maxMaterials) warnings.push(`The model has ${info.materials} materials (limit ${maxMaterials}). It still works, but each one costs a draw call.`);
  const stats = { triangles: info.triangles, materials: info.materials, bones: info.jointNames.length, skins: info.skins };
  return { ok: errors.length === 0, errors, warnings, stats, glb, info };
}

// ---- reducing the triangle count ----

const COMP = { 5120: [1, Int8Array], 5121: [1, Uint8Array], 5122: [2, Int16Array], 5123: [2, Uint16Array], 5125: [4, Uint32Array], 5126: [4, Float32Array] };

function readAccessor(json, bin, ai) {
  const acc = json.accessors[ai];
  const bv = json.bufferViews[acc.bufferView];
  const [size, Arr] = COMP[acc.componentType];
  const n = TYPE_N[acc.type];
  const stride = bv.byteStride || size * n;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Arr(acc.count * n);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < acc.count; i++) {
    for (let k = 0; k < n; k++) {
      const o = base + i * stride + k * size;
      out[i * n + k] = acc.componentType === 5126 ? view.getFloat32(o, true) : size === 4 ? view.getUint32(o, true) : size === 2 ? (acc.componentType === 5123 ? view.getUint16(o, true) : view.getInt16(o, true)) : view.getUint8(o);
    }
  }
  return out;
}

/**
 * Cuts the triangle count of every mesh primitive to about `target` triangles in total (meshopt edge collapse; vertices
 * stay, only the index lists get shorter, so skinning and textures are untouched). Returns `{ buffer, before, after }`
 * or null when nothing could be done.
 */
export async function decimateModel(buf, target) {
  const { MeshoptSimplifier } = await import('three/examples/jsm/libs/meshopt_simplifier.module.js');
  await MeshoptSimplifier.ready;
  const glb = parseGlb(buf);
  const { json, bin } = glb;
  if (!bin) return null;
  const info = inspect(json);
  if (!info.triangles || info.triangles <= target) return null;
  const ratio = target / info.triangles;
  const pad = (n) => (n + 3) & ~3;
  const newBuffers = [Buffer.alloc(pad(bin.byteLength) - bin.byteLength)];
  let binLen = pad(bin.byteLength);
  let after = 0;
  const done = new Map();
  for (const { prim } of info.prims) {
    const key = `${prim.attributes.POSITION}:${prim.indices}`;
    if ((prim.mode ?? 4) !== 4) continue;
    if (done.has(key)) { prim.indices = done.get(key); continue; }
    const posAcc = json.accessors[prim.attributes.POSITION];
    if (!posAcc || posAcc.componentType !== 5126 || posAcc.type !== 'VEC3') continue;
    const positions = readAccessor(json, bin, prim.attributes.POSITION);
    const idx = prim.indices !== undefined ? Uint32Array.from(readAccessor(json, bin, prim.indices)) : Uint32Array.from({ length: posAcc.count }, (_, i) => i);
    const want = Math.max(300, Math.floor((idx.length / 3) * ratio)) * 3;
    // The error is a fraction of the model size: 0.02 keeps the shape, the target count is what decides how far it goes.
    const [out] = MeshoptSimplifier.simplify(idx, positions, 3, want, 0.05, ['LockBorder']);
    after += out.length / 3;
    const bytes = Buffer.alloc(pad(out.length * 4));
    for (let i = 0; i < out.length; i++) bytes.writeUInt32LE(out[i], i * 4);
    const bvIndex = json.bufferViews.length;
    json.bufferViews.push({ buffer: 0, byteOffset: binLen, byteLength: out.length * 4, target: 34963 });
    json.accessors.push({ bufferView: bvIndex, componentType: 5125, count: out.length, type: 'SCALAR' });
    prim.indices = json.accessors.length - 1;
    done.set(key, prim.indices);
    newBuffers.push(bytes);
    binLen += bytes.length;
  }
  if (newBuffers.length < 2) return null;
  json.buffers[0].byteLength = binLen;
  const jsonBytes = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPadded = Buffer.concat([jsonBytes, Buffer.alloc(pad(jsonBytes.length) - jsonBytes.length, 0x20)]);
  const binAll = Buffer.concat([bin, ...newBuffers]);
  const total = 12 + 8 + jsonPadded.length + 8 + binAll.length;
  const head = Buffer.alloc(12 + 8);
  head.writeUInt32LE(MAGIC, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  head.writeUInt32LE(jsonPadded.length, 12); head.writeUInt32LE(CHUNK_JSON, 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(binAll.length, 0); binHead.writeUInt32LE(CHUNK_BIN, 4);
  return { buffer: Buffer.concat([head, jsonPadded, binHead, binAll]), before: info.triangles, after };
}
