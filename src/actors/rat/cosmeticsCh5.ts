import * as THREE from 'three';
import type { Cosmetic } from './ratModel';
import { add, finish, hash2, HARU_SOCKET_AT, haruBody, mix, norm, normalAt, once, orientAway, painted, rayOut, rgb, sheet, wear, type Rgb, type V3 } from './cosmeticsCh2';

/**
 * Chapter 5 cosmetics (P6-010): the silent bell collar (neck, M49, reward only: Tetsu gives it to Haru on the Kurosawa roof,
 * M49_430; icon_silent_bell). The gold aviators (eyes, M41) are the sunglasses' wrap shades rebuilt (sunglasses.ts
 * `AVIATORS`), and Ginko's haori is Tetsu's `makeHaori` cut on her body (cosmetics.ts).
 *
 * Cut for Haru like the Chapter 2 to 4 pieces: built in the model frame on Haru's own body field and moved into the neck
 * socket's frame, one mesh with vertex colours (one draw call), built once per session and cloned per wearer. Clearance is
 * unit tested in cosmeticsCh5.test.ts.
 */

/**
 * The collar (m, model frame): a red leather band round the neck where the chain and the scarf sit (`z`, its `width` and
 * how far it stands off the fur), stitched near both edges, with a brass ring under the throat and a round brass cat bell
 * hanging from it (`bell` radius, `drop` below the band, `fwd` ahead of the band so it hangs clear of the chest). The bell
 * is stuffed with paper (the "silent" bell): a twist of cream paper fills its slot and pokes out of the sound hole.
 */
export const SILENT_BELL = {
  z: 0.0532,
  width: 0.0074,
  thick: 0.0012,
  ring: 0.0016,
  bell: 0.0039,
  drop: 0.0012,
  fwd: 0.0022,
  leather: 0xa4191f,
  edge: 0x5c0d10,
  stitch: 0xd9c7a0,
  brass: 0xc99a3c,
  brassDark: 0x6e4c18,
  paper: 0xe8dfc6,
} as const;

/** Where the bell's centre is (model frame), and the ring it hangs from: under the throat, a little ahead of the band. */
export function silentBellAt(): { ring: V3; bell: V3 } {
  const f = haruBody();
  const AX = HARU_SOCKET_AT.neck[1];
  const o: V3 = [0, AX, SILENT_BELL.z];
  const down: V3 = [0, -1, 0];
  const under = add(o, down, rayOut(f, o, down, 0.05) + SILENT_BELL.thick);
  const ring = add(under, [0, -SILENT_BELL.ring * 0.7, SILENT_BELL.fwd * 0.4]);
  const bell = add(ring, [0, -(SILENT_BELL.ring + SILENT_BELL.bell + SILENT_BELL.drop * 0.3), SILENT_BELL.fwd]);
  return { ring, bell };
}

/**
 * Silent bell collar for the `neck` socket (P6-010, icon_silent_bell): a red leather band a hair over the fur (a darker
 * edge, cream stitching near both edges), a brass ring under the throat, and the round brass cat bell below it: a seam round
 * its middle, the dark slot across its lower half and its sound hole, both stuffed with a twist of cream paper. The bell
 * hangs clear of the chest and the forelegs, below the jaw line, so it reads from the front and three quarters at rat height
 * (the band shows over the nape from the follow camera).
 */
export function makeSilentBell(): Cosmetic {
  const geo = once('silentBell', () => {
    const f = haruBody();
    const at = HARU_SOCKET_AT.neck;
    const AX = at[1];
    const S = SILENT_BELL;
    const leather = rgb(S.leather);
    const edge = rgb(S.edge);
    const stitch = rgb(S.stitch);
    const brass = rgb(S.brass);
    const brassDark = rgb(S.brassDark);
    const paper = rgb(S.paper);
    const pieces: THREE.BufferGeometry[] = [];
    const radial = (th: number, z: number): { p: V3; n: V3 } => {
      const dir: V3 = [Math.sin(th), Math.cos(th), 0];
      const o: V3 = [0, AX, z];
      const p = add(o, dir, rayOut(f, o, dir, 0.05));
      return { p, n: normalAt(f, p) };
    };
    // The band: rows across it, columns round the neck (closed). Its edges roll down to the fur, its face is flat leather.
    const COLS = 160;
    const ROWS = 11;
    const band = sheet(
      ROWS,
      COLS,
      (i, j) => {
        const u = i / (ROWS - 1);
        const th = (j / COLS) * Math.PI * 2;
        const z = S.z + (u - 0.5) * S.width;
        const { p, n } = radial(th, z);
        const body = Math.pow(Math.sin(Math.PI * u), 0.35);
        const out = norm(add(n, [Math.sin(th), Math.cos(th), 0], 0.6));
        // Stitch rows a fifth in from each edge: short cream dashes; a darker rolled edge; a little grain in the leather.
        const dash = (Math.floor((th / (Math.PI * 2)) * 90) % 2 === 0 ? 1 : 0) * (Math.abs(u - 0.2) < 0.06 || Math.abs(u - 0.8) < 0.06 ? 1 : 0);
        const rim = 1 - Math.min(1, Math.min(u, 1 - u) / 0.14);
        const grain = 0.06 * (hash2(j, i) - 0.5);
        const base: Rgb = mix(leather, edge, rim * 0.8);
        // P7-002 (icon_silent_bell): punched holes along the strap's free end on the left, and two brass keepers.
        const thS = th > Math.PI ? th - Math.PI * 2 : th;
        const r = 0.017;
        const holeD = Math.min(...[0.75, 1.05, 1.35].map((h) => Math.hypot((thS - h) * r, (u - 0.5) * S.width)));
        const keeper = Math.min(...[1.75, -1.75].map((k) => Math.abs(thS - k))) < 0.07 && rim < 0.9;
        let c = dash ? stitch : mix(base, [0, 0, 0], grain < 0 ? -grain : 0);
        if (holeD < 0.0009) c = mix(brassDark, [0.05, 0.02, 0.02], 0.5);
        if (keeper) c = brass;
        return { p: add(p, out, 0.0004 + S.thick * body), c };
      },
      true,
    );
    orientAway(band, f);
    pieces.push(band);
    const { ring, bell } = silentBellAt();
    // The ring: a small brass loop, upright across the neck, from the band down to the bell's top.
    const loop = new THREE.TorusGeometry(S.ring, 0.00042, 6, 16);
    loop.rotateY(Math.PI / 2);
    loop.translate(...ring);
    pieces.push(painted(loop, () => brass));
    // The bell: a brass ball, darker on its seam and in the slot across its lower half; the hole at the slot's front end.
    const ball = new THREE.SphereGeometry(S.bell, 20, 14);
    ball.translate(...bell);
    pieces.push(
      painted(ball, (p) => {
        const lx = (p[0] - bell[0]) / S.bell;
        const ly = (p[1] - bell[1]) / S.bell;
        const lz = (p[2] - bell[2]) / S.bell;
        if (Math.abs(lx) < 0.16 && ly < -0.1) return mix(brassDark, [0, 0, 0], 0.5);
        if (Math.abs(ly) < 0.07) return brassDark;
        // A soft highlight band on the upper front keeps it reading as metal in a dark room.
        const shine = Math.max(0, ly) * Math.max(0, lz) * 0.35;
        return mix(brass, [1, 0.93, 0.7], shine);
      }),
    );
    // The paper: a twist of cream paper along the slot, poking out a little at the bottom and front (lumpy, never a tube).
    for (let k = 0; k < 5; k++) {
      const t = k / 4;
      const lump = new THREE.SphereGeometry(1, 7, 5);
      const w = S.bell * (0.2 + 0.05 * hash2(k, 3));
      lump.scale(w, w * 0.8, w * 1.3);
      const a = -0.45 - t * 1.6;
      lump.rotateY(0.4 * (hash2(k, 7) - 0.5));
      lump.translate(bell[0] + (hash2(k, 11) - 0.5) * 0.0003, bell[1] + Math.sin(a) * S.bell * 0.96, bell[2] + Math.cos(a) * S.bell * 0.96);
      pieces.push(painted(lump, () => mix(paper, [0.55, 0.5, 0.42], 0.15 * hash2(k, 5))));
    }
    return finish(pieces, at, null);
  });
  // A touch of emissive: saturated red leather goes black on faces turned to a night sky (rat-rig-anatomy-face notes).
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25, emissive: 0x2a0505, emissiveIntensity: 0.6 });
  return wear('silentBell', geo, mat);
}
