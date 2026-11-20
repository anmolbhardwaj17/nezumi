import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Cosmetic, SocketName } from './ratModel';
import type { Sdf } from './sdf';
import { resolveRatParams, type RatParams, type RatVariantId } from './params';
import { ratBodyField, TORSO_SOCKETS } from './ratShape';
import { buildRatSkeleton } from './skeleton';
import { makeRindHat, RIND_COLORS } from './cosmeticsCheese';
import { makeBandanaTied, makeCigarette, makeFedora, makeHachimaki, makeKnitScarf } from './cosmeticsCh2';
import { makeEyePatch, makeHaoriMini, makeLeatherVest } from './cosmeticsCh3';
import { makeFoilTooth } from './cosmeticsCh4';
import { makeSilentBell } from './cosmeticsCh5';
import { makeAviators, makeSunglasses } from './sunglasses';

/** Sunglasses for the `eyes` socket live in sunglasses.ts (P2-154, round gold wire frame after the key art). */
export { makeSunglasses };

/**
 * Placeholder cosmetics built from primitives, used to prove the sockets. Real shop items replace these. Each returns
 * an object positioned relative to its socket (see RatModel.sockets) and a `dispose` for its geometry and materials.
 */
function make(object: THREE.Object3D, own: Array<{ dispose(): void }>): Cosmetic {
  object.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
  });
  return { object, dispose: () => own.forEach((d) => d.dispose()) };
}

/**
 * Where a neck chain link sits (P7-002): `count` points round the nape ring (a hair outside the fur at the neck socket,
 * the lower half swung forward onto the chest), each with the chain's direction there and the outward normal. Socket frame.
 */
function neckRing(count: number, out: number): Array<{ p: THREE.Vector3; t: THREE.Vector3; n: THREE.Vector3 }> {
  const f = torso();
  const SY = TORSO_SOCKETS.neck[1];
  const SZ = TORSO_SOCKETS.neck[2];
  const at = (a: number): THREE.Vector3 => {
    const r = torsoRadius(f, SY, SZ, a) + out;
    const down = Math.max(0, -Math.cos(a));
    return new THREE.Vector3(Math.sin(a) * r, Math.cos(a) * r, 0.0035 * down * down);
  };
  const ring: Array<{ p: THREE.Vector3; t: THREE.Vector3; n: THREE.Vector3 }> = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const p = at(a);
    const t = at(a + 0.01).sub(at(a - 0.01)).normalize();
    // Outward: away from the neck axis, square to the chain's direction.
    const n = new THREE.Vector3(Math.sin(a), Math.cos(a), 0);
    n.addScaledVector(t, -n.dot(t)).normalize();
    ring.push({ p, t, n });
  }
  return ring;
}

/** Puts a piece built in its own frame (x along the chain, y across it, z out of the fur) onto a ring point. */
function onRing(g: THREE.BufferGeometry, q: { p: THREE.Vector3; t: THREE.Vector3; n: THREE.Vector3 }): void {
  const across = new THREE.Vector3().crossVectors(q.n, q.t).normalize();
  const m = new THREE.Matrix4().makeBasis(q.t, across, q.n).setPosition(q.p);
  g.applyMatrix4(m);
}

/**
 * The gold curb chain for the `neck` socket (P7-002, icon_gold_chain): chunky round gold links that interlock, lying
 * nearly flat on the fur round the nape and sagging into a short U on the chest. Each link is an oval ring; neighbours
 * overlap by a third of a link and twist the other way about the chain (a curb chain's flat, alternating links), so it
 * reads as linked rings, not a band. One merged mesh: one draw call.
 */
export function makeChain(color = 0xd9a82a): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:chain';
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.85, emissive: 0x2a1a04 });
  const R = 0.0031;
  const TUBE = 0.0014;
  const LONG = 1.25;
  const ring = neckRing(21, TUBE + 0.0012);
  const pieces: THREE.BufferGeometry[] = [];
  ring.forEach((q, i) => {
    const link = new THREE.TorusGeometry(R, TUBE, 6, 14);
    link.scale(LONG, 1, 0.8);
    // Curb twist: alternate links tip 0.55 rad the other way about the chain's direction.
    link.rotateX(i % 2 === 0 ? 0.55 : -0.55);
    onRing(link, q);
    pieces.push(link);
  });
  const merged = mergeGeometries(pieces) as THREE.BufferGeometry;
  for (const p of pieces) p.dispose();
  g.add(new THREE.Mesh(merged, mat));
  return make(g, [mat, merged]);
}

/** Pull tab metals (portrait_gonzo): bright and dull aluminium, brass and an old gold. */
const PULL_TAB_COLORS = [0xc4c8ce, 0xd6a43a, 0x9fa4ab, 0xc08a26] as const;
/**
 * P7-147: which metal each of the 17 tabs is, round the neck (indices into `PULL_TAB_COLORS`): 11 gold, 6 aluminium, never
 * three of a kind in a row, as portrait_gonzo strings them (P7-002's even mix read as mostly silver under the drains' cool light).
 */
const PULL_TAB_ORDER = [1, 0, 3, 1, 2, 1, 3, 0, 1, 3, 2, 1, 0, 3, 1, 2, 3] as const;

/** One drink can pull tab (m, its own frame: x along it, z its thickness): a rounded plate with a finger hole and a rivet hole. */
function pullTabGeometry(len: number, wid: number, thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const hw = wid / 2;
  const hl = len / 2;
  const r = hw * 0.92;
  s.moveTo(-hl + r, -hw);
  s.lineTo(hl - r, -hw);
  s.absarc(hl - r, 0, hw, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(-hl + r, hw);
  s.absarc(-hl + r, 0, hw, Math.PI / 2, (3 * Math.PI) / 2, false);
  const big = new THREE.Path();
  big.absellipse(len * 0.2, 0, len * 0.2, hw * 0.55, 0, Math.PI * 2, true, 0);
  const small = new THREE.Path();
  small.absellipse(-len * 0.24, 0, len * 0.13, hw * 0.48, 0, Math.PI * 2, true, 0);
  s.holes.push(big, small);
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 5 });
  g.translate(0, 0, -thick / 2);
  return g;
}

/**
 * Gonzo's chain and the Dobu-kai grunts' (P7-002, portrait_gonzo): drink can pull tabs strung end to end round the neck,
 * a mix of aluminium and gold ones, each a flat plate with its two holes, lying on the fur and tipping a little each way
 * where it hooks through the next. One merged mesh with vertex colours: one draw call.
 */
export function makePullTabChain(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:pullTabChain';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.8, emissive: 0x16161a });
  const LEN = 0.0082;
  const ring = neckRing(17, 0.0016);
  const pieces: THREE.BufferGeometry[] = [];
  ring.forEach((q, i) => {
    const tab = pullTabGeometry(LEN, 0.0047, 0.0008);
    tab.deleteAttribute('uv');
    // Neighbours hook through each other: they tip about the chain each way and the odd ones flip end for end.
    tab.rotateX(i % 2 === 0 ? 0.35 : -0.35);
    if (i % 2 === 1) tab.rotateZ(Math.PI);
    onRing(tab, q);
    const c = new THREE.Color(PULL_TAB_COLORS[PULL_TAB_ORDER[i % PULL_TAB_ORDER.length]!]!);
    const n = tab.getAttribute('position').count;
    const cc = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) cc.set([c.r, c.g, c.b], k * 3);
    tab.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    pieces.push(tab);
  });
  const merged = mergeGeometries(pieces) as THREE.BufferGeometry;
  for (const p of pieces) p.dispose();
  g.add(new THREE.Mesh(merged, mat));
  return make(g, [mat, merged]);
}

/** A bent-pin earring for an ear socket. */
export function makeEarring(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:earring';
  // P7-216: a bright polished pin (a touch of its own light, so it never goes grey in a dim den) a little thicker, so it reads
  // against Ginko's pale fur at the ceremony's distance.
  const mat = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.18, metalness: 0.8, emissive: 0x2c3036 });
  const geo = new THREE.TorusGeometry(0.0052, 0.0013, 6, 12, Math.PI * 1.8);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, -0.0045, 0.0);
  m.rotation.y = Math.PI / 2;
  g.add(m);
  return make(g, [mat, geo]);
}

/** Toothpick for the `mouth` socket. */
export function makeToothpick(): Cosmetic {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xcaa56a, roughness: 0.7 });
  const geo = new THREE.CylinderGeometry(0.0008, 0.0008, 0.03, 4);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.z = Math.PI / 2;
  m.rotation.y = 0.5;
  m.position.set(0.006, 0.001, 0.0);
  g.add(m);
  return make(g, [mat, geo]);
}

/** Paints every vertex of a piece one colour (and drops its uv, so pieces merge). */
function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const cc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cc.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  return g;
}

/**
 * The sealed message capsule for the `mouth` socket (the carry pose; P7-002, icon_capsule): a brass tube held across the
 * mouth, a paler rolled paper window in its middle, wider end caps with domed ends, a little ring on one cap, and a red
 * string wound twice round it with two short tasselled tails. One merged mesh with vertex colours: one draw call.
 */
export function makeCapsule(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:capsule';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.55, emissive: 0x1c1206 });
  const BRASS = 0xc89a3c;
  const DARK = 0x8a6524;
  const RED = 0xc4231c;
  const L = 0.031;
  const R = 0.0044;
  const pieces: THREE.BufferGeometry[] = [];
  // Built along y, then laid along x.
  pieces.push(tint(new THREE.CylinderGeometry(R, R, L * 0.62, 14, 1, true), BRASS));
  // The paper window: a slightly sunk pale band in the middle of the tube.
  pieces.push(tint(new THREE.CylinderGeometry(R * 1.02, R * 1.02, L * 0.22, 14, 1, true), 0xd9cba6));
  for (const s of [1, -1]) {
    const cap = tint(new THREE.CylinderGeometry(R * 1.18, R * 1.18, L * 0.17, 14), s > 0 ? BRASS : DARK);
    cap.translate(0, s * L * 0.38, 0);
    pieces.push(cap);
    const dome = tint(new THREE.SphereGeometry(R * 1.05, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), BRASS);
    if (s < 0) dome.rotateX(Math.PI);
    dome.scale(1, 0.55, 1);
    dome.translate(0, s * L * 0.465, 0);
    pieces.push(dome);
    // A raised rim at each cap's inner edge.
    const rim = tint(new THREE.TorusGeometry(R * 1.2, 0.00045, 5, 16), DARK);
    rim.rotateX(Math.PI / 2);
    rim.translate(0, s * L * 0.3, 0);
    pieces.push(rim);
  }
  const loop = tint(new THREE.TorusGeometry(0.0017, 0.0005, 5, 10), BRASS);
  loop.translate(0, L * 0.5 + 0.0028, 0);
  pieces.push(loop);
  // The red string: two turns round the tube just off the window, then two tails with tassels hanging down.
  for (const y of [-0.0035, -0.0015]) {
    const turn = tint(new THREE.TorusGeometry(R * 1.12, 0.00052, 5, 16), RED);
    turn.rotateX(Math.PI / 2);
    turn.translate(0, y, 0);
    pieces.push(turn);
  }
  const knotGeo = tint(new THREE.SphereGeometry(0.0013, 8, 6), RED);
  knotGeo.translate(0, -0.0025, R * 1.15);
  pieces.push(knotGeo);
  // Built along y and laid along x at the end (a quarter turn about z), so the tails hang along -x here (down when worn).
  for (const s of [1, -1]) {
    const tail = tint(new THREE.CylinderGeometry(0.00045, 0.00045, 0.0075, 5), RED);
    tail.translate(0, 0.0037, 0);
    tail.rotateZ(Math.PI / 2 + s * 0.3);
    tail.translate(0, -0.0025, R * 1.2);
    pieces.push(tail);
    const tassel = tint(new THREE.ConeGeometry(0.0011, 0.0028, 6), RED);
    tassel.rotateX(Math.PI);
    tassel.translate(0, 0.0086, 0);
    tassel.rotateZ(Math.PI / 2 + s * 0.3);
    tassel.translate(0, -0.0025, R * 1.2);
    pieces.push(tassel);
  }
  const merged = mergeGeometries(pieces) as THREE.BufferGeometry;
  for (const q of pieces) q.dispose();
  merged.rotateZ(Math.PI / 2);
  merged.translate(0, -0.001, 0.003);
  g.add(new THREE.Mesh(merged, mat));
  return make(g, [mat, merged]);
}

/** A bandage ring for the `tail` socket. */
export function makeBandage(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:bandage';
  const mat = new THREE.MeshStandardMaterial({ color: 0xe9e4d6, roughness: 0.9, side: THREE.DoubleSide });
  const geo = new THREE.CylinderGeometry(0.0062, 0.0058, 0.016, 7, 1, true);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = Math.PI / 2;
  g.add(m);
  return make(g, [mat, geo]);
}

/** A bandana for the `head` socket. */
export function makeBandana(color = 0xe2382b): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:bandana';
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  // P2-052: a band round the brow of the narrower skull (an oval, longer than wide), tied off behind the ears.
  const geo = new THREE.CylinderGeometry(1, 1.04, 0.0062, 18, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
  geo.scale(0.0168, 1, 0.0215);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, -0.0062, 0.002);
  m.rotation.x = -0.3;
  mat.side = THREE.DoubleSide;
  g.add(m);
  return make(g, [mat, geo]);
}

/**
 * Denki's LED bead (P2-025, portrait_denki) for the `head` socket: a thin dark leather strap round the brow (cut like the
 * bandana's band), a brass housing on its front and an amber LED bead that is always lit (emissive over the bloom threshold,
 * so it glows like the den's LED beads). Three small meshes.
 */
export function makeLedBead(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:ledBead';
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.8, side: THREE.DoubleSide });
  const strapGeo = new THREE.CylinderGeometry(1, 1.03, 0.0042, 18, 1, true, -Math.PI * 0.6, Math.PI * 1.2);
  strapGeo.scale(0.0172, 1, 0.022);
  const strap = new THREE.Mesh(strapGeo, strapMat);
  strap.position.set(0, -0.0058, 0.0015);
  strap.rotation.x = -0.32;
  g.add(strap);
  // The housing and the bead sit on the strap's front, a little off centre (as in the portrait), facing forward and up.
  const front = new THREE.Group();
  front.position.set(0.0045, 0.0006, 0.0218);
  front.rotation.set(-0.75, 0.2, 0);
  g.add(front);
  const brassMat = new THREE.MeshStandardMaterial({ color: 0x7a5a2c, roughness: 0.5, metalness: 0.4 });
  const housingGeo = new THREE.CylinderGeometry(0.0036, 0.0042, 0.003, 12);
  housingGeo.rotateX(Math.PI / 2);
  const housing = new THREE.Mesh(housingGeo, brassMat);
  front.add(housing);
  const ledMat = new THREE.MeshStandardMaterial({ color: 0x3a1a08, emissive: 0xff9a30, emissiveIntensity: 4.2, roughness: 0.3 });
  const ledGeo = new THREE.SphereGeometry(0.0036, 12, 8);
  const led = new THREE.Mesh(ledGeo, ledMat);
  led.position.set(0, 0, 0.0022);
  front.add(led);
  const c = make(g, [strapMat, strapGeo, brassMat, housingGeo, ledMat, ledGeo]);
  // The bead is a light, not a solid: no shadow from it.
  led.castShadow = false;
  return c;
}

/**
 * The body field of the default rat (the very field the fur is meshed from: torso, haunches, shoulders, head), in sketch
 * coordinates (unlifted), for cloth that has to lie on it. Cosmetics are cut for build 1 and scaled per rat.
 */
let torsoField: Sdf | null = null;
function torso(): Sdf {
  if (torsoField) return torsoField;
  const p = resolveRatParams('haru');
  const skel = buildRatSkeleton(p);
  const { body } = ratBodyField(p, skel);
  const L = skel.lift;
  torsoField = (x, y, z) => body(x, y + L, z);
  return torsoField;
}

/** P6-010: another rat's body field (unlifted sketch coordinates, as `torso()`), for cloth cut on that rat. */
const variantFields = new Map<RatVariantId, Sdf>();
function fieldOf(look: RatVariantId): Sdf {
  let f = variantFields.get(look);
  if (!f) {
    const p = resolveRatParams(look);
    const skel = buildRatSkeleton(p);
    const { body } = ratBodyField(p, skel);
    const L = skel.lift;
    f = (x, y, z) => body(x, y + L, z);
    variantFields.set(look, f);
  }
  return f;
}

/** Distance from the axis point (0, y0, z) out along (sin a, cos a) to the torso surface. */
function torsoRadius(f: Sdf, y0: number, z: number, a: number): number {
  const sx = Math.sin(a);
  const sy = Math.cos(a);
  let lo = 0;
  let hi = 0.06;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (f(sx * m, y0 + sy * m, z) < 0) lo = m;
    else hi = m;
  }
  return lo;
}

/**
 * A haori made from a silk tea bag, draped over the back for the `body` socket. A loose sheet that lies a hair above the
 * fur along the whole back (it is built from the body field, so it follows the arch and leaves no gaps at neck and rump),
 * pale tea bag paper with sprays of dark pointed leaves (`haoriLeaf`), a black collar band at the neck end and a brown hem
 * (see portrait_tetsu). P7-002: it lies closer on the fur (a leaner coat) and the print is the portrait's leaf sprays.
 */
export function makeHaori(fitFor?: RatVariantId): Cosmetic {
  const g = new THREE.Group();
  g.name = fitFor ? `cosmetic:haori_${fitFor}` : 'cosmetic:haori';
  // P6-010: `fitFor` cuts the same haori on another rat's own body field (Ginko's after the ending: slimmer, with a longer
  // snout); the body socket's build scale is divided back out (as Obaa Miso's apron does), so it lies on her fur, not on a
  // shrunken copy of Haru's. That cut is one mesh (the ties in the vertex colours) and skinned, so it bends with her.
  const f = fitFor ? fieldOf(fitFor) : torso();
  const k = fitFor ? 1 / resolveRatParams(fitFor).build : 1;
  // Socket is on the torso axis (TORSO_SOCKETS.body); the field is in sketch coordinates.
  const SY = TORSO_SOCKETS.body[1];
  const SZ = TORSO_SOCKETS.body[2];
  const AX = SY;
  // P7-002: a finer grid along the back, so the leaf print's points stay sharp.
  const zs = 120;
  const as = 110;
  const z0 = -0.08;
  const z1 = 0.047;
  const arc = 1.8;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  // P7-002 (portrait_tetsu): pale tea bag paper, a soft fibre mottle, sprays of dark pointed leaves.
  const cream = new THREE.Color(0xa89f86);
  const paper = new THREE.Color(0x857659);
  const dark = new THREE.Color(0x1d1a16);
  const hemC = new THREE.Color(0x6b4a2a);
  const c = new THREE.Color();
  for (let i = 0; i <= zs; i++) {
    const z = z0 + ((z1 - z0) * i) / zs;
    for (let j = 0; j <= as; j++) {
      const u = j / as;
      const a = (u * 2 - 1) * arc;
      const r = torsoRadius(f, AX, z, a);
      // P7-002: a leaner coat that lies close on the fur, lifting only a little toward the hem and the ends.
      const lift = 0.0009 + 0.0009 * Math.pow(Math.abs(a) / arc, 2) + 0.0003 * Math.pow(Math.abs((z - (z0 + z1) / 2) / ((z1 - z0) / 2)), 3);
      const rr = r + lift;
      pos.push(Math.sin(a) * rr * k, (AX + Math.cos(a) * rr - SY) * k, z - SZ);
      // Colour: bands at the ends, the leaf print in between.
      const s = a * (AX + r * 0.6);
      const leaf = haoriLeaf(s, z);
      // Tea stains: soft broad blotches of a browner paper (the portrait's watercolour wash).
      const stain = 0.5 + 0.5 * Math.sin(s * 140 + Math.sin(z * 90) * 2.2) * Math.sin(z * 110 - s * 60);
      c.copy(cream).lerp(paper, 0.45 * stain * stain).lerp(dark, leaf * 0.85);
      const collar = smoothstepJs(0.036, 0.0385, z);
      const hem = 1 - smoothstepJs(-0.0775, -0.0745, z);
      c.lerp(dark, collar).lerp(hemC, hem);
      col.push(c.r, c.g, c.b);
    }
  }
  const row = as + 1;
  for (let i = 0; i < zs; i++) {
    for (let j = 0; j < as; j++) {
      const a = i * row + j;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  {
    // The rope ties, merged into the sheet with their colour (one mesh: one draw call, and the cut for another rat skins
    // as one piece; P7-002 merges them for Tetsu's cut too).
    const tieC = new THREE.Color(0xa8324a);
    for (const sd of [1, -1]) {
      const a = sd * 1.55;
      const zt = 0.034;
      const r = torsoRadius(f, AX, zt, a) + 0.0045;
      const base = pos.length / 3;
      const tieSrc = new THREE.CylinderGeometry(0.0012, 0.0012, 0.0125, 6);
      const tg = tieSrc.toNonIndexed();
      tieSrc.dispose(); // P7-339: toNonIndexed() returns a new geometry; the indexed source leaked one per tie
      tg.translate(Math.sin(a) * r, AX + Math.cos(a) * r - SY - 0.005, zt - SZ);
      const tp = tg.getAttribute('position');
      for (let i = 0; i < tp.count; i++) {
        pos.push(tp.getX(i) * k, tp.getY(i) * k, tp.getZ(i));
        col.push(tieC.r, tieC.g, tieC.b);
        idx.push(base + i);
      }
      tg.dispose();
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(geo, mat));
  if (fitFor) return { ...make(g, [mat, geo]), skin: true };
  return make(g, [mat, geo]);
}

/**
 * Tetsu's haori print (P7-002, portrait_tetsu): 0..1 how dark at surface point (`s` across the back, `z` along it, m). Sprays
 * of seven pointed leaves fan out from a stem point on a staggered lattice, each spray turned a little differently.
 */
export function haoriLeaf(s: number, z: number): number {
  const CS = 0.03;
  const CZ = 0.034;
  const row = Math.floor(z / CZ);
  let best = 0;
  // The spray's own cell and its neighbours (leaves reach past a cell's edge).
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const rr = row + dr;
      const off = (((rr % 2) + 2) % 2) * CS * 0.5;
      const col = Math.floor((s - off) / CS) + dc;
      const cx = col * CS + off + CS * 0.5;
      const cz = rr * CZ + CZ * 0.3;
      // An integer hash per spray (never a sin hash: Node and Chrome differ in its last bits).
      const h = ((Math.imul(rr * 73856093, 1) ^ Math.imul(col, 19349663)) >>> 0) % 1000 / 1000;
      const turn = -0.4 + 0.8 * h;
      for (let k = -3; k <= 3; k++) {
        const ang = turn + k * 0.5;
        const len = 0.014 * (1 - 0.12 * Math.abs(k));
        const dx = s - cx;
        const dz = z - cz;
        // Each leaf starts a little out from the stem point, so the sprays read as separate pointed leaves.
        const l = dx * Math.sin(ang) + dz * Math.cos(ang) - 0.0018;
        const w = dx * Math.cos(ang) - dz * Math.sin(ang);
        if (l < 0 || l > len) continue;
        const half = 0.0022 * Math.pow(Math.sin((Math.PI * l) / len), 0.9);
        best = Math.max(best, 1 - smoothstepJs(half - 0.0004, half + 0.0002, Math.abs(w)));
      }
    }
  }
  return best;
}

function smoothstepJs(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Watch crystal spectacles for the `eyes` socket (P2-141, Obaa Miso): two thin round wire rims just in front of the eyes
 * (no glass, so the eyes and their catch lights stay clear), a bridge over the snout and arms back to the ears. Rims,
 * bridge and arms are one merged mesh: one draw call.
 */
export function makeSpectacles(opts: { ribbon?: boolean } = {}): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:spectacles';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.3 });
  const gold = new THREE.Color(0xd8b874);
  const red = new THREE.Color(0xb2342c);
  const pieces: Array<{ geo: THREE.BufferGeometry; color: THREE.Color }> = [];
  // Same seat as the sunglasses (P2-052 head), a touch further out so the wire never touches the lids.
  const turn = 0.62;
  const LX = 0.0172;
  const LZ = 0.0046;
  const R = 0.0068;
  for (const s of [1, -1]) {
    const rim = new THREE.TorusGeometry(R, 0.00062, 6, 28);
    rim.rotateY(s * turn);
    rim.translate(s * LX, 0.0004, LZ);
    pieces.push({ geo: rim, color: gold });
    // Arm: from the outer edge of the rim back along the side of the head to the ear.
    const sx = s * (LX + R * Math.cos(turn));
    const sz = LZ - R * Math.sin(turn);
    const ex = s * 0.0166;
    const ez = -0.016;
    const len = Math.hypot(ex - sx, ez - sz);
    const arm = new THREE.CylinderGeometry(0.00048, 0.00048, len, 5);
    arm.rotateX(Math.PI / 2);
    arm.rotateY(Math.atan2(ex - sx, ez - sz));
    arm.translate((sx + ex) / 2, 0.001, (sz + ez) / 2);
    pieces.push({ geo: arm, color: gold });
  }
  // Bridge: a small arch over the top of the snout between the inner edges of the rims.
  const inner = LX - R * Math.cos(turn);
  const bridge = new THREE.TorusGeometry(inner, 0.00055, 5, 12, Math.PI);
  bridge.scale(1, 0.55, 1);
  bridge.translate(0, 0.0026, LZ + R * Math.sin(turn) + 0.0012);
  pieces.push({ geo: bridge, color: gold });
  if (opts.ribbon) {
    // Obaa Miso's red hair ribbon (portrait_miso): a small bow on the crown between the ears, in the same mesh.
    const bow = (sx: number, sy: number, sz: number, x: number, y: number, z: number, yaw: number, roll: number): void => {
      const q = new THREE.SphereGeometry(1, 10, 8);
      q.scale(sx, sy, sz);
      q.rotateZ(roll);
      q.rotateY(yaw);
      q.translate(x, y, z);
      pieces.push({ geo: q, color: red });
    };
    const RY = 0.0128;
    const RZ = -0.0165;
    bow(0.0022, 0.002, 0.0022, 0, RY, RZ, 0, 0);
    for (const s of [1, -1]) {
      bow(0.0042, 0.0016, 0.0027, s * 0.0044, RY + 0.0004, RZ, s * 0.2, -s * 0.5);
      bow(0.0013, 0.0009, 0.0040, s * 0.0024, RY - 0.0008, RZ - 0.0042, -s * 0.5, 0);
    }
  }
  for (const { geo, color } of pieces) {
    geo.deleteAttribute('uv');
    const n = geo.getAttribute('position').count;
    const cc = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) cc.set([color.r, color.g, color.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  }
  const merged = mergeGeometries(pieces.map((q) => q.geo)) as THREE.BufferGeometry;
  for (const q of pieces) q.geo.dispose();
  g.add(new THREE.Mesh(merged, mat));
  return make(g, [mat, merged]);
}

/**
 * Obaa Miso's napkin apron for the `neck` socket (P2-141, portrait_miso): a cream cloth napkin tied round her neck with a
 * red cord (a bow on the nape), hanging from her throat in front of the forelegs to a rounded hem a finger above the
 * floor. The top of the napkin lies on the throat (every point inside the fur is pushed out along +z), the rest hangs
 * free. Built on this rat's own body field (Miso is much rounder than the default rat the other cloth is cut for), so the
 * neck socket's build scale is divided back out. One mesh with vertex colours: one draw call.
 */
export function makeApron(look: RatVariantId | Partial<RatParams> = 'miso'): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:apron';
  const p = resolveRatParams(look);
  const skel = buildRatSkeleton(p);
  const { body } = ratBodyField(p, skel);
  const L = skel.lift;
  // Unlifted sketch coordinates (the floor is at y = -L), like the socket offsets.
  const f: Sdf = (x, y, z) => body(x, y + L, z);
  const SY = TORSO_SOCKETS.neck[1];
  const SZ = TORSO_SOCKETS.neck[2];
  const AX = 0.04;
  const k = 1 / (p.build * p.neck);
  const cream = new THREE.Color(0xeae1cc);
  const shade = new THREE.Color(0xcfc3a8);
  const red = new THREE.Color(0xb2342c);
  const pieces: THREE.BufferGeometry[] = [];
  const toSocket = (x: number, y: number, z: number, out: number[]): void => {
    out.push(x * k, (y - SY) * k, z - SZ);
  };
  const grid = (rows: number, cols: number, vert: (i: number, j: number, pos: number[], col: number[]) => void): void => {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) vert(i, j, pos, col);
    const row = cols + 1;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const q = i * row + j;
        idx.push(q, q + row, q + 1, q + 1, q + row, q + row + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    pieces.push(geo);
  };

  // The neck cord: a ring a hair over the fur round the base of the neck.
  const zNeck = 0.064;
  grid(2, 72, (i, j, pos, col) => {
    const z = zNeck + 0.0021 * (i - 1);
    const a = -Math.PI + (j / 72) * Math.PI * 2;
    const r = torsoRadius(f, AX, z, a) + 0.0015;
    toSocket(Math.sin(a) * r, AX + Math.cos(a) * r, z, pos);
    col.push(red.r, red.g, red.b);
  });
  // The napkin, folded into a triangle like a bandana: its top edge follows the lower front of the cord round the throat,
  // its point hangs in front of the forelegs a finger above the floor. Each column runs straight from the cord to the
  // (slightly rounded) point; where that line is inside the fur it is pushed forward (+z) onto the throat, so the top lies
  // on the throat and the rest hangs free in one smooth sheet.
  const ROWS = 40;
  const COLS = 30;
  const THETA = 1.2;
  const zTop = zNeck - 0.0016;
  const rLow = torsoRadius(f, AX, zTop, Math.PI);
  const yApex = AX - rLow - 0.0095;
  const zApex = zNeck + 0.0085;
  grid(ROWS, COLS, (i, j, pos, col) => {
    const v = i / ROWS;
    const u = (j / COLS) * 2 - 1;
    const a = Math.PI + u * THETA;
    const rt = torsoRadius(f, AX, zTop, a) + 0.0013;
    const tx = Math.sin(a) * rt;
    const ty = AX + Math.cos(a) * rt;
    const bx = u * 0.0042;
    const by = yApex + 0.0035 * u * u;
    const bz = zApex - 0.002 * u * u;
    // The cloth bellies out a little between the cord and the point.
    const belly = 0.0018 * Math.sin(v * Math.PI);
    const x = tx + (bx - tx) * v;
    const y = ty + (by - ty) * v;
    let z = zTop + (bz - zTop) * v + belly;
    for (let n = 0; n < 120 && f(x, y, z) < 0.0013; n++) z += 0.00025;
    toSocket(x, y, z, pos);
    // Soft folds fanning from the point (darker in the valleys) and a hem a shade darker.
    const fold = 0.5 + 0.5 * Math.cos(u * Math.PI * 3 + 0.3);
    const c = cream.clone().lerp(shade, 0.3 * fold * (1 - v * 0.5));
    if (Math.abs(u) > 0.94 || v > 0.96) c.lerp(shade, 0.65);
    col.push(c.r, c.g, c.b);
  });
  // The apron's skirt: a cream curtain on each flank between the forelegs (legs at z 0.032) and the haunches. It lies on
  // the flank from a little over its middle down to its widest line, then hangs straight down (flaring a hair) to a hem a
  // finger above the floor, so from the side Miso wears a skirt; a red waist strap round the middle with a bow on the back
  // holds it.
  const zS0 = 0.021;
  const zS1 = -0.025;
  const yHem = -L + 0.019;
  const A_TOP = Math.PI / 2 - 0.24;
  const A_EQ = Math.PI / 2 + 0.12;
  const SR = 30;
  for (const side of [1, -1]) {
    grid(SR, 40, (i, j, pos, col) => {
      const v = i / SR;
      const z = zS0 + ((zS1 - zS0) * j) / 40;
      const ez = Math.min((z - zS1) / (zS0 - zS1), (zS0 - z) / (zS0 - zS1)) * 2;
      // The part on the flank (the top third of the rows), then the hanging part.
      const vOn = 0.24;
      let x: number;
      let y: number;
      if (v <= vOn) {
        const a = A_TOP + (A_EQ - A_TOP) * (v / vOn);
        const r = torsoRadius(f, AX, z, side * a) + 0.0013;
        x = Math.sin(side * a) * r;
        y = AX + Math.cos(a) * r;
      } else {
        const r = torsoRadius(f, AX, z, side * A_EQ) + 0.0013;
        const x0 = Math.sin(side * A_EQ) * r;
        const y0 = AX + Math.cos(A_EQ) * r;
        const t = (v - vOn) / (1 - vOn);
        // The hem rises toward the rounded front and back corners; soft pleats swing in and out along the skirt.
        const hem = yHem + 0.007 * (1 - Math.sqrt(Math.max(0, Math.min(1, ez * 1.6))));
        const pleat = 0.0011 * Math.sin((z - zS1) * 380) * t;
        x = x0 + side * (0.0026 * t * t + pleat);
        y = y0 + (hem - y0) * t;
      }
      for (let n = 0; n < 40 && f(x, y, z) < 0.0012; n++) x += side * 0.0003;
      toSocket(x, y, z, pos);
      const fold = 0.5 + 0.5 * Math.sin((z - zS1) * 380 + Math.PI / 2);
      const c = cream.clone().lerp(shade, 0.35 * fold * Math.min(1, v * 1.5));
      if (v > 0.94) c.copy(red);
      else if (j === 0 || j === 40 || v < 0.03) c.lerp(shade, 0.6);
      col.push(c.r, c.g, c.b);
    });
  }
  // The waist strap runs round the body along the skirt's front edge (just behind the forelegs) and ties on the back.
  const zWaist = zS0 + 0.0012;
  grid(2, 72, (i, j, pos, col) => {
    const z = zWaist + 0.0019 * (i - 1);
    const a = -Math.PI + (j / 72) * Math.PI * 2;
    const r = torsoRadius(f, AX, z, a) + (Math.abs(a) > A_TOP - 0.05 ? 0.0024 : 0.0015);
    toSocket(Math.sin(a) * r, AX + Math.cos(a) * r, z, pos);
    col.push(red.r, red.g, red.b);
  });
  // The bows: a knot and two loops and two short ends of the red cord, on the nape and on the back over the waist.
  const lump = (sx: number, sy: number, sz: number, x: number, up: number, dz: number, zc: number, yaw = 0, roll = 0): void => {
    const top = torsoRadius(f, AX, zc + dz, 0);
    const q = new THREE.SphereGeometry(1, 10, 8);
    q.scale(sx, sy, sz);
    q.rotateZ(roll);
    q.rotateY(yaw);
    q.translate(x, AX + top + up, zc + dz);
    const pa = q.getAttribute('position');
    for (let n = 0; n < pa.count; n++) pa.setXYZ(n, pa.getX(n) * k, (pa.getY(n) - SY) * k, pa.getZ(n) - SZ);
    q.deleteAttribute('uv');
    q.deleteAttribute('normal');
    const cc = new Float32Array(pa.count * 3);
    for (let n = 0; n < pa.count; n++) cc.set([red.r, red.g, red.b], n * 3);
    q.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    pieces.push(q);
  };
  lump(0.0021, 0.0019, 0.0021, 0, 0.0017, 0, zNeck);
  for (const sx of [1, -1]) {
    lump(0.0038, 0.0014, 0.0024, sx * 0.0041, 0.0013, 0.0004, zNeck, sx * 0.25, -sx * 0.35);
    lump(0.0013, 0.0009, 0.0042, sx * 0.0022, 0.0009, -0.0044, zNeck, -sx * 0.45);
  }
  // The waist bow on the back: a bigger knot, two loops lying on the back, two ends trailing toward the tail.
  lump(0.0026, 0.0021, 0.0024, 0, 0.0019, 0, zWaist);
  for (const sx of [1, -1]) {
    lump(0.0052, 0.0017, 0.0032, sx * 0.0052, 0.0014, 0.0005, zWaist, sx * 0.2, -sx * 0.3);
    lump(0.0016, 0.001, 0.0058, sx * 0.0028, 0.0011, -0.0062, zWaist, -sx * 0.4);
  }
  const merged = mergeGeometries(pieces) as THREE.BufferGeometry;
  for (const q of pieces) q.dispose();
  merged.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(merged, mat));
  return make(g, [mat, merged]);
}

export const COSMETIC_MAKERS = {
  sunglasses: makeSunglasses,
  chain: () => makeChain(),
  /** P7-002: Gonzo's and the Dobu-kai grunts' chain of drink can pull tabs (the id is kept for saves and callers). */
  silverChain: makePullTabChain,
  earring: makeEarring,
  toothpick: makeToothpick,
  capsule: makeCapsule,
  bandage: makeBandage,
  bandana: () => makeBandana(0x5b5a2e),
  haori: makeHaori,
  spectacles: () => makeSpectacles(),
  /** P2-141: Obaa Miso's spectacles with her red hair ribbon in the same mesh (one draw call). */
  misoSpectacles: () => makeSpectacles({ ribbon: true }),
  apron: () => makeApron('miso'),
  /** P2-025: Denki's LED bead on its head strap. */
  ledBead: makeLedBead,
  /** P3-019, Chapter 2 shop cosmetics (cosmeticsCh2.ts, cut for Haru). */
  cigarette: makeCigarette,
  scarfKnit: makeKnitScarf,
  bandanaRed: () => makeBandanaTied(),
  hachimaki: makeHachimaki,
  fedora: makeFedora,
  /** P4-016, Chapter 3 shop cosmetics (cosmeticsCh3.ts, cut for Haru). */
  eyePatch: makeEyePatch,
  leatherVest: makeLeatherVest,
  haoriMini: makeHaoriMini,
  /** P5-032, Chapter 4: Gonzo's foil tooth, M40's reward (cosmeticsCh4.ts, cut for Haru). */
  foilTooth: makeFoilTooth,
  /** P6-010, Chapter 5: the gold aviators (sunglasses.ts, M41) and the silent bell collar (cosmeticsCh5.ts, M49's reward). */
  aviatorsGold: makeAviators,
  silentBell: makeSilentBell,
  /** P6-010: Tetsu's haori cut for Ginko (she wears it in the den after the ending; never on Haru's wardrobe). */
  haoriGinko: () => makeHaori('ginko'),
  /** P6-006: the hidden cheese prizes, one wedge in four rinds (cosmeticsCheese.ts, cut for Haru). */
  rindHat: () => makeRindHat(RIND_COLORS.rind),
  rindHatRed: () => makeRindHat(RIND_COLORS.red),
  rindHatSmoked: () => makeRindHat(RIND_COLORS.smoked),
  rindHatBlue: () => makeRindHat(RIND_COLORS.blue),
} as const;
export type CosmeticId = keyof typeof COSMETIC_MAKERS;

/** What a variant always wears (P2-141: Obaa Miso's napkin apron and spectacles), put on wherever she is drawn. */
export const VARIANT_OUTFITS: Partial<Record<RatVariantId, ReadonlyArray<readonly [SocketName, CosmeticId]>>> = {
  miso: [
    ['neck', 'apron'],
    ['eyes', 'misoSpectacles'],
  ],
  denki: [['head', 'ledBead']],
};
