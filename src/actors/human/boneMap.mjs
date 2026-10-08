// Humanoid bone name matching for rigged GLB characters (P2-042). Plain JS on purpose: the game (TypeScript) and
// harness/bin/ingest.mjs (Node) both import it, so the file ingest accepts is exactly the file the game can drive.
//
// Understands Mixamo ("mixamorig:LeftUpLeg", and "mixamorigLeftUpLeg" after GLTFLoader strips the colon), the same names
// without the prefix (Meshy, Tripo and others), Unity/VRM style ("LeftUpperArm", "J_Bip_L_UpperArm"), Blender/Rigify
// ("upper_arm.L", "thigh.L", "shin.L") and 3ds Max biped ("Bip01 L Thigh").

const FILLER = new Set(['mixamorig', 'mixamo', 'bip', 'bip01', 'armature', 'rig', 'def', 'j', 'c', 'jnt', 'joint', 'bone', 'cc', 'base', 'skeleton', 'ctrl']);
const REJECT = new Set(['top', 'end', 'eye', 'eyes', 'jaw', 'hair', 'brow', 'ear', 'nose', 'lip', 'tongue', 'teeth', 'thumb', 'index', 'middle', 'ring', 'pinky', 'little', 'finger', 'toe', 'toes', 'ball', 'twist', 'roll', 'helper', 'ik', 'pole', 'tail', 'cloth', 'skirt', 'cape', 'bag']);

/** Lowercase word tokens of a bone name: splits on non letters and digits, camel case and letter/digit boundaries. */
export function tokens(name) {
  const spaced = String(name)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])([0-9])/g, '$1 $2')
    .replace(/([0-9])([a-zA-Z])/g, '$1 $2');
  return spaced.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** Splits a bone name into `{ side: 'L' | 'R' | null, key }`; key is the body part word(s) joined. */
export function classify(name) {
  const t = tokens(name);
  let side = null;
  const rest = [];
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    if (t[i - 1] === 'bip' && /^0*1$/.test(w)) continue;
    if (w === 'left' || w === 'l') side = side ?? 'L';
    else if (w === 'right' || w === 'r') side = side ?? 'R';
    else if (!FILLER.has(w)) rest.push(w);
  }
  return { side, key: rest.join(''), words: rest };
}

const SETS = {
  hips: new Set(['hips', 'hip', 'pelvis']),
  neck: new Set(['neck', 'neck1']),
  head: new Set(['head']),
  clav: new Set(['shoulder', 'clavicle', 'collar', 'collarbone']),
  arm: new Set(['arm', 'upperarm', 'uparm', 'armupper']),
  fore: new Set(['forearm', 'lowerarm', 'armlower', 'armfore', 'lowarm']),
  hand: new Set(['hand', 'wrist']),
  thigh: new Set(['upleg', 'upperleg', 'thigh', 'legupper', 'upperlegs']),
  shin: new Set(['leg', 'lowerleg', 'calf', 'shin', 'leglower', 'lowleg']),
  foot: new Set(['foot', 'ankle']),
};

/** What a bone name stands for: `{ part, side, rank }` or null. part is hips, spine, neck, head, clav, arm, fore, hand, thigh, shin, foot. */
export function partOf(name) {
  if (tokens(name).some((w) => REJECT.has(w))) return null;
  const { side, key } = classify(name);
  if (!key) return null;
  const m = /^(spine|chest|upperchest|torso)(\d*)$/.exec(key);
  if (m) {
    const n = m[2] ? Number(m[2]) : 0;
    // spine < spine1 < chest < spine2 < upperchest, close enough to order a chain when the hierarchy is not at hand.
    const rank = m[1] === 'spine' ? n : m[1] === 'chest' || m[1] === 'torso' ? 1.5 + n : 2.5 + n;
    return { part: 'spine', side: null, rank };
  }
  for (const [part, set] of Object.entries(SETS)) {
    if (set.has(key)) {
      const sided = ['clav', 'arm', 'fore', 'hand', 'thigh', 'shin', 'foot'].includes(part);
      if (sided && !side) return null;
      return { part, side: sided ? side : null, rank: 0 };
    }
  }
  return null;
}

export const REQUIRED_SIDED = ['arm', 'fore', 'hand', 'thigh', 'shin', 'foot'];

/**
 * Finds the humanoid bones among `names`. Returns `{ map, missing }`. `map` has hips, spine (names, lowest first), neck,
 * head and arm/fore/hand/thigh/shin/foot per side with the key suffixed L or R (armL, foreL, ...), plus clavL, clavR.
 * `missing` lists the required entries that were not found (hips, spine, head and the six limb bones per side).
 */
export function matchHumanoid(names) {
  const map = { spine: [] };
  const spines = [];
  for (const name of names) {
    const p = partOf(name);
    if (!p) continue;
    if (p.part === 'spine') { spines.push({ name, rank: p.rank }); continue; }
    const key = p.side ? p.part + p.side : p.part;
    // "hips" wins over "pelvis"; otherwise the first one found stays.
    if (map[key] && !(p.part === 'hips' && /pelvis/i.test(map[key]) && !/pelvis/i.test(name))) continue;
    map[key] = name;
  }
  map.spine = spines.sort((a, b) => a.rank - b.rank).map((s) => s.name);
  const missing = [];
  if (!map.hips) missing.push('hips');
  if (!map.spine.length) missing.push('spine');
  if (!map.head) missing.push('head');
  for (const s of ['L', 'R']) for (const p of REQUIRED_SIDED) if (!map[p + s]) missing.push(`${p}${s}`);
  return { map, missing };
}

/** Plain English name for a missing entry (ingest messages). */
export function describeMissing(key) {
  const side = key.endsWith('L') ? 'left ' : key.endsWith('R') ? 'right ' : '';
  const base = key.replace(/[LR]$/, '');
  const words = { hips: 'hips', spine: 'spine', head: 'head', arm: 'upper arm', fore: 'forearm', hand: 'hand', thigh: 'upper leg', shin: 'lower leg', foot: 'foot' };
  return `${side}${words[base] || key}`;
}
