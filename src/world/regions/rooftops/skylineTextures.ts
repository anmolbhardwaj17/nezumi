/**
 * P7-261: the rooftops skyline's two small procedural textures and its unlit window material.
 * - The window atlas (1024 x 256, 64 x 16 cells of 16 px, one window bay per cell): the left half punched flat windows
 *   (single, paired and balcony columns), the right half office ribbon glazing. Each cell is lit warm, lit cool, dim or
 *   dark glass by a hash, per time of day (night, dusk, day: no lit cells by day, glass that holds the sky). Stored
 *   premultiplied by the window mask (alpha), sRGB, mipmapped: a facade far away averages to its lit share instead of
 *   shimmering. A facade quad maps whole cells onto its width and floors (`Painter` quad `uv`, `win`).
 * - The glow atlas (128 x 128, grey): a radial halo, a haze gradient (mist bands) and a broken ripple streak (a light's
 *   reflection in the bay), each in its own rect (`GLOW_UV`).
 * - `skylineMaterial`: the unlit vertex colour material with the windows mixed over the wall colour (one texture fetch).
 * Pure pixel builders (no randomness: hashes), tested in `skyline.test.ts`.
 */
import * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';
import type { RGB } from '../../prefabs/vertexPainter';
import type { SkyTime } from './skyline';
import { texAnisotropy } from '../../../render/textureQuality';

export const ATLAS = { w: 1024, h: 256, cell: 16, cols: 64, rows: 16, /** First office column. */ office: 32 } as const;

/** Atlas column ranges a facade may sample (whole cells; offsets keep a facade inside its style). */
export type WinStyle = 'flats' | 'office';

/** The cell rect (in atlas uv) for `cols` x `floors` cells of a style starting at cell (c0, r0). */
export function atlasUv(style: WinStyle, c0: number, r0: number, cols: number, floors: number): [number, number, number, number] {
  const n = Math.min(ATLAS.office, Math.max(1, cols));
  const c = (style === 'office' ? ATLAS.office : 0) + (Math.abs(Math.floor(c0)) % (ATLAS.office - n + 1));
  return [c / ATLAS.cols, r0 / ATLAS.rows, (c + n) / ATLAS.cols, (r0 + floors) / ATLAS.rows];
}

interface WinPalette {
  /** sRGB hex of lit windows with their weights. */
  lit: Array<[number, number]>;
  /** Share of lit cells (flats, office floors). */
  share: [number, number];
  /** Dark glass (sRGB) and how much it varies. */
  glass: number;
  glassHi: number;
}

function winPalette(time: SkyTime): WinPalette {
  if (time === 'day') return { lit: [[0xffffff, 1]], share: [0, 0], glass: 0x4a5a6c, glassHi: 0x9aaec4 };
  if (time === 'dusk') return { lit: [[0xffb868, 5], [0xffd6a0, 3], [0xdce8ff, 2]], share: [0.24, 0.3], glass: 0x2a2436, glassHi: 0x6a5470 };
  // Night: warm and cool about evenly (the base stays cool; the warmth is in the lights, never the whole frame).
  return { lit: [[0xffb05a, 4], [0xffd09a, 3], [0xe8f0ff, 3], [0x9cc0ff, 2], [0xffe6c4, 2]], share: [0.4, 0.46], glass: 0x0c111a, glassHi: 0x1c2636 };
}

const toLin = (hex: number): RGB => {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
};
const toSrgbByte = (v: number): number => {
  const x = Math.min(1, Math.max(0, v));
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
};

/** RGBA bytes of the window atlas for a time (premultiplied by the window mask, sRGB encoded). */
export function windowAtlasPixels(time: SkyTime): Uint8Array {
  const P = winPalette(time);
  const { w, h, cell } = ATLAS;
  const out = new Uint8Array(w * h * 4);
  const total = P.lit.reduce((s, [, k]) => s + k, 0);
  const pick = (k: number): RGB => {
    let acc = 0;
    for (const [hex, wt] of P.lit) {
      acc += wt / total;
      if (k < acc) return toLin(hex);
    }
    return toLin((P.lit[0] as [number, number])[0]);
  };
  const glass = toLin(P.glass);
  const glassHi = toLin(P.glassHi);
  const put = (x: number, y: number, c: RGB): void => {
    const o = (y * w + x) * 4;
    out[o] = toSrgbByte(c[0]);
    out[o + 1] = toSrgbByte(c[1]);
    out[o + 2] = toSrgbByte(c[2]);
    out[o + 3] = 255;
  };
  for (let cy = 0; cy < ATLAS.rows; cy++) {
    for (let cx = 0; cx < ATLAS.cols; cx++) {
      const office = cx >= ATLAS.office;
      // Lit: flats per cell; offices in runs along a floor (a lit office floor is lit across several bays).
      const run = Math.floor((cx - (office ? ATLAS.office : 0)) / 5);
      const k = office ? hashUnit(cy * 97 + run * 13 + 5, 301) : hashUnit(cy * 131 + cx * 7, 302);
      const lit = k < P.share[office ? 1 : 0];
      const tone = pick(hashUnit(office ? cy * 11 + run : cy * 59 + cx * 3, 303));
      // Some lit flats are dim (a curtain, a lamp at the back of the room).
      const dim = !office && hashUnit(cy * 17 + cx * 23, 304) < 0.3 ? 0.45 : 1;
      const gk = hashUnit(cy * 41 + cx * 29, 305);
      const dark: RGB = [glass[0] + (glassHi[0] - glass[0]) * gk, glass[1] + (glassHi[1] - glass[1]) * gk, glass[2] + (glassHi[2] - glass[2]) * gk];
      // The column's window type (flats): single, paired panes or a balcony door with a rail.
      const type = office ? 3 : Math.floor(hashUnit(cx * 5 + 1, 306) * 3);
      for (let py = 0; py < cell; py++) {
        for (let px = 0; px < cell; px++) {
          let inside = false;
          let shade = 1;
          if (type === 3) {
            // Office ribbon: glass across the bay (a thin mullion), a spandrel band under it.
            inside = py >= 4 && py <= 13 && px !== 0;
            if (inside && lit && py >= 12) shade = 0.75;
          } else if (type === 0) {
            inside = px >= 4 && px <= 11 && py >= 4 && py <= 12;
            if (inside && px === 8 && py < 9) inside = false;
          } else if (type === 1) {
            inside = ((px >= 2 && px <= 6) || (px >= 9 && px <= 13)) && py >= 4 && py <= 12;
          } else {
            // Balcony door: tall glass, the rail across its foot in wall colour.
            inside = px >= 3 && px <= 12 && py >= 2 && py <= 13 && py !== 5;
            if (inside && lit && py < 5) shade = 0.6;
          }
          if (!inside) continue;
          if (lit) {
            // The room's light is brighter near the top of the pane.
            const g = dim * shade * (0.8 + 0.2 * (py / cell));
            put(cx * cell + px, cy * cell + py, [tone[0] * g, tone[1] * g, tone[2] * g]);
          } else {
            // Dark glass catches a little more of the sky near its top.
            const g = 0.85 + 0.3 * (py / cell);
            put(cx * cell + px, cy * cell + py, [dark[0] * g, dark[1] * g, dark[2] * g]);
          }
        }
      }
    }
  }
  return out;
}

/** The window atlas texture for a time (sRGB, mipmapped, repeating). */
export function windowAtlas(time: SkyTime): THREE.DataTexture {
  const t = new THREE.DataTexture(windowAtlasPixels(time), ATLAS.w, ATLAS.h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = texAnisotropy();
  t.name = 'rt_skyline_windows';
  t.needsUpdate = true;
  return t;
}

/** The glow atlas rects (uv u0, v0, u1, v1), inset half a texel from the rect edges. */
const GS = 128;
const inset = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number] => [(x0 + 1) / GS, (y0 + 1) / GS, (x1 - 1) / GS, (y1 - 1) / GS];
export const GLOW_UV = {
  halo: inset(0, 0, 64, 64),
  /** Bright at v0 (the foot), gone at v1; even across u (quads side by side join). */
  haze: inset(0, 64, 64, 128),
  /** A light's broken reflection: across u a soft core, along v from the light (v0) out toward the viewer (v1). */
  streak: inset(64, 0, 128, 128),
} as const;

/** RGBA bytes (grey, alpha 255) of the glow atlas. */
export function glowAtlasPixels(): Uint8Array {
  const out = new Uint8Array(GS * GS * 4);
  const put = (x: number, y: number, v: number): void => {
    const o = (y * GS + x) * 4;
    const b = Math.round(255 * Math.min(1, Math.max(0, v)));
    out[o] = out[o + 1] = out[o + 2] = b;
    out[o + 3] = 255;
  };
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const r = Math.min(1, Math.hypot((x + 0.5) / 64 - 0.5, (y + 0.5) / 64 - 0.5) * 2);
      put(x, y, Math.pow(1 - r, 2.2));
    }
  }
  for (let y = 0; y < 64; y++) {
    const v = (y + 0.5) / 64;
    for (let x = 0; x < 64; x++) put(x, 64 + y, Math.pow(1 - v, 1.8) * (0.85 + 0.15 * Math.sin(v * Math.PI)));
  }
  for (let y = 0; y < 128; y++) {
    const v = (y + 0.5) / 128;
    // Along: rises fast at the light, fades toward the viewer; broken into ripples (rows of 2 px with gaps, shifted).
    const env = Math.min(1, v * 8) * Math.pow(1 - v, 1.3);
    const row = Math.floor(y / 2);
    const gap = hashUnit(row * 7 + 3, 311);
    const rip = gap < 0.22 ? 0.12 : 0.45 + 0.55 * hashUnit(row * 13 + 1, 312);
    const shift = (hashUnit(row * 5 + 2, 313) - 0.5) * 0.3;
    const width = 0.16 + 0.12 * hashUnit(row * 3 + 9, 314) + 0.1 * v;
    for (let x = 0; x < 64; x++) {
      const u = (x + 0.5) / 64 - 0.5 - shift;
      put(64 + x, y, env * rip * Math.exp(-(u * u) / (2 * width * width * 0.25)));
    }
  }
  return out;
}

export function glowAtlas(): THREE.DataTexture {
  const t = new THREE.DataTexture(glowAtlasPixels(), GS, GS, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.name = 'rt_skyline_glow';
  t.needsUpdate = true;
  return t;
}

/** The window gain per time (lit windows stay near 0.9 linear: brighter goes white after the tone map). */
export const WIN_GAIN: Record<SkyTime, number> = { night: 0.92, dusk: 0.8, day: 1.0 };

/**
 * The skyline's unlit material: the vertex colour (the wall, baked by `Painter`) with the window atlas over it where a
 * quad has windows (`win.x` the gain; `win.y` the vertex's depth veil, which takes the windows toward `veil` too).
 */
export function skylineMaterial(atlas: THREE.Texture, time: SkyTime, veil: RGB): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  m.name = 'rt_skyline';
  m.userData['noOccluderDither'] = true;
  const gain = WIN_GAIN[time];
  m.onBeforeCompile = (shader) => {
    shader.uniforms['uWinAtlas'] = { value: atlas };
    shader.uniforms['uWinGain'] = { value: gain };
    shader.uniforms['uWinVeil'] = { value: new THREE.Vector3(veil[0], veil[1], veil[2]) };
    shader.vertexShader = `attribute vec2 winUv;\nattribute vec2 win;\nvarying vec2 vWinUv;\nvarying vec2 vWin;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvWinUv = winUv;\n\tvWin = win;')}`;
    shader.fragmentShader = `uniform sampler2D uWinAtlas;\nuniform float uWinGain;\nuniform vec3 uWinVeil;\nvarying vec2 vWinUv;\nvarying vec2 vWin;\n${shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
	if (vWin.x > 0.001) {
		vec4 wt = texture2D(uWinAtlas, vWinUv);
		vec3 wl = wt.rgb * (uWinGain * vWin.x * (1.0 - vWin.y)) + uWinVeil * (wt.a * vWin.y);
		diffuseColor.rgb = diffuseColor.rgb * (1.0 - wt.a) + wl;
	}`,
    )}`;
  };
  m.customProgramCacheKey = () => 'rt_skyline_win';
  return m;
}
