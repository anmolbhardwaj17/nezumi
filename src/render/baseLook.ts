/**
 * P7-229 base look rule (Anmol 2026-11-13, "some scenes are too warm"): the base of a night frame (walls, floor, the rat,
 * the dark between the pools) stays near neutral or slightly cool, and warm colour lives only on the light sources and
 * their pools (candles, lamps, signs), so they glow against a calm base instead of one hue flooding the frame.
 *
 * This module is the one shared place for it:
 * - `BASE_LOOK`: the calm base numbers a region spreads into its `RegionLook` (fog, follow fill) and its rim, per kind of
 *   place. A region keeps its own mood in its practical lights, its materials and a small grade split.
 * - `BASE_GRADE_LIMIT`: what a region's grade (grades.json) may do to the base: a warm shadow tint (the base) stays tiny,
 *   saturation stays near 1. Warm highlight tints are fine (they sit on the lights).
 * - `BASE_HUE_LIMIT`: the written hue limit for a frame, measured by `harness/bin/huecheck.mjs` on shots and gated on screen
 *   by scenario hue_all (P7-230: every look proof pose and region spawn).
 * - `baseLookProblems`: the pure check of a region's look numbers and grade against the rule; `BASE_LOOK_REGIONS` lists the
 *   audited regions (every story region and connector since P7-230; baseLook.test.ts holds them to it).
 * Pure: no three.js scene state.
 */
import { LIGHTING_PRESETS, type RegionLook } from './look';
import type { Grade, GradeTint } from './grade';

/** sRGB 0..1 to Oklab [L, a, b]. */
export function oklab(r: number, g: number, b: number): [number, number, number] {
  const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** Oklab chroma and hue (degrees) of a hex colour (0xrrggbb or '#rrggbb'). */
export function chromaOf(hex: number | string): { chroma: number; hue: number; L: number } {
  const n = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
  const [L, a, b] = oklab(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  return { chroma: Math.hypot(a, b), hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, L };
}

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

/** Oklab hue band (degrees) that counts as warm: red through orange to yellow. */
export const WARM_HUE: readonly [number, number] = [20, 100];
export const isWarmHue = (h: number): boolean => h >= WARM_HUE[0] && h <= WARM_HUE[1];
/**
 * P7-230: the hues that flood a frame as "one warm colour" when they tint the base: magenta and red through orange to
 * yellow (wraps through 0). The shotengai's magenta shadow tint (#c040d0, hue 323) washed every wall pink red and sat
 * outside `WARM_HUE`; violet (about 300) and the cool hues stay free.
 */
export const FLOOD_HUE: readonly [number, number] = [310, 100];
export const isFloodHue = (h: number): boolean => h >= FLOOD_HUE[0] || h <= FLOOD_HUE[1];
/** P7-230: a frame's base cast is cool (green, teal, blue, violet: the night palette) inside this hue band. */
export const COOL_CAST_HUE: readonly [number, number] = [110, 300];

/**
 * The frame hue limit (huecheck.mjs mirrors these numbers): over the base pixels (all but the brightest
 * `1 - baseShare` of the frame), the mean colour's Oklab chroma (`cast`) stays at or under `cast`, and at most `warm` of
 * them are clearly warm (chroma over `chroma`, hue in `WARM_HUE`). Calibrated 2026-11-13: the den before P7-229 read cast
 * 0.089 and 92% warm (one orange red), after it 0.027 and 16%; calm regions (koban, harbor, rooftops rain) read 0.01 to
 * 0.025 and under 10%. A view framed on a lamp's own pool (the shrine candles, a desk lamp) may pass it by design.
 * P7-230: a cool cast (its hue in `COOL_CAST_HUE`: the night's navy, the drains' teal, a lab's blue white) is the palette and
 * takes the looser `coolCast`; any other cast (red, magenta, orange, yellow) keeps `cast`. Scenario hue_all gates it on every
 * look proof pose and region spawn (harness/verify/hue_all.json mirrors these numbers).
 */
export const BASE_HUE_LIMIT = { cast: 0.04, warm: 0.4, baseShare: 0.88, chroma: 0.04, coolCast: 0.07, litCast: 0.05, litFrom: 0.4, litTo: 0.98, litMin: 0.25, litRedCast: 0.07 } as const;

/**
 * P7-292: the lit subject's flood (Anmol 2026-11-15, M30's finale: "what is this color grading?"). The base cast misses a
 * frame whose LIT pixels all lean one hue: the rooftops neon turned Haru, Shiro and the grating hot pink while the dark city
 * kept the base calm. Over the lit pixels (lightness between the `litFrom` and `litTo` shares of the frame and at least
 * `litMin`: the characters, the floor in the pools, the walls; not the dark, not the tubes and bulbs themselves) the mean
 * colour's Oklab chroma (`litCast`) stays at or under `BASE_HUE_LIMIT.litCast` for a magenta, pink, green or cyan hue. A warm
 * hue (`LIT_WARM_HUE`) is the warm share's job (lamp pools are warm by design), a blue one (`LIT_COOL_HUE`, the night's
 * navy, the drains) takes `coolCast`. Calibrated on every hue_all frame (the highest magenta 0.042, the pachinko service gap;
 * cyan 0.037) against the old M30 finale (0.058 to 0.082 at hue 327 to 349).
 * P7-311: a red to red orange lit cast (`LIT_RED_HUE`, 10 to 40 degrees: a red neon or a red lantern washing the floor and
 * the characters) was skipped as warm, so the M49 neon's red on the wet roof (0.107 at hue 17) passed. It now takes
 * `litRedCast` (0.07): above the magenta limit, since orange lamp pools lean into this band by design (the alley lanterns,
 * the den's candle floor: up to 0.063), but under the old M49 floods (0.075 to 0.107) and the shrine tunnel's vermilion.
 * Only hue 40 to 100 (orange to yellow: candles, bulbs, the low sun) is left to the warm share.
 */
export const LIT_RED_HUE: readonly [number, number] = [10, 40];
export const LIT_WARM_HUE: readonly [number, number] = [40, 100];
export const LIT_COOL_HUE: readonly [number, number] = [225, 300];
/** P7-292: the limit on a lit cast of hue `h` (degrees), or null when the warm share judges it. */
export function litCastLimit(h: number): number | null {
  if (h >= LIT_RED_HUE[0] && h < LIT_RED_HUE[1]) return BASE_HUE_LIMIT.litRedCast;
  if (h >= LIT_WARM_HUE[0] && h <= LIT_WARM_HUE[1]) return null;
  if (h >= LIT_COOL_HUE[0] && h <= LIT_COOL_HUE[1]) return BASE_HUE_LIMIT.coolCast;
  return BASE_HUE_LIMIT.litCast;
}

/**
 * What a grade may do to the base. A warm shadow tint colours every dark pixel (the den's burnt orange 0.13 did): at most
 * `warmShadow` amount when its hue is warm. Saturation at most `saturation` (more lifts every colour of the base).
 */
export const BASE_GRADE_LIMIT = { warmShadow: 0.03, saturation: 1.1 } as const;

/**
 * Warm colours the base itself may take (cool ones are free: the night's navy fog and cyan rim are the palette). A warm fog
 * colour tints the whole far frame: its Oklab chroma at most `fogRel` of its lightness (dark colours carry little chroma;
 * the den's brown 0x1a1209 was 0.11). A warm follow fill (an invisible light on the rat and the floor round it) at most
 * `fillChroma`; a warm region rim at most `rimChroma` (the den's 0xffa24e was 0.147).
 */
export const BASE_COLOUR_LIMIT = { fogRel: 0.05, fillChroma: 0.03, rimChroma: 0.09 } as const;

/**
 * The calm base per kind of place (night). Spread into a region's `RegionLook` (`...BASE_LOOK.indoor`) and use `rimWarm`
 * for a warm lit room's rim. Neutral to slightly cool, dark.
 */
export const BASE_LOOK = {
  /** A room lit by its own lamps (den, pachinko hall, sento): near black slate fog, a near white follow fill. */
  indoor: { fogColor: 0x14161b, fillColor: 0xf0e8e0 },
  /** A night exterior (streets, alleys, roofs): the night preset's navy fog is already calm. */
  outdoor: { fogColor: 0x131c2e, fillColor: 0xf0e8e0 },
  /** The rim in a room lit warm: a pale warm edge that reads as the lamps' without painting the rat orange. */
  rimWarm: 0xffd2a8,
} as const satisfies Record<string, unknown>;

/** The base problems of a region's look numbers, its rim colour and its grades (an empty list: the rule holds). Pure. */
export function baseLookProblems(where: string, o: { look?: RegionLook; rim?: number; grades?: ReadonlyArray<{ key: string; grade: Partial<Grade> }> }): string[] {
  const out: string[] = [];
  const layers: Array<[string, RegionLook]> = [];
  if (o.look) {
    const { times, weathers, past: _past, ...base } = o.look;
    layers.push(['', base]);
    for (const [k, v] of Object.entries(times ?? {})) if (k !== 'day' && v) layers.push([` times.${k}`, v]);
    for (const [k, v] of Object.entries(weathers ?? {})) if (v) layers.push([` weathers.${k}`, v]);
  }
  for (const [tag, l] of layers) {
    const fog = l.fogColor;
    if (fog !== undefined) {
      const c = chromaOf(fog);
      if (isWarmHue(c.hue) && c.chroma > BASE_COLOUR_LIMIT.fogRel * c.L) out.push(`${where}${tag}: warm fog colour ${hex(fog)} chroma ${(c.chroma / c.L).toFixed(3)} of its lightness, over ${BASE_COLOUR_LIMIT.fogRel} (use BASE_LOOK)`);
    }
    // The base layer's fill is the night preset's peach unless the look sets one.
    const fill = l.fillColor ?? (tag === '' ? LIGHTING_PRESETS.night.fillColor : undefined);
    if (fill !== undefined) {
      const c = chromaOf(fill);
      if (isWarmHue(c.hue) && c.chroma > BASE_COLOUR_LIMIT.fillChroma) out.push(`${where}${tag}: warm follow fill ${hex(fill)} chroma ${c.chroma.toFixed(3)} over ${BASE_COLOUR_LIMIT.fillChroma} (use BASE_LOOK)`);
    }
  }
  if (o.rim !== undefined) {
    const c = chromaOf(o.rim);
    if (isWarmHue(c.hue) && c.chroma > BASE_COLOUR_LIMIT.rimChroma) out.push(`${where}: warm rim ${hex(o.rim)} chroma ${c.chroma.toFixed(3)} over ${BASE_COLOUR_LIMIT.rimChroma} (use BASE_LOOK.rimWarm)`);
  }
  for (const { key, grade } of o.grades ?? []) {
    const t: GradeTint | undefined = grade.shadowTint;
    if (t && t.amount > BASE_GRADE_LIMIT.warmShadow && isFloodHue(chromaOf(t.color).hue)) out.push(`${where} ${key}: warm shadow tint ${t.color} ${t.amount} over ${BASE_GRADE_LIMIT.warmShadow} (the base must stay calm)`);
    if (grade.saturation !== undefined && grade.saturation > BASE_GRADE_LIMIT.saturation) out.push(`${where} ${key}: saturation ${grade.saturation} over ${BASE_GRADE_LIMIT.saturation}`);
  }
  return out;
}

/**
 * The regions audited against the base rule: P7-229 den, pachinko, sento; P7-230 every other story region and connector
 * (baseLook.test.ts holds each one's look numbers and grades to it; scenario hue_all holds their frames).
 */
export const BASE_LOOK_REGIONS = [
  'den',
  'pachinko',
  'sento',
  'ramen_kitchen',
  'shotengai',
  'back_alley',
  'gadoshita',
  'rooftops',
  'inari_shrine',
  'storm_drains',
  'koban',
  'kujo_facility',
  'harbor',
  'kurosawa_hq',
  'conn_den_kitchen',
  'conn_koban_alley',
  'conn_sento_drains',
  'conn_facility_harbor',
] as const;
