import type { RegionVariant } from '../../render/look';
import type { SocketName } from '../../actors/rat/ratModel';
import type { CosmeticId } from '../../actors/rat/cosmetics';
import type { RatVariantId } from '../../actors/rat/params';
import type { CatLook } from '../../actors/cat/catLook';
import { decalFor, TEXTURE_MATERIALS } from '../../data/materials';

/**
 * Art bench plan (pure data and math, no three, no DOM). Says which shots every delivered image gets, under which
 * lighting look, and where the camera stands. The region (`regions/art_bench.ts`) builds the stage, the overlay
 * (`overlay.ts`) draws the 2D parts (HUD strip, inventory grid, subtitle box, title panel), and
 * `harness/verify/scripts/art_bench.js` walks this plan with one page load per run.
 */

export type AssetKind = 'texture' | 'decal' | 'icon' | 'portrait' | 'keyart' | 'backdrop';

export function kindOfId(id: string): AssetKind | null {
  if (id.startsWith('tex_')) return 'texture';
  if (id.startsWith('decal_')) return 'decal';
  if (id.startsWith('icon_')) return 'icon';
  if (id.startsWith('portrait_')) return 'portrait';
  if (id.startsWith('keyart_')) return 'keyart';
  if (id.startsWith('backdrop_')) return 'backdrop';
  return null;
}

// ---------------------------------------------------------------------------------------------- looks

/** The game's own lighting looks the bench shows. night = the main look (night rain), day = pale overcast. */
export type LookName = 'night' | 'day' | 'dawn' | 'storm';

export const LOOKS: Record<LookName, Pick<RegionVariant, 'time' | 'weather'>> = {
  night: { time: 'night', weather: 'rain' },
  day: { time: 'day', weather: 'clear' },
  dawn: { time: 'dawn', weather: 'clear' },
  storm: { time: 'night', weather: 'storm' },
};

export const isLookName = (v: unknown): v is LookName => typeof v === 'string' && v in LOOKS;

// ---------------------------------------------------------------------------------------------- views

/** A planned shot: `view` is the full name used in the file (`art_<id>_<view>.png`), `base` the framing, `look` the lighting. */
export interface PlannedView {
  view: string;
  base: string;
  look: LookName;
}

const pv = (base: string, look: LookName): PlannedView => ({ view: `${base}_${look}`, base, look });

export type IconRole = 'hud' | 'gadget' | 'dish' | 'wardrobe';

/** Icons that are shop and wardrobe items. Each lists the 3D cosmetic the rat wears for it, or null (no 3D item yet). */
export interface WardrobeEntry {
  /** Cosmetic socket and maker id (`bandanaRed` is the red bandana, the stock `bandana` is Dobu-kai olive). */
  cosmetic: { slot: SocketName; id: CosmeticId } | null;
  /** Camera framing on the rat: the head for things worn on the face, the body otherwise. */
  frame: 'head' | 'body';
}

export const WARDROBE_ICONS: Record<string, WardrobeEntry> = {
  icon_sunglasses: { cosmetic: { slot: 'eyes', id: 'sunglasses' }, frame: 'head' },
  icon_gold_chain: { cosmetic: { slot: 'neck', id: 'chain' }, frame: 'body' },
  icon_cigarette: { cosmetic: { slot: 'mouth', id: 'cigarette' }, frame: 'head' },
  icon_toothpick: { cosmetic: { slot: 'mouth', id: 'toothpick' }, frame: 'head' },
  icon_bandana_red: { cosmetic: { slot: 'head', id: 'bandanaRed' }, frame: 'head' },
  icon_hachimaki: { cosmetic: { slot: 'head', id: 'hachimaki' }, frame: 'head' },
  icon_scarf_knit: { cosmetic: { slot: 'neck', id: 'scarfKnit' }, frame: 'body' },
  icon_fedora: { cosmetic: { slot: 'head', id: 'fedora' }, frame: 'head' },
  icon_rind_hat: { cosmetic: { slot: 'head', id: 'rindHat' }, frame: 'head' },
  icon_wax_hat_red: { cosmetic: { slot: 'head', id: 'rindHatRed' }, frame: 'head' },
  icon_rind_hat_smoked: { cosmetic: { slot: 'head', id: 'rindHatSmoked' }, frame: 'head' },
  icon_wax_hat_blue: { cosmetic: { slot: 'head', id: 'rindHatBlue' }, frame: 'head' },
  icon_eye_patch: { cosmetic: { slot: 'eyes', id: 'eyePatch' }, frame: 'head' },
  icon_leather_vest: { cosmetic: { slot: 'body', id: 'leatherVest' }, frame: 'body' },
  icon_haori_mini: { cosmetic: { slot: 'body', id: 'haoriMini' }, frame: 'body' },
  icon_aviators_gold: { cosmetic: { slot: 'eyes', id: 'aviatorsGold' }, frame: 'head' },
  icon_foil_tooth: { cosmetic: { slot: 'mouth', id: 'foilTooth' }, frame: 'head' },
  icon_silent_bell: { cosmetic: { slot: 'neck', id: 'silentBell' }, frame: 'body' },
};

export const GADGET_ICONS: readonly string[] = ['icon_thread_line', 'icon_pepper_pellet', 'icon_firecracker', 'icon_bottlecap_shield', 'icon_magnet_charm'];

export function iconRole(id: string): IconRole {
  if (id in WARDROBE_ICONS) return 'wardrobe';
  if (GADGET_ICONS.includes(id)) return 'gadget';
  if (id.startsWith('icon_dish_')) return 'dish';
  return 'hud';
}

/** Portraits whose character has a 3D rat in `actors/rat/params.ts` (the vs3d shot shows both). */
export const PORTRAIT_VARIANT: Record<string, RatVariantId | null> = {
  portrait_haru: 'haru',
  portrait_tetsu: 'tetsu',
  portrait_young_tetsu: 'young_tetsu',
  portrait_ginko: 'ginko',
  portrait_gonzo: 'gonzo',
  portrait_kobu: 'kobu',
  portrait_miso: null,
  portrait_denki: 'denki',
  portrait_karasu: null,
  portrait_shiro: null,
  // The six humans (B13 reference portraits for the 3D humans): no rat to put beside them.
  portrait_human_jogger: null,
  portrait_human_mori: null,
  portrait_human_night_cook: null,
  portrait_human_officer: null,
  portrait_human_shopkeeper: null,
  portrait_human_sweeper: null,
  // Chapter 2 (B17, B18): no 3D variant yet; map the Dobu-kai rats when their rat variants are built in P3.
  portrait_human_bagman: null,
  portrait_human_staff: null,
  portrait_human_customer: null,
  portrait_human_yakitori_master: null,
  portrait_human_drunk_salaryman: null,
  portrait_human_clerk: null,
  portrait_human_exterminator: null,
  portrait_human_maintenance: null,
  portrait_dobu_grunt: null,
  portrait_dobu_thief: null,
  // Chapter 3 (B23) and Chapter 4 (B28): no 3D variant mapped yet.
  portrait_dobu_sentry: null,
  portrait_dobu_envoy: null,
  portrait_dobu_swimmer: null,
  portrait_dobu_lieutenant: null,
  portrait_human_station_staff: null,
  portrait_human_commuter: null,
  portrait_kit_shiro: null,
  portrait_human_priest: null,
  portrait_human_shrine_helper: null,
  portrait_human_market_worker: null,
  portrait_human_forklift_driver: null,
  portrait_human_old_cook: null,
  portrait_human_attendant: null,
  portrait_human_bather: null,
  portrait_human_technician: null,
  portrait_human_dogcatcher: null,
  portrait_market_cat: null,
  // Chapter 2 festival (B5-ch2-portraits, M19): a human, so no rat beside it; its 3D human comes with M19.
  portrait_human_takoyaki_vendor: null,  // Chapter 5 (B-ch5 batches): costume portraits of the main rats sit beside their base 3D rat; humans and Shiro have none.
  portrait_tetsu_caged: 'tetsu',
  portrait_tetsu_rooftop: 'tetsu',
  portrait_tetsu_elder_peace: 'tetsu',
  portrait_ginko_oyabun: 'ginko',
  portrait_haru_wakagashira: 'haru',
  portrait_shiro_wet: null,
  portrait_human_kujo_staff: null,
  portrait_human_dock_worker: null,
  portrait_human_kurosawa: null,
  portrait_human_yakuza_guard: null,
};

/**
 * P4-006: portraits whose character is a 3D crow (`actors/crow`): the vs3d shot shows that model perched beside the card
 * (the rat variant map above stays rats only).
 */
export const PORTRAIT_CROW: Record<string, 'crow' | 'karasu'> = {
  portrait_karasu: 'karasu',
};

/**
 * P7-109: portraits whose character is a 3D cat (`actors/cat`): the vs3d shot shows that cat standing beside the card.
 * The values are `CatLook` ids (Shiro in the typhoon, portrait_shiro_wet, has a wet coat of its own and stays unmapped).
 */
export const PORTRAIT_CAT: Record<string, CatLook> = {
  portrait_shiro: 'shiro',
  portrait_kit_shiro: 'kit_shiro',
  portrait_market_cat: 'market',
};

/** Backdrop id to the look it belongs to (a night skyline is judged under night, a day one under day). */
export const BACKDROP_LOOK: Record<string, LookName> = {
  backdrop_city_night: 'night',
  backdrop_city_dawn: 'dawn',
  backdrop_city_day: 'day',
  backdrop_city_storm: 'storm',
  // P3-023: the railway past the shotengai's east exit (the region draws a procedural card until it is delivered).
  backdrop_gadoshita_tracks_night: 'night',
  // P4-020: the rooftops at dusk (M27); the art bench has no dusk look, night is the closest.
  backdrop_city_dusk: 'night',
  // Chapter 5: the harbor in the typhoon and in grey day rain, the skyline the morning after (M50).
  backdrop_harbor_night_storm: 'storm',
  backdrop_harbor_day_rain: 'day',
  backdrop_city_morning_washed: 'dawn',
};

/** Every shot one asset gets. The names are part of the contract: `art_<id>_<view>.png`. */
export function viewsFor(id: string): PlannedView[] {
  const kind = kindOfId(id);
  switch (kind) {
    case 'texture': {
      const out: PlannedView[] = [];
      for (const look of ['night', 'day'] as const) for (const base of ['floor_rat', 'floor_high', 'wall_rat', 'wall_high']) out.push(pv(base, look));
      const m = (TEXTURE_MATERIALS as Record<string, { prop?: unknown }>)[id];
      if (m?.prop) for (const look of ['night', 'day'] as const) out.push(pv('prop', look));
      return out;
    }
    case 'decal': {
      const out = [pv('asphalt', 'night'), pv('concrete', 'night'), pv('asphalt', 'day')];
      if (decalFor(id)?.surface === 'wall') out.push(pv('wall', 'night'), pv('wall', 'day'));
      return out;
    }
    case 'icon': {
      const role = iconRole(id);
      if (role === 'hud') return [pv('hud', 'night')];
      if (role === 'gadget') return [pv('hud', 'night'), pv('grid', 'night')];
      if (role === 'dish') return [pv('grid', 'night')];
      return [pv('wardrobe', 'night')];
    }
    case 'portrait':
      return [pv('subtitle', 'night'), pv('vs3d', 'night')];
    case 'keyart':
      return [pv('title_panel', 'night'), pv('card', 'night')];
    case 'backdrop': {
      const look = BACKDROP_LOOK[id] ?? 'night';
      return [pv('sky_rat', look), pv('sky_high', look)];
    }
    default:
      return [];
  }
}

/** Splits `floor_rat_night` into its framing and look. A bare framing (`floor_rat`) has no look. */
export function splitView(name: string): { base: string; look: LookName | null } {
  const i = name.lastIndexOf('_');
  const tail = i >= 0 ? name.slice(i + 1) : '';
  if (isLookName(tail)) return { base: name.slice(0, i), look: tail };
  return { base: name, look: null };
}

export const shotName = (id: string, view: string): string => `art_${id}_${view}`;

/** Extra overview shots that are not tied to one id (decal sheet, icon sheets). Names never start with an asset id. */
export const OVERVIEW_SHOTS: ReadonlyArray<{ name: string; base: string; look: LookName }> = [
  { name: 'art_decals_sheet_night', base: 'decal_sheet', look: 'night' },
  { name: 'art_decals_sheet_day', base: 'decal_sheet', look: 'day' },
];

// ---------------------------------------------------------------------------------------------- stage and cameras

/** The stage is a room corner: a 4 x 4 m floor patch with a wall along its back edge. Meters, +y up, floor top at y = 0. */
export const STAGE = {
  half: 2,
  wallZ: -2,
  wallHeight: 2.4,
  /** The floor and wall surface for views that do not name one. */
  defaultSurface: 'tex_concrete_wet',
  /** Rat height for "rat eye" shots (camera about 10 cm up). */
  ratEye: 0.1,
  /** The other heights shown: a standing human (1.5 m). */
  highEye: 1.5,
} as const;

export interface Pose {
  pos: [number, number, number];
  target: [number, number, number];
}

/** Camera poses for the texture views (floor and wall, rat height and 1.5 m). */
export const TEXTURE_POSES: Record<string, Pose> = {
  floor_rat: { pos: [0, STAGE.ratEye, 1.9], target: [0, 0.03, -1.2] },
  floor_high: { pos: [0, STAGE.highEye, 1.9], target: [0, 0, -0.5] },
  wall_rat: { pos: [0, STAGE.ratEye, -0.1], target: [0, 0.7, -2] },
  wall_high: { pos: [0, STAGE.highEye, 0.1], target: [0, 1.15, -2] },
};

/** The ordinary game frame behind HUD, subtitle and title shots: the rat on wet ground, seen from behind and above. */
export const FRAME_POSE: Pose = { pos: [0, 0.2, 1.15], target: [0, 0.07, 0.2] };

/** A prop of `size` (meters) at the stage prop spot: camera 3/4 from the front at rat height, far enough to see all of it. */
export const PROP_SPOT: [number, number] = [0, -0.6];
export function propPose(size: [number, number, number]): Pose {
  const big = Math.max(size[0], size[1], size[2]);
  const d = big * 1.6 + 0.3;
  const top = size[1];
  // A flat prop (a mat) is seen from above, otherwise it would be a sliver at rat height.
  if (top < 0.12) return { pos: [d * 0.3, Math.max(0.45, big * 0.45), PROP_SPOT[1] + d * 0.7], target: [0, 0, PROP_SPOT[1]] };
  return {
    pos: [d * 0.55, Math.max(STAGE.ratEye, top * 0.5), PROP_SPOT[1] + d * 0.85],
    target: [0, top * 0.45, PROP_SPOT[1]],
  };
}

/** A decal of `size` meters lying at the decal spot beside the reference rat; rat eye height, looking across at it. */
export const DECAL_SPOT: [number, number] = [0, -0.3];
export function groundDecalPose(size: number): Pose {
  const w = size + 0.45;
  const d = Math.max(0.32, w * 0.62);
  return { pos: [0.02, STAGE.ratEye + 0.02, DECAL_SPOT[1] + d], target: [-0.04, 0.0, DECAL_SPOT[1] - 0.04] };
}

/** A decal hung on the wall (centre `y` meters up); camera at rat height looking at it. */
export function wallDecalPose(size: number, y: number): Pose {
  const d = Math.max(0.55, size * 1.25 + 0.3);
  return { pos: [0.0, STAGE.ratEye, STAGE.wallZ + d], target: [0, y, STAGE.wallZ] };
}

/** Height of a wall decal's centre: small stickers sit at rat height, big pieces centred about 0.55 m up. */
export const wallDecalY = (size: number): number => Math.max(0.12 + size / 2, Math.min(0.6, size / 2 + 0.05));

/** The backdrop plane: far behind the wall, big enough that the whole view stays inside it. Meters. */
export const BACKDROP = { z: -26, width: 80, aspect: 1.5, bottomY: -10 } as const;

/** Sky views: low looking out over the floor patch (wall lowered to a parapet) or from 1.5 m. */
export const SKY_POSES: Record<string, Pose> = {
  sky_rat: { pos: [0, 0.14, 1.6], target: [0, 9, -26] },
  sky_high: { pos: [0, STAGE.highEye, 1.6], target: [0, 11, -26] },
};
export const SKY_PARAPET = 0.6;

/** Wardrobe and portrait comparison views of the rat (offsets from the rat at its spot, meters). */
export const RAT_SPOT: [number, number] = [0.0, 0.2];
export interface RatViewDef {
  offset: [number, number, number];
  look: [number, number, number];
}
export const RAT_VIEWS: Record<string, RatViewDef> = {
  head: { offset: [0.12, 0.085, 0.3], look: [0, 0.058, 0.06] },
  body: { offset: [0.3, 0.12, 0.36], look: [0, 0.05, 0] },
  front: { offset: [0, 0.075, 0.5], look: [0, 0.05, 0] },
};

/** Mock UI sizes in CSS pixels at the 1280 x 720 shot size (about 0.67 of a 1080p game). */
export const UI_SIZES = {
  hudIcon: 40,
  gridSlot: 72,
  gridIcon: 64,
  wardrobeCard: 176,
  hudZoom: 160,
} as const;
