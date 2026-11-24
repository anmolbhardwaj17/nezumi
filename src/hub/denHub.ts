import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import type { SaveStore } from '../meta/save';
import { loadDialogue, loadDialogueFile } from '../narrative/dialogueData';
import type { ColliderDesc } from '../physics/colliders';
import { capReflections, scaleReflections, skipInReflections } from '../render/puddle';
import { scaleRender } from '../render/quality';
import type { Interactable } from '../systems/interact';
import { createBriefingCard, type BriefingCard } from '../ui/den/briefingCard';
import { createDenHud, type DenHud } from '../ui/den/denHud';
import { createStovePicker, type StovePicker } from '../ui/den/stovePicker';
import { applyCook, buffText, newTips, stoveDishes } from '../meta/kitchen';
import type { Grade } from '../meta/save';
import { dishById, ingredientName } from '../systems/cooking/recipe';
import { DEN_ANCHORS, KEEPSAKE_SHELF, keepsakeSlot, STOVE, WARDROBE } from '../world/regions/den/layout';
import { KEEPSAKE_ICON, KEEPSAKE_REACH, keepsakeAt, keepsakeRecord, shelfKeepsakes, type ShelfKeepsake } from '../meta/keepsakes';
import { createKeepsakeTag, type KeepsakeTag } from '../ui/den/keepsakeTag';
import { buildKeepsakeShelf, type KeepsakeShelf } from './keepsakeShelf';
import { shopPrizes } from '../meta/cheeseSet';
import { buy, shopCosmetics, shopIngredients, equip, wardrobeSlots, type WardrobeSlot } from '../meta/shop';
import { createShopPage, type ShopPage } from '../ui/den/shopPage';
import { createWardrobePage, type WardrobePage } from '../ui/den/wardrobePage';
import { createWorkshopPage, type WorkshopPage } from '../ui/den/workshopPage';
import { buildUpgrade, equipGadget, heldParts, ownedGadgets, workshopGadgets, workshopOpen } from '../meta/workshop';
import type { MenuInput } from '../ui/menu/shell';
import { castMember, clanFor, ClanMember, memberLook, TALK_CLUTTER, type ClanId } from './clan';
import { ratShapeAhead } from '../actors/rat/ratShapeAhead';
import { resolveRatParams } from '../actors/rat/params';
import { buildDenAftermath } from './denAftermath';
import { markWardrobeSeen, nudgeWanted, untriedWearables, wardrobeGuide, type WardrobeGuide } from './wardrobeNudge';
import { WORKSHOP_SHOT, briefingFor, chapterBriefing, denClanIds, denGuests, denLook, type DenLook, GUEST_SPOTS, type DenGuest, DEN_CHAPTER_LINES, DEN_EVENT_DELAY, denStoryEvents, denTalkLines, finishedMissions, firstGinkoLine, missionSelectChapters, MISO_COOK_LINE, MISO_SHOP_LINES, misoShopLines, rankOf, chooseTwoShot, type DenSpeaker, faceAwayFrom, menuShots, SHOP_SHOT, WARDROBE_SHOT, type Briefing, type ChapterBriefing, type MenuShotSpec, type ShotPose } from './denHubLogic';

/** P7-114: the longest the hub waits for its bodies' workers (past it `populate` meshes the rest on the main thread). */
const BODIES_WAIT_MS = 1500;
/** The next animation frame (a timer where there is none: tests). */
const nextFrame = (): Promise<void> => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));
/** Where Haru arrives in the den hub (den/layout.ts `DEN_HUB.spawn`). */
export const HUB_SPAWN = 'hub_spawn';

/** What the den hub needs from the game (main.ts wires it; nothing here touches the loop or the regions directly). */
/**
 * P2B-003: High's pixel ratio share while the den hub is open (DPR 2: 2.0 becomes 1.5, Medium's pixel count; High keeps
 * its planar puddle, 2048 px shadows and rain). The den's lit walls and floor are most of the hub's GPU time (about 8 ms
 * of it at DPR 2), and they scale with the pixels.
 */
export const HUB_HIGH_RENDER_SCALE = 0.75;

export interface DenHubHost {
  bus: EventBus<GameEvents>;
  save: SaveStore;
  input: MenuInput;
  uiRoot: HTMLElement;
  hudRoot: HTMLElement;
  imageUrl(id: string): string | null;
  /** Ginko's portrait url, or null. */
  portraitUrl(speaker: string): string | null;
  /**
   * Loads the den in the hub look with Haru on `spawn`, behind the loading screen; `populate` runs under the same screen
   * right after the region is built (the clan models take a moment to build the first time).
   */
  loadDen(spawn: string, populate: () => Promise<void>): Promise<void>;
  addObject(o: import('three').Object3D): () => void;
  addInteractable(i: Interactable): () => void;
  addColliders(descs: readonly ColliderDesc[], tag: string): () => void;
  playerFeet(): Vec3Tuple | null;
  dialogue: { play(id: string): Promise<boolean>; readonly active: boolean };
  /** A story mission's def exists, and its first objective's text. */
  /** P5-053: `optional` the optional goal's text, `cheese` the hidden cheese count (the card's Extra line, the select's record). */
  mission(id: string): { built: boolean; firstObjective: string | null; optional?: string | null; cheese?: number | null };
  /** The card opens (true: pause the game, release the mouse) or closes (false: resume, swallow the confirm press). */
  setCardOpen(open: boolean): void;
  /** Start or replay a mission from the card (the card is closed first). */
  startMission(id: string): void;
  /** The sim clock (seconds), for the talk log. */
  now(): number;
  /** The view's width over height. */
  aspect(): number;
  /**
   * Whether a camera at `pos` looking at `target` is within `clearance` m of a wall (default 3 cm) or has a wall on the line
   * (RegionRuntime.cameraProbe).
   */
  cameraProbe(pos: Vec3Tuple, target: Vec3Tuple, clearance?: number): { inside: boolean; lineBlocked: boolean };
  /** A fixed camera (the talk two-shot), or null: back to the follow camera. */
  setTalkCamera(pose: ShotPose | null): void;
  /**
   * P2-016 hook: opens the cooking minigame for a dish (false when it cannot open). P2-017 calls it from the stove's Cook
   * entry (dish picker, ingredients) and applies the result (buff, cheese). `tips`: the step kinds whose Obaa Miso tip
   * shows (the first time each appears on this save); `onTip` runs when one does.
   */
  openCooking?(dishId: string, onDone: (result: { dish: string; grade: string; score: number } | null) => void, opts?: { tips?: readonly string[]; onTip?(kind: string): void }): boolean;
  /** P2-017: a dialogue's first line text (Obaa Miso's line over the stove's dish list), or null. */
  lineText?(id: string): Promise<string | null>;
  /** P2-027: a UI sound (the purchase jingle). */
  sfx?(id: string): void;
  /** P2-027: turns Haru where he stands (the wardrobe preview faces him into the room). */
  placePlayer?(feet: Vec3Tuple, yaw: number): void;
  /** P2-027: Haru's facing (radians, 0 faces +z). */
  playerYaw?(): number | null;
}

/** P2-017: the stove's Cook spot, on the floor in front of the bottle cap stove, east of where Obaa Miso stands. */
export const STOVE_SPOT: Vec3Tuple = [STOVE.cx + 0.17, 0.05, STOVE.cz + 0.36];
const STOVE_RADIUS = 0.28;

/** P2-027: Obaa Miso's shop: in front of her stall's counter on the south wall (den anchor `shop_stall`). */
const anchorSpot = (name: string, y = 0.05): Vec3Tuple => {
  const p = DEN_ANCHORS[name]?.pos;
  return [p?.[0] ?? 0, y, p?.[2] ?? 0];
};
export const SHOP_SPOT: Vec3Tuple = anchorSpot('shop_stall');
const SHOP_RADIUS = 0.3;
/** P2-027: the wardrobe in Haru's room (west room, den anchor `wardrobe`). */
export const WARDROBE_SPOT: Vec3Tuple = anchorSpot('wardrobe');
const WARDROBE_RADIUS = 0.3;
/** P3-018: Denki's workshop: in front of his bench in the east room (den anchor `denki_bench`, facing the bench). */
export const WORKSHOP_SPOT: Vec3Tuple = anchorSpot('denki_bench');
const WORKSHOP_RADIUS = 0.3;
/**
 * P6-005: the shelf's Mission select prompt sits this far off the shelf's front, slid along it with Haru (`stepShelf`), and
 * this high (under `INTERACT.heightReach`), so its pill stands on the wall over the top tier, never on the keepsakes.
 */
const SHELF_SPOT_OFF = 0.06;
const SHELF_SPOT_Y = 0.19;
const SHELF_RADIUS = 0.3;
/** P3-018: Denki's line over the workshop (CH2.json; shown until every upgrade of the gadgets Haru owns is built). */
const DENKI_WORKSHOP_LINE = 'CH2_den_denki';

/** Obaa Miso's line over the shop after a cosmetic is bought (the visit lines are denHubLogic `misoShopLines`). */
const MISO_SHOP_BOUGHT = 'CH1_den_miso_shop_4';
/** Haru's lines over the wardrobe: the first, and the sunglasses one once he wears them. */
const HARU_WARDROBE_LINE = 'CH1_den_wardrobe_1';
const HARU_SUNGLASSES_LINE = 'CH1_den_wardrobe_2';

/** A talk two-shot in use: for a spoken line (until it ends or Haru walks off) or for Ginko's open card. */
interface TalkCam {
  kind: 'line' | 'card';
  who: ClanId;
  from: Vec3Tuple;
  started: boolean;
  t: number;
}

/** The step kinds of a dish's recipe (items.json). */
const DISH_STEPS = (dishId: string): string[] => dishById(dishId)?.steps ?? [];

/** Haru walking this far from where the talk began ends the two-shot (m); a line that never starts ends it after this (s). */
const TALK_CAM_LEAVE = 0.25;
const TALK_CAM_MAX_SEC = 15;
/**
 * P3-021: a talk camera keeps this far (m) from any collider. With 3 cm the briefing two-shot stood 3.5 cm off the east
 * wall, inside the hatch's frame (a trim with no collider), and the card showed only the frame and the brick.
 */
const TALK_CAM_CLEARANCE = 0.1;

interface TalkRecord {
  who: DenSpeaker;
  dialogue: string | null;
  t: number;
}

/**
 * The den hub between missions (P2-026). Free roam in the den at night with the clan at their spots: Ginko by the hatch
 * opens the briefing card (next job, Start, Mission select), Obaa Miso at her stove and Tetsu on his mat say a line, a
 * small corner shows the rank and the cheese. Entered from the results ("Back to den") and the title's Continue; left
 * when a mission starts, the title is shown or any other region loads.
 */
export class DenHub {
  private active = false;
  private loading = false;
  private clan: ClanMember[] = [];
  /** P7-114: the clan and the raid's dressing built ahead under the loading screen, a frame each (`prebuild`), for `populate`. */
  private ready: { clan: ClanMember[]; aftermath: ReturnType<typeof buildDenAftermath> | null } | null = null;
  /** P5-009: Kobu and Denki when a scene due on this visit gives them lines (`denGuests`, `GUEST_SPOTS`). */
  private guests: Array<{ id: DenGuest; member: ClanMember }> = [];
  private removers: Array<() => void> = [];
  /** P6-010: how the den looks on this visit (raided, Tetsu home, Ginko's haori) and the raid dressing's debug view. */
  private look: DenLook = { raided: false, tetsuHome: true, ginkoHaori: false };
  private aftermath: (() => Record<string, unknown>) | null = null;
  /** P6-005: the keepsake shelf by Haru's nest, what is on it this visit, the one Haru stands at, and the prompt's spot. */
  private shelf: KeepsakeShelf | null = null;
  private shelfShown: ShelfKeepsake[] = [];
  private shelfAt: ShelfKeepsake | null = null;
  private readonly shelfSpot: Vec3Tuple = [KEEPSAKE_SHELF.front.x1 + SHELF_SPOT_OFF, SHELF_SPOT_Y, KEEPSAKE_SHELF.zNest];
  readonly keepsakeTag: KeepsakeTag;
  private readonly ginkoLines = new Map<string, string | null>();
  /** P4-017: Ginko's card text per job from its chapter file's `briefings` (CH3.json), loaded with her line. */
  private readonly briefCards = new Map<string, ChapterBriefing | null>();
  private briefingOpened = false;
  private readonly talks: TalkRecord[] = [];
  private talkCam: TalkCam | null = null;
  /** The last talk two-shot (debug `ui('den').talkCamera`): clutter points in its foreground (0: clear), robust and stable over Haru's stop slack (denHubLogic `chooseTwoShot`), candidate index, camera and Haru's feet. */
  private shot: { clutter: number; robust: boolean; stable: boolean; index: number; pos: Vec3Tuple; feet: Vec3Tuple } = { clutter: 0, robust: false, stable: false, index: -1, pos: [0, 0, 0], feet: [0, 0, 0] };
  readonly card: BriefingCard;
  readonly hud: DenHud;
  /** P2-017: the dish picker at Obaa Miso's stove. */
  readonly picker: StovePicker;
  /** A cook from the stove is open (the minigame runs over the hub). */
  private cooking: string | null = null;
  private misoCookLine: string | null = null;
  /** The last cook from the stove (debug `ui('den').lastCook`). */
  private lastCook: { dish: string; grade: string | null; cheese: number; consumed: string[]; tips: string[] } | null = null;
  /** P2-027: Obaa Miso's shop and the wardrobe. */
  readonly shop: ShopPage;
  readonly wardrobe: WardrobePage;
  /** Line texts (CH1.json) for the shop and the wardrobe, by dialogue id, once loaded. */
  private readonly lineTexts = new Map<string, string | null>();
  private shopLine: string | null = null;
  private shopVisits = 0;
  private wardrobeLine: string = HARU_WARDROBE_LINE;
  /** Purchases this session (debug `ui('den').shop.purchases`): item, cost, cheese left, the sound played. */
  private readonly purchases: Array<{ id: string; spent: number; cheese: number; sfx: string }> = [];
  /** P2-160: den story events due this visit (event names), when the visit began (sim s), and the ones fired (debug). */
  private pendingEvents: string[] = [];
  private enteredAt = 0;
  private readonly firedEvents: Array<{ event: string; dialogue: string; t: number }> = [];
  /** P2-153: a cosmetic was bought on this visit (the wardrobe nudge then comes before Ginko's job). */
  private boughtThisVisit = false;
  /** P3-018: Denki's workshop at his bench, and the upgrades built this session (debug `ui('den').workshop.built`). */
  readonly workshop: WorkshopPage;
  private readonly upgradesBuilt: Array<{ id: string; spent: number; used: string[]; cheese: number; sfx: string }> = [];
  /** The shop or wardrobe camera in use (debug), or null. */
  private preview: { pose: ShotPose; yaw: number; index: number } | null = null;

  constructor(private readonly host: DenHubHost) {
    this.card = createBriefingCard(host.uiRoot, {
      input: host.input,
      portraitUrl: () => host.portraitUrl('ginko'),
      briefing: () => this.briefing(),
      chapters: () => missionSelectChapters(this.host.save.get(), (id) => this.host.mission(id).built, (id) => this.host.mission(id).cheese ?? null),
      onStart: (id) => this.launch(id),
      onReplay: (id) => this.launch(id),
      onClose: () => this.closeCard(),
    });
    this.hud = createDenHud(host.hudRoot, host.imageUrl);
    this.keepsakeTag = createKeepsakeTag(host.hudRoot);
    this.picker = createStovePicker(host.uiRoot, {
      input: host.input,
      portraitUrl: () => host.portraitUrl('miso'),
      dishes: () => stoveDishes(host.save.get()),
      ingredientName,
      buffText,
      line: () => this.misoCookLine,
      pantry: () => Object.entries(host.save.get().ingredients).map(([id, n]) => (n > 1 ? `${ingredientName(id)} x${n}` : ingredientName(id))),
      onCook: (dish) => {
        this.closePicker();
        this.cook(dish);
      },
      onLeave: () => this.closePicker(),
    });
    this.shop = createShopPage(host.uiRoot, {
      input: host.input,
      portraitUrl: () => host.portraitUrl('miso'),
      imageUrl: (id) => host.imageUrl(id),
      cheese: () => host.save.get().cheese,
      cosmetics: () => shopCosmetics(host.save.get()),
      ingredients: () => shopIngredients(host.save.get(), this.chapter()),
      prizes: () => shopPrizes(host.save.get(), this.chapter()),
      line: () => (this.shopLine ? (this.lineTexts.get(this.shopLine) ?? null) : null),
      onBuy: (id) => void this.purchase(id),
      onLeave: () => this.closeShop(),
    });
    this.wardrobe = createWardrobePage(host.uiRoot, {
      input: host.input,
      portraitUrl: () => host.portraitUrl('haru'),
      imageUrl: (id) => host.imageUrl(id),
      slots: () => wardrobeSlots(host.save.get()),
      line: () => this.lineTexts.get(this.wardrobeLine) ?? null,
      onEquip: (slot, item) => void this.wear(slot, item),
      onDone: () => this.closeWardrobe(),
    });
    this.workshop = createWorkshopPage(host.uiRoot, {
      input: host.input,
      portraitUrl: () => host.portraitUrl('denki'),
      imageUrl: (id) => host.imageUrl(id),
      cheese: () => host.save.get().cheese,
      parts: () => heldParts(host.save.get()),
      gadgets: () => workshopGadgets(host.save.get()),
      line: () => {
        const s = host.save.get();
        const open = workshopGadgets(s).some((g) => g.upgrades.some((u) => u.state !== 'built'));
        return open ? (this.lineTexts.get(DENKI_WORKSHOP_LINE) ?? null) : null;
      },
      onUpgrade: (id) => void this.upgrade(id),
      onEquip: (id) => void this.equipGadget(id),
      onLeave: () => this.closeWorkshop(),
    });
    // Any other region load (a mission start, a debug load, a walk through a link) ends the hub.
    host.bus.on('region:loaded', () => {
      if (!this.loading) this.exit();
    });
    host.bus.on('mission:event', (e) => {
      if (e.type === 'start') this.exit();
    });
  }

  get isActive(): boolean {
    return this.active;
  }

  /** A hub menu is open (Ginko's card, the stove's dish picker, the shop or the wardrobe): the game is paused under it. */
  get cardVisible(): boolean {
    return this.card.visible || this.picker.visible || this.shop.visible || this.wardrobe.visible || this.workshop.visible;
  }

  /** Escape, B or Start over a hub menu: one page back on the card, or closes the picker, the shop or the wardrobe. */
  back(): void {
    if (this.picker.visible) this.picker.back();
    else if (this.shop.visible) this.shop.back();
    else if (this.wardrobe.visible) this.wardrobe.back();
    else if (this.workshop.visible) this.workshop.back();
    else if (this.card.visible) this.card.back();
  }

  /** Per frame: device glyphs on the hub menus. */
  tickMenus(): void {
    this.card.shell.tick();
    this.picker.shell.tick();
    this.shop.shell.tick();
    this.wardrobe.shell.tick();
    this.workshop.shell.tick();
  }

  /** Loads the den hub (from the results' Back to den or the title's Continue). */
  async enter(): Promise<void> {
    this.exit();
    this.loading = true;
    // P7-114: the clan's and the guests' bodies are meshed in workers while the den loads (on the main thread `populate`
    // was one 1 s task under the loading screen: the bar stood still).
    const shapes = this.bodiesAhead();
    try {
      await this.host.loadDen(HUB_SPAWN, async () => {
        await this.prepareBriefing();
        await Promise.race([shapes, new Promise<void>((r) => setTimeout(r, BODIES_WAIT_MS))]);
        await this.prebuild();
        this.populate();
      });
    } finally {
      this.loading = false;
    }
  }

  /**
   * P7-114: the clan members and the raid's dressing `populate` places, built now with a frame between each (together they
   * were a 0.4 to 0.7 s task under the loading screen, after the den's swap).
   */
  private async prebuild(): Promise<void> {
    const save = this.host.save.get();
    const look = denLook(save);
    await nextFrame();
    const clan: ClanMember[] = [];
    for (const spec of clanFor(denClanIds(save), look)) {
      // Each outfit piece in a frame of its own (a haori is 0.3 s under load), then the body that wears it.
      const pieces: typeof spec.cosmetics = [];
      for (const [slot, make] of spec.cosmetics) {
        const piece = make();
        pieces.push([slot, () => piece]);
        await nextFrame();
      }
      clan.push(new ClanMember({ ...spec, cosmetics: pieces }));
      await nextFrame();
    }
    const aftermath = look.raided ? buildDenAftermath() : null;
    if (aftermath) await nextFrame();
    this.ready = { clan, aftermath };
  }

  /** P7-114: the bodies `populate` will make (the clan, the visit's guests), meshed in workers now. */
  private bodiesAhead(): Promise<unknown> {
    const save = this.host.save.get();
    const looks = [...clanFor(denClanIds(save), denLook(save)).map((c) => c.look), ...denGuests(denStoryEvents(save)).map((id) => memberLook(id))];
    return Promise.all(looks.map((l) => (l ? ratShapeAhead(resolveRatParams(typeof l === 'string' ? l : { ...l })) : Promise.resolve(false)))).catch(() => undefined);
  }

  /** Leaves the hub: the clan, the talk spots, the corner and the card go. Safe to call when not in the hub. */
  exit(): void {
    // A talk prompt in focus goes with the hub (the HUD also drops it on region:loaded).
    if (this.active) this.host.bus.emit('interact:focus', { id: null, prompt: null });
    if (this.card.visible) this.closeCard();
    if (this.picker.visible) this.closePicker();
    if (this.shop.visible) this.closeShop();
    if (this.wardrobe.visible) this.closeWardrobe();
    if (this.workshop.visible) this.closeWorkshop();
    this.releaseCamera();
    for (const r of this.removers.splice(0)) r();
    for (const c of this.clan.splice(0)) c.dispose();
    for (const g of this.guests.splice(0)) g.member.dispose();
    this.shelf = null;
    this.shelfAt = null;
    this.keepsakeTag.update(null);
    this.hud.setVisible(false);
    this.active = false;
  }

  /** One fixed sim step: the clan's idle life. */
  step(dt: number): void {
    if (!this.active) return;
    this.storyEvents();
    const feet = this.host.playerFeet();
    // P7-293: a talk two-shot or a spoken line owns the clan's heads (their idle head life fades out, the breath stays).
    const shot = this.host.dialogue.active || this.talkCam !== null;
    for (const c of this.clan) c.step(dt, feet, shot);
    for (const g of this.guests) g.member.step(dt, feet, shot);
    this.stepShelf(feet);
    const cam = this.talkCam;
    if (cam?.kind === 'line') {
      if (this.host.dialogue.active) cam.started = true;
      const moved = feet ? Math.hypot(feet[0] - cam.from[0], feet[2] - cam.from[2]) : 0;
      if ((cam.started && !this.host.dialogue.active) || moved > TALK_CAM_LEAVE || this.host.now() - cam.t > TALK_CAM_MAX_SEC) this.releaseCamera();
    }
  }

  /**
   * P6-005: the Mission select prompt's spot follows Haru along the shelf, and the keepsake he stands at gets the ring and
   * the label (its name, its mission, the best grade). A menu or a spoken line takes the label away, never the shelf's state.
   */
  private stepShelf(feet: Vec3Tuple | null): void {
    if (!this.shelf || !feet) return;
    const S = KEEPSAKE_SHELF;
    this.shelfSpot[2] = Math.min(S.zNest, Math.max(S.zFar, feet[2]));
    const near = feet[1] < 0.2 && feet[0] - S.front.x1 < KEEPSAKE_REACH.front && !this.cardVisible && !this.host.dialogue.active;
    const k = near ? keepsakeAt(this.shelfShown, feet[2], (slot) => keepsakeSlot(slot).z, this.shelfAt?.slot ?? null) : null;
    if (k?.slot !== this.shelfAt?.slot) this.shelf.focus(k ? k.slot : null);
    this.shelfAt = k;
  }

  /**
   * P2-160: plays the first due den story event (denHubLogic DEN_STORY_EVENTS) once Haru has had DEN_EVENT_DELAY s of free
   * roam and nothing else talks or is open: marks it seen on the save (once ever), emits `den:event`, plays its line.
   */
  private storyEvents(): void {
    const next = this.pendingEvents[0];
    if (!next || this.host.now() - this.enteredAt < DEN_EVENT_DELAY) return;
    if (this.cardVisible || this.cooking !== null || this.host.dialogue.active) return;
    this.pendingEvents.shift();
    const e = denStoryEvents(this.host.save.get()).find((x) => x.event === next);
    if (!e) return;
    this.host.save.update((d) => {
      if (!d.eventsSeen.includes(e.event)) d.eventsSeen.push(e.event);
    });
    this.firedEvents.push({ event: e.event, dialogue: e.dialogue, t: this.host.now() });
    this.host.bus.emit('den:event', { type: e.event });
    void loadDialogue(e.dialogue).then((ok) => {
      if (!ok || !this.active) return;
      this.talks.push({ who: e.who, dialogue: e.dialogue, t: this.host.now() });
      void this.host.dialogue.play(e.dialogue);
    });
  }

  /** Per frame: the corner shows while the HUD does (never over a menu). */
  frame(hudOn: boolean): void {
    const on = this.active && hudOn;
    this.hud.setVisible(on);
    this.frameShelf(on);
    if (!on) return;
    const s = this.host.save.get();
    const b = this.briefing();
    const nudge = this.wardrobeNudge();
    const hint = nudge ? nudge.text : b.id ? (b.built ? 'Talk to Ginko for your next job' : 'Next job coming soon') : null;
    this.hud.update({ rank: rankOf(s).title, cheese: s.cheese, hint });
  }

  /** Per frame: the shelf's label, while the HUD shows. */
  private frameShelf(on: boolean): void {
    const k = on ? this.shelfAt : null;
    const art = k ? KEEPSAKE_ICON[k.id] : undefined;
    this.keepsakeTag.update(k ? { name: k.name, mission: keepsakeRecord(k).title, grade: keepsakeRecord(k).grade, icon: art ? this.host.imageUrl(art) : null } : null);
  }

  /**
   * P2-153: the nudge toward the wardrobe (corner hint line and world marker), or null: something new to wear that has not
   * been seen in the wardrobe, and no unopened job card comes first (unless it was bought on this visit). East of the
   * drawer chest it points at the drawer slot (the way into Haru's room), past it at the wardrobe.
   */
  private wardrobeNudge(): WardrobeGuide | null {
    if (!this.active) return null;
    const s = this.host.save.get();
    const b = this.briefing();
    if (!nudgeWanted({ untried: untriedWearables(s).length, jobWaiting: !!b.id && !this.briefingOpened, boughtThisVisit: this.boughtThisVisit })) return null;
    return wardrobeGuide(this.host.playerFeet());
  }

  /**
   * The world marker points at Ginko until the briefing has been opened once this visit (a new job is waiting), or along
   * the way to the wardrobe while the wardrobe nudge is on (P2-153).
   */
  markerTarget(): Vec3Tuple | null {
    if (!this.active || this.cardVisible) return null;
    const nudge = this.wardrobeNudge();
    if (nudge) {
      // At the wardrobe the Wardrobe prompt takes over; at the slot's mouth the marker would sit on Haru.
      const feet = this.host.playerFeet();
      const near = nudge.leg === 'room' ? WARDROBE_RADIUS : 0.15;
      if (feet && Math.hypot(feet[0] - nudge.target[0], feet[2] - nudge.target[2]) < near) return null;
      return nudge.target;
    }
    if (this.briefingOpened) return null;
    const g = this.clan.find((c) => c.spec.id === 'ginko');
    if (!g || !this.briefing().id) return null;
    // In talk reach the prompt takes over.
    const feet = this.host.playerFeet();
    if (feet && Math.hypot(feet[0] - g.spec.pos[0], feet[2] - g.spec.pos[2]) < g.spec.talkRadius) return null;
    return g.talkPoint();
  }

  /** Opens Ginko's briefing card (Talk to Ginko; debug `ui('den', {card: true})`). */
  openCard(): void {
    if (!this.active || this.card.visible) return;
    this.briefingOpened = true;
    this.frameTalk('ginko', 'card');
    this.host.setCardOpen(true);
    this.card.show();
  }

  /** P6-005: Mission select from the keepsake shelf (no talk camera: Ginko is not there). */
  openSelect(): void {
    if (!this.active || this.card.visible) return;
    this.host.setCardOpen(true);
    this.card.showSelect();
  }

  briefing(): Briefing {
    return briefingFor(this.host.save.get(), (id) => ({ ...this.host.mission(id), ginkoLine: this.ginkoLines.get(id) ?? null, card: this.briefCards.get(id) ?? null }));
  }

  describe(): Record<string, unknown> {
    const s = this.host.save.get();
    const b = this.briefing();
    return {
      active: this.active,
      spawn: HUB_SPAWN,
      clan: this.clan.map((c) => ({ id: c.spec.id, name: c.spec.name, pos: c.spec.pos, yaw: c.spec.yaw, talk: c.talkPoint(), radius: c.spec.talkRadius })),
      guests: this.guests.map((g) => ({ id: g.id, pos: g.member.spec.pos, yaw: g.member.spec.yaw })),
      // P6-010: the den's look by progress and the raid dressing (null when the den is not raided).
      look: { ...this.look, ginkoBody: this.clan.find((c) => c.spec.id === 'ginko')?.model.cosmeticIn('body')?.object.name ?? null, tetsuBody: this.clan.find((c) => c.spec.id === 'tetsu')?.model.cosmeticIn('body')?.object.name ?? null },
      aftermath: this.aftermath ? this.aftermath() : null,
      // P6-005: the shelf: what stands on it, the one Haru is at, the label on screen.
      shelf: { spot: this.shelfSpot, radius: SHELF_RADIUS, keepsakes: this.shelfShown.map((k) => ({ id: k.id, mission: k.mission, name: k.name, grade: k.grade, slot: k.slot, pos: keepsakeSlot(k.slot) })), at: this.shelfAt?.id ?? null, tag: this.keepsakeTag.describe(), mesh: this.shelf?.describe() ?? null },
      next: b,
      finished: finishedMissions(s, (id) => this.host.mission(id).built).map((m) => m.id),
      select: missionSelectChapters(s, (id) => this.host.mission(id).built).map((c) => ({ n: c.n, done: c.done, total: c.total, missions: c.missions.map((m) => m.id) })),
      storyEvents: { pending: this.pendingEvents, fired: this.firedEvents.slice(-8), seen: [...s.eventsSeen] },
      rank: rankOf(s),
      cheese: s.cheese,
      card: this.card.describe(),
      corner: this.hud.describe(),
      marker: this.markerTarget(),
      talkCamera: this.talkCam ? { kind: this.talkCam.kind, who: this.talkCam.who, ...this.shot } : null,
      talks: this.talks.slice(-12),
      stove: { spot: STOVE_SPOT, radius: STOVE_RADIUS, picker: this.picker.describe(), cooking: this.cooking, lastCook: this.lastCook, dishes: stoveDishes(s), pantry: { ...s.ingredients }, buff: s.buff, tipsSeen: [...s.tipsSeen] },
      shop: { spot: SHOP_SPOT, radius: SHOP_RADIUS, page: this.shop.describe(), purchases: this.purchases.slice(-12), owned: [...s.cosmetics.owned] },
      workshop: { spot: WORKSHOP_SPOT, radius: WORKSHOP_RADIUS, open: workshopOpen(s), page: this.workshop.describe(), built: this.upgradesBuilt.slice(-12), parts: { ...s.parts }, gadgets: { owned: [...s.gadgets.owned], equipped: s.gadgets.equipped, upgrades: { ...s.gadgets.upgrades } }, preview: this.preview },
      wardrobe: { spot: WARDROBE_SPOT, radius: WARDROBE_RADIUS, page: this.wardrobe.describe(), slots: wardrobeSlots(s).map((w) => ({ slot: w.slot, equipped: w.equipped, options: w.options.map((o) => o.item) })), equipped: { ...s.cosmetics.equipped }, preview: this.preview },
      // P2-153: the wardrobe nudge (null when off) and the owned wearables not seen in the wardrobe yet.
      wardrobeNudge: this.wardrobeNudge(),
      untried: untriedWearables(s),
    };
  }

  /** Ginko's first line of the next job, read from its dialogue file before the card can open (and Miso's stove line). */
  private async prepareBriefing(): Promise<void> {
    // P2-027: the shop's and the wardrobe's lines load on the side (the pages show them once they are in).
    if (this.host.lineText) {
      const chapterShop = DEN_CHAPTER_LINES.filter((l) => l.kind === 'shop').map((l) => l.dialogue);
      for (const id of [...chapterShop, ...MISO_SHOP_LINES, MISO_SHOP_BOUGHT, HARU_WARDROBE_LINE, HARU_SUNGLASSES_LINE, DENKI_WORKSHOP_LINE]) {
        if (this.lineTexts.has(id)) continue;
        this.lineTexts.set(id, null);
        void this.host.lineText(id).then((t) => {
          this.lineTexts.set(id, t);
          if (this.shop.visible) this.shop.refresh();
          if (this.wardrobe.visible) this.wardrobe.refresh();
          if (this.workshop.visible) this.workshop.refresh();
        });
      }
    }
    // Obaa Miso's line over the stove's dish list loads on the side (the picker shows it once it is in).
    if (this.misoCookLine === null && this.host.lineText) {
      void this.host.lineText(MISO_COOK_LINE).then((t) => {
        this.misoCookLine = t;
      });
    }
    const b = this.briefing();
    if (!b.id) return;
    const id = b.id;
    // P4-017: the chapter file's card text (Chapter 3 has one per core job) loads with Ginko's line.
    const jobs: Array<Promise<void>> = [];
    if (!this.briefCards.has(id) && b.chapter !== null) jobs.push(loadDialogueFile(`CH${b.chapter}`).then((f) => void this.briefCards.set(id, chapterBriefing(f, id))));
    if (!this.ginkoLines.has(id)) jobs.push(loadDialogueFile(id).then((f) => void this.ginkoLines.set(id, firstGinkoLine(f))));
    await Promise.all(jobs);
  }

  private populate(): void {
    this.briefingOpened = false;
    this.boughtThisVisit = false;
    this.pendingEvents = denStoryEvents(this.host.save.get()).map((e) => e.event);
    this.enteredAt = this.host.now();
    // P6-010: the den after the raid (GAME.md "Den after the raid"): from M41 done until the ending Tetsu is gone (his mat
    // empty) and the raid's damage lies over the den (gas residue, knocked over bowls); Ginko wears his haori after the ending.
    const save = this.host.save.get();
    this.look = denLook(save);
    const ready = this.ready;
    this.ready = null;
    this.clan = ready?.clan ?? clanFor(denClanIds(save), this.look).map((spec) => new ClanMember(spec));
    this.aftermath = null;
    if (!this.look.raided) ready?.aftermath?.dispose();
    if (this.look.raided) {
      const dressing = ready?.aftermath ?? buildDenAftermath();
      this.removers.push(this.host.addObject(dressing.object), skipInReflections(dressing.object), () => dressing.dispose());
      this.aftermath = dressing.describe;
    }
    // P6-005: Haru's keepsake shelf by his nest, also the mission select point. It stands untouched through the raid (decisions.md).
    this.shelfShown = shelfKeepsakes(save);
    const shelf = buildKeepsakeShelf(this.shelfShown);
    this.shelf = shelf;
    this.removers.push(this.host.addObject(shelf.object), skipInReflections(shelf.object), () => shelf.dispose(), this.host.addColliders(shelf.colliders, 'hub_shelf'));
    this.removers.push(
      this.host.addInteractable({
        id: 'hub_shelf',
        kind: 'generic',
        pos: this.shelfSpot,
        radius: SHELF_RADIUS,
        prompt: 'Mission select',
        anyFacing: true,
        weak: true,
        enabled: () => this.active && !this.cardVisible && this.cooking === null && !this.host.dialogue.active && this.shelfShown.length > 0,
        use: () => this.openSelect(),
      }),
    );
    for (const c of this.clan) {
      this.removers.push(this.host.addObject(c.object));
      // Not in the planar puddle reflections: three rats drawn again per puddle broke the High budget (1.40 M triangles).
      this.removers.push(skipInReflections(c.object));
      this.removers.push(
        this.host.addInteractable({
          id: `hub_talk_${c.spec.id}`,
          kind: 'generic',
          pos: c.talkPoint(),
          radius: c.spec.talkRadius,
          prompt: `Talk to ${c.spec.name}`,
          enabled: () => this.active && !this.card.visible && !this.host.dialogue.active,
          use: () => this.talk(c.spec.id),
        }),
      );
    }
    // P5-009: a scene's guests (Kobu, Denki) stand at their den spots for the visit, so their lines are said in person.
    for (const id of denGuests(denStoryEvents(this.host.save.get()))) {
      const member = castMember(id);
      if (!member) continue;
      const spot = GUEST_SPOTS[id];
      member.place(spot.pos, spot.yaw);
      this.guests.push({ id, member });
      this.removers.push(this.host.addObject(member.object), skipInReflections(member.object));
    }
    this.removers.push(this.host.addColliders([...this.clan, ...this.guests.map((g) => g.member)].map((c) => c.collider()), 'hub_clan'));
    // P2-017: the stove's Cook spot opens the dish picker.
    this.removers.push(
      this.host.addInteractable({
        id: 'hub_stove',
        kind: 'generic',
        pos: STOVE_SPOT,
        radius: STOVE_RADIUS,
        prompt: 'Cook',
        anyFacing: true,
        enabled: () => this.active && !this.cardVisible && this.cooking === null && !this.host.dialogue.active && this.host.openCooking !== undefined,
        use: () => this.openPicker(),
      }),
    );
    // P2-027: Obaa Miso's shop at her stall, and the wardrobe in Haru's room.
    this.removers.push(
      this.host.addInteractable({
        id: 'hub_shop',
        kind: 'generic',
        pos: SHOP_SPOT,
        radius: SHOP_RADIUS,
        prompt: 'Shop',
        anyFacing: true,
        enabled: () => this.active && !this.cardVisible && this.cooking === null && !this.host.dialogue.active,
        use: () => this.openShop(),
      }),
      this.host.addInteractable({
        id: 'hub_wardrobe',
        kind: 'generic',
        pos: WARDROBE_SPOT,
        radius: WARDROBE_RADIUS,
        prompt: 'Wardrobe',
        anyFacing: true,
        enabled: () => this.active && !this.cardVisible && this.cooking === null && !this.host.dialogue.active,
        use: () => this.openWardrobe(),
      }),
      // P3-018: Denki's workshop at his bench, once he has something to show (a gadget owned or a part found).
      this.host.addInteractable({
        id: 'hub_workshop',
        kind: 'generic',
        pos: WORKSHOP_SPOT,
        radius: WORKSHOP_RADIUS,
        prompt: 'Workshop',
        anyFacing: true,
        enabled: () => this.active && !this.cardVisible && this.cooking === null && !this.host.dialogue.active && workshopOpen(this.host.save.get()),
        use: () => this.openWorkshop(),
      }),
    );
    // With the clan in view, two puddles reflecting the den still came to 1.06 M triangles on High: one reflection a frame
    // (the puddles take turns) keeps the hub under the 1.0 M budget.
    this.removers.push(capReflections(1));
    // P2B-003: the hub sat in the GPU warning band on High at DPR 2 (17 to 21 ms): its puddle reflection at half the
    // target edge and High's pixel ratio a little lower while the hub is open (the clan's fur is the most pixels).
    this.removers.push(scaleReflections(0.5));
    this.removers.push(scaleRender('high', HUB_HIGH_RENDER_SCALE));
    // P2-144: the crate lid over the drain (den/layout.ts HUB_PLANK), so the walk to Miso does not drop into the trench.
    this.host.bus.emit('den:plank', { on: true });
    this.removers.push(() => this.host.bus.emit('den:plank', { on: false }));
    this.active = true;
  }

  private talk(who: ClanId): void {
    if (who === 'ginko') {
      this.talks.push({ who, dialogue: null, t: this.host.now() });
      this.openCard();
      return;
    }
    void (async () => {
      // P2-017: once she has taught a dish, Obaa Miso invites Haru to cook instead of shooing him off the stove. P3-021: a
      // chapter's own line comes first (denHubLogic DEN_CHAPTER_LINES).
      const ids = denTalkLines(this.host.save.get(), who);
      for (const id of ids) {
        if (!(await loadDialogue(id))) continue;
        this.talks.push({ who, dialogue: id, t: this.host.now() });
        this.frameTalk(who, 'line');
        await this.host.dialogue.play(id);
        return;
      }
      this.talks.push({ who, dialogue: null, t: this.host.now() });
    })();
  }

  private closeCard(): void {
    if (!this.card.visible) return;
    this.card.hide();
    if (this.talkCam?.kind === 'card') this.releaseCamera();
    this.host.setCardOpen(false);
  }

  /**
   * The talk two-shot: Haru and the speaker side by side in view (the follow camera behind Haru hides whoever he faces).
   * For the card the pair sits left of centre, clear of the card on the right (wide screens only).
   */
  private frameTalk(who: ClanId, kind: TalkCam['kind']): void {
    const feet = this.host.playerFeet();
    const c = this.clan.find((m) => m.spec.id === who);
    // Only a pair standing together (a debug card opened from across the room keeps the follow camera).
    if (!feet || !c || Math.hypot(feet[0] - c.spec.pos[0], feet[2] - c.spec.pos[2]) > 1) return;
    const aspect = this.host.aspect();
    // The card covers the right half on wide screens: a wider shot with the pair left of it.
    const wide = kind === 'card' && aspect > 1.2;
    // P2-148: the first pose the walls leave open that stays clear (no nest or pup between the camera and the pair, both rats
    // framed) for any stop within 0.1 m of Haru's feet (`chooseTwoShot` tiers: stable, robust, clear, least clutter).
    // Both rats whole on screen; for the card, left of it (it starts at about half the width).
    const choice = chooseTwoShot(feet, c.spec.pos, wide ? { aspect, screenX: 0.27, side: 1, back: 0 } : { aspect }, {
      aspect,
      band: wide ? [0.03, 0.49] : [0.06, 0.94],
      clutter: TALK_CLUTTER,
      blocked: (p) => {
        const probe = this.host.cameraProbe(p.pos, p.target, TALK_CAM_CLEARANCE);
        return probe.inside || probe.lineBlocked;
      },
    });
    if (!choice) return;
    this.shot = { clutter: choice.clutter, robust: choice.robust, stable: choice.stable, index: choice.index, pos: choice.pose.pos, feet: [...feet] };
    this.host.setTalkCamera(choice.pose);
    this.talkCam = { kind, who, from: [...feet], started: false, t: this.host.now() };
  }

  private releaseCamera(): void {
    if (!this.talkCam) return;
    this.talkCam = null;
    this.host.setTalkCamera(null);
  }

  /** Opens the stove's dish picker (the stove's Cook prompt; debug `ui('den', {stove: true})`). */
  openPicker(): void {
    if (!this.active || this.cardVisible || this.cooking !== null) return;
    this.frameTalk('miso', 'card');
    this.host.setCardOpen(true);
    this.picker.show();
  }

  private closePicker(): void {
    if (!this.picker.visible) return;
    this.picker.hide();
    if (this.talkCam?.kind === 'card') this.releaseCamera();
    this.host.setCardOpen(false);
  }

  /**
   * Cooks a dish at Obaa Miso's stove (P2-016 hook, P2-017 rules; from the picker, debug `ui('den', {cook: dishId})`). Only
   * a dish the pantry can pay for opens. Obaa Miso's tip shows for each step kind the save has not seen yet. Done uses the
   * ingredients, sets the dish buff for the next mission and pays the grade's cheese (`applyCook`); Leave changes nothing.
   * Emits `cook:done` (a cook objective completes with the grade).
   */
  cook(dishId: string): boolean {
    if (!this.active || this.cardVisible || this.cooking !== null || !this.host.openCooking) return false;
    const save = this.host.save.get();
    const dish = stoveDishes(save, [dishId]).find((d) => d.id === dishId);
    if (!dish?.cookable) return false;
    const tips = newTips(DISH_STEPS(dishId), save.tipsSeen);
    const shown: string[] = [];
    const ok = this.host.openCooking(
      dishId,
      (r) => {
        this.cooking = null;
        if (!r) {
          this.lastCook = { dish: dishId, grade: null, cheese: 0, consumed: [], tips: shown };
          this.talks.push({ who: 'miso', dialogue: `left ${dishId}`, t: this.host.now() });
          return;
        }
        const grade = r.grade as Grade;
        let paid = { cheese: 0, consumed: [] as string[] };
        this.host.save.update((d) => {
          const res = applyCook(d, dishId, grade);
          if (!res) return;
          Object.assign(d, res.save);
          paid = { cheese: res.cheese, consumed: res.consumed };
        });
        this.lastCook = { dish: dishId, grade: r.grade, cheese: paid.cheese, consumed: paid.consumed, tips: shown };
        this.talks.push({ who: 'miso', dialogue: `cooked ${r.dish} ${r.grade}`, t: this.host.now() });
        this.host.bus.emit('cook:done', { dish: r.dish, grade: r.grade, score: r.score });
      },
      {
        tips,
        onTip: (kind) => {
          shown.push(kind);
          this.host.save.update((d) => {
            if (!d.tipsSeen.includes(kind)) d.tipsSeen.push(kind);
          });
        },
      },
    );
    if (ok) this.cooking = dishId;
    return ok;
  }

  /** The story chapter the save is in (the next job's), for the pantry goods the shop sells. */
  private chapter(): number {
    return this.briefing().chapter ?? 99;
  }

  /** P2-027: opens Obaa Miso's shop (the stall's Shop prompt; debug `ui('den', {shop: true})`): an over the shoulder view of the stall beside the card. */
  openShop(): void {
    if (!this.active || this.cardVisible || this.cooking !== null) return;
    const lines = misoShopLines(this.host.save.get());
    this.shopLine = lines[this.shopVisits++ % lines.length] ?? null;
    this.frameMenu(null, SHOP_SHOT);
    this.host.setCardOpen(true);
    this.shop.show();
  }

  private closeShop(): void {
    if (!this.shop.visible) return;
    this.shop.hide();
    this.releasePreview();
    this.host.setCardOpen(false);
  }

  /**
   * P2-027: a fixed camera round Haru for the shop or the wardrobe (`menuShots`): Haru left of the card on a wide screen, above
   * it on a tall one; the first pose the walls leave open. `turnTo` turns Haru where he stands first (the wardrobe).
   */
  private frameMenu(turnTo: number | null, spec: MenuShotSpec): void {
    const feet = this.host.playerFeet();
    if (!feet) return;
    const yaw = turnTo ?? this.host.playerYaw?.() ?? 0;
    if (turnTo !== null) this.host.placePlayer?.(feet, turnTo);
    const aspect = this.host.aspect();
    const wide = aspect > 1.2;
    // A tall screen sees a narrow slice across: the camera stands further back so Haru fits whole above the card.
    const far = wide ? 1 : Math.min(2.4, Math.max(1, 1.1 / aspect));
    const shots = menuShots(feet, yaw, wide ? { aspect, screenX: 0.27 } : { aspect, screenY: 0.24 }, { ...spec, dists: spec.dists.map((d) => d * far) });
    const at = shots.findIndex((p) => {
      const probe = this.host.cameraProbe(p.pos, p.target);
      return !probe.inside && !probe.lineBlocked;
    });
    const pose = shots[at];
    if (!pose) return;
    this.releaseCamera();
    this.host.setTalkCamera(pose);
    this.preview = { pose, yaw, index: at };
  }

  private releasePreview(): void {
    if (!this.preview) return;
    this.preview = null;
    this.host.setTalkCamera(null);
  }

  /**
   * P2-027: buys an item (a shop row; debug `ui('den', {buy})`): only what `shop.buy` allows (unlocked, not owned, not reward
   * only, the purse pays). Plays the purchase jingle and redraws the shop. Returns whether it was bought.
   */
  purchase(id: string): boolean {
    if (!this.active) return false;
    let res: ReturnType<typeof buy> = null;
    this.host.save.update((d) => {
      res = buy(d, id, this.chapter());
      if (res) Object.assign(d, res.save);
    });
    const r = res as ReturnType<typeof buy>;
    if (!r) return false;
    this.host.sfx?.('sfx_ui_purchase');
    this.purchases.push({ id, spent: r.spent, cheese: r.save.cheese, sfx: 'sfx_ui_purchase' });
    if (r.kind === 'cosmetic') {
      this.shopLine = MISO_SHOP_BOUGHT;
      this.boughtThisVisit = true;
    }
    if (this.shop.visible) this.shop.refresh();
    return true;
  }

  /**
   * P2-027: opens the wardrobe (its Wardrobe prompt; debug `ui('den', {wardrobe: true})`): Haru turns his back to it where he
   * stands and a close camera frames him left of the card (above it on a tall screen) as a live preview.
   */
  openWardrobe(): void {
    if (!this.active || this.cardVisible || this.cooking !== null) return;
    const feet = this.host.playerFeet();
    this.frameMenu(feet ? faceAwayFrom(feet, [WARDROBE.cx, WARDROBE.cz]) : null, WARDROBE_SHOT);
    this.wardrobeLine = HARU_WARDROBE_LINE;
    // P2-153: what the wardrobe lists now has been seen: the nudge stops until something new is owned.
    if (untriedWearables(this.host.save.get()).length > 0) this.host.save.update((d) => void markWardrobeSeen(d));
    this.host.setCardOpen(true);
    this.wardrobe.show();
  }

  private closeWardrobe(): void {
    if (!this.wardrobe.visible) return;
    this.wardrobe.hide();
    this.releasePreview();
    this.host.setCardOpen(false);
  }

  /** P2-027: puts an owned item on a slot or clears it (the wardrobe's rows; debug `ui('den', {wear})`); saved at once. */
  wear(slot: WardrobeSlot, item: string | null): boolean {
    let ok = false;
    this.host.save.update((d) => {
      const next = equip(d, slot, item);
      if (next) {
        Object.assign(d, next);
        ok = true;
      }
    });
    if (ok && item === 'sunglasses') this.wardrobeLine = HARU_SUNGLASSES_LINE;
    if (this.wardrobe.visible) this.wardrobe.refresh();
    return ok;
  }

  /**
   * P3-018: opens Denki's workshop (the bench's Workshop prompt; debug `ui('den', {workshop: true})`): an over the shoulder
   * view of the bench beside the card, Denki's line, the gadgets Haru owns with their upgrades.
   */
  openWorkshop(): void {
    if (!this.active || this.cardVisible || this.cooking !== null) return;
    this.frameMenu(null, WORKSHOP_SHOT);
    this.talks.push({ who: 'denki', dialogue: DENKI_WORKSHOP_LINE, t: this.host.now() });
    this.host.setCardOpen(true);
    this.workshop.show();
  }

  private closeWorkshop(): void {
    if (!this.workshop.visible) return;
    this.workshop.hide();
    this.releasePreview();
    this.host.setCardOpen(false);
  }

  /**
   * P3-018: builds a gadget upgrade (a workshop row; debug `ui('den', {upgrade})`): only what `workshop.buildUpgrade` allows
   * (the gadget owned, not built yet, the parts and the cheese in). Pays, uses the parts, saves it, plays the purchase
   * jingle; the player's gadget follows the save (RegionRuntime.applyGadget: the Long line's 4 m hook range).
   */
  upgrade(id: string): boolean {
    if (!this.active) return false;
    let res: ReturnType<typeof buildUpgrade> = null;
    this.host.save.update((d) => {
      res = buildUpgrade(d, id);
      if (res) Object.assign(d, res.save);
    });
    const r = res as ReturnType<typeof buildUpgrade>;
    if (!r) return false;
    this.host.sfx?.('sfx_ui_purchase');
    this.upgradesBuilt.push({ id, spent: r.spent, used: r.used, cheese: r.save.cheese, sfx: 'sfx_ui_purchase' });
    if (this.workshop.visible) this.workshop.refresh();
    return true;
  }

  /** P3-018: puts an owned gadget in Haru's slot (the gadget page's row). */
  equipGadget(id: string): boolean {
    let ok = false;
    this.host.save.update((d) => {
      // P5-009: a gadget its mission unlocked (`ownedGadgets`) joins `owned` when it is first put in a slot.
      const g = equipGadget({ ...d.gadgets, owned: ownedGadgets(d) }, id);
      if (g) {
        d.gadgets = g;
        ok = true;
      }
    });
    if (this.workshop.visible) this.workshop.refresh();
    return ok;
  }

  /** Start or replay: the card closes (the game resumes under the loading screen) and the mission takes over. */
  private launch(id: string): void {
    // P3-021: a job that is not built (Coming soon) never starts, whatever asks.
    if (!this.host.mission(id).built) return;
    this.closeCard();
    this.host.startMission(id);
  }
}
