import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import type { SaveStore } from '../meta/save';
import { loadDialogue, loadDialogueFile } from '../narrative/dialogueData';
import type { ColliderDesc } from '../physics/colliders';
import { capReflections, skipInReflections } from '../render/puddle';
import type { Interactable } from '../systems/interact';
import { createBriefingCard, type BriefingCard } from '../ui/den/briefingCard';
import { createDenHud, type DenHud } from '../ui/den/denHud';
import { createStovePicker, type StovePicker } from '../ui/den/stovePicker';
import { applyCook, buffText, newTips, stoveDishes } from '../meta/kitchen';
import type { Grade } from '../meta/save';
import { dishById, ingredientName } from '../systems/cooking/recipe';
import { STOVE } from '../world/regions/den/layout';
import type { MenuInput } from '../ui/menu/shell';
import { CLAN, ClanMember, TALK_CLUTTER, type ClanId } from './clan';
import { briefingFor, finishedMissions, firstGinkoLine, MISO_COOK_LINE, MISO_STOVE_LINE, rankOf, tetsuLineCandidates, chooseTwoShot, type Briefing, type ShotPose } from './denHubLogic';

/** Where Haru arrives in the den hub (den/layout.ts `DEN_HUB.spawn`). */
export const HUB_SPAWN = 'hub_spawn';

/** What the den hub needs from the game (main.ts wires it; nothing here touches the loop or the regions directly). */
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
  mission(id: string): { built: boolean; firstObjective: string | null };
  /** The card opens (true: pause the game, release the mouse) or closes (false: resume, swallow the confirm press). */
  setCardOpen(open: boolean): void;
  /** Start or replay a mission from the card (the card is closed first). */
  startMission(id: string): void;
  /** The sim clock (seconds), for the talk log. */
  now(): number;
  /** The view's width over height. */
  aspect(): number;
  /** Whether a camera at `pos` looking at `target` is inside a wall or has a wall on the line (RegionRuntime.cameraProbe). */
  cameraProbe(pos: Vec3Tuple, target: Vec3Tuple): { inside: boolean; lineBlocked: boolean };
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
}

/** P2-017: the stove's Cook spot, on the floor in front of the bottle cap stove, east of where Obaa Miso stands. */
export const STOVE_SPOT: Vec3Tuple = [STOVE.cx + 0.17, 0.05, STOVE.cz + 0.36];
const STOVE_RADIUS = 0.28;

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

interface TalkRecord {
  who: ClanId;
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
  private removers: Array<() => void> = [];
  private readonly ginkoLines = new Map<string, string | null>();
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

  constructor(private readonly host: DenHubHost) {
    this.card = createBriefingCard(host.uiRoot, {
      input: host.input,
      portraitUrl: () => host.portraitUrl('ginko'),
      briefing: () => this.briefing(),
      finished: () => this.finished(),
      onStart: (id) => this.launch(id),
      onReplay: (id) => this.launch(id),
      onClose: () => this.closeCard(),
    });
    this.hud = createDenHud(host.hudRoot, host.imageUrl);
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

  /** A hub menu is open (Ginko's card or the stove's dish picker): the game is paused under it. */
  get cardVisible(): boolean {
    return this.card.visible || this.picker.visible;
  }

  /** Escape, B or Start over a hub menu: one page back on the card, or closes the picker. */
  back(): void {
    if (this.picker.visible) this.picker.back();
    else if (this.card.visible) this.card.back();
  }

  /** Per frame: device glyphs on the hub menus. */
  tickMenus(): void {
    this.card.shell.tick();
    this.picker.shell.tick();
  }

  /** Loads the den hub (from the results' Back to den or the title's Continue). */
  async enter(): Promise<void> {
    this.exit();
    this.loading = true;
    try {
      await this.host.loadDen(HUB_SPAWN, async () => {
        await this.prepareBriefing();
        this.populate();
      });
    } finally {
      this.loading = false;
    }
  }

  /** Leaves the hub: the clan, the talk spots, the corner and the card go. Safe to call when not in the hub. */
  exit(): void {
    // A talk prompt in focus goes with the hub (the HUD also drops it on region:loaded).
    if (this.active) this.host.bus.emit('interact:focus', { id: null, prompt: null });
    if (this.card.visible) this.closeCard();
    if (this.picker.visible) this.closePicker();
    this.releaseCamera();
    for (const r of this.removers.splice(0)) r();
    for (const c of this.clan.splice(0)) c.dispose();
    this.hud.setVisible(false);
    this.active = false;
  }

  /** One fixed sim step: the clan's idle life. */
  step(dt: number): void {
    if (!this.active) return;
    const feet = this.host.playerFeet();
    for (const c of this.clan) c.step(dt, feet);
    const cam = this.talkCam;
    if (cam?.kind === 'line') {
      if (this.host.dialogue.active) cam.started = true;
      const moved = feet ? Math.hypot(feet[0] - cam.from[0], feet[2] - cam.from[2]) : 0;
      if ((cam.started && !this.host.dialogue.active) || moved > TALK_CAM_LEAVE || this.host.now() - cam.t > TALK_CAM_MAX_SEC) this.releaseCamera();
    }
  }

  /** Per frame: the corner shows while the HUD does (never over a menu). */
  frame(hudOn: boolean): void {
    const on = this.active && hudOn;
    this.hud.setVisible(on);
    if (!on) return;
    const s = this.host.save.get();
    const b = this.briefing();
    this.hud.update({ rank: rankOf(s).title, cheese: s.cheese, hint: b.id ? (b.built ? 'Talk to Ginko for your next job' : 'Next job coming soon') : null });
  }

  /** The world marker points at Ginko until the briefing has been opened once this visit (a new job is waiting). */
  markerTarget(): Vec3Tuple | null {
    if (!this.active || this.briefingOpened || this.card.visible) return null;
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

  briefing(): Briefing {
    return briefingFor(this.host.save.get(), (id) => ({ ...this.host.mission(id), ginkoLine: this.ginkoLines.get(id) ?? null }));
  }

  describe(): Record<string, unknown> {
    const s = this.host.save.get();
    const b = this.briefing();
    return {
      active: this.active,
      spawn: HUB_SPAWN,
      clan: this.clan.map((c) => ({ id: c.spec.id, name: c.spec.name, pos: c.spec.pos, yaw: c.spec.yaw, talk: c.talkPoint(), radius: c.spec.talkRadius })),
      next: b,
      finished: finishedMissions(s, (id) => this.host.mission(id).built).map((m) => m.id),
      rank: rankOf(s),
      cheese: s.cheese,
      card: this.card.describe(),
      corner: this.hud.describe(),
      marker: this.markerTarget(),
      talkCamera: this.talkCam ? { kind: this.talkCam.kind, who: this.talkCam.who, ...this.shot } : null,
      talks: this.talks.slice(-12),
      stove: { spot: STOVE_SPOT, radius: STOVE_RADIUS, picker: this.picker.describe(), cooking: this.cooking, lastCook: this.lastCook, dishes: stoveDishes(s), pantry: { ...s.ingredients }, buff: s.buff, tipsSeen: [...s.tipsSeen] },
    };
  }

  private finished(): ReturnType<typeof finishedMissions> {
    return finishedMissions(this.host.save.get(), (id) => this.host.mission(id).built);
  }

  /** Ginko's first line of the next job, read from its dialogue file before the card can open (and Miso's stove line). */
  private async prepareBriefing(): Promise<void> {
    // Obaa Miso's line over the stove's dish list loads on the side (the picker shows it once it is in).
    if (this.misoCookLine === null && this.host.lineText) {
      void this.host.lineText(MISO_COOK_LINE).then((t) => {
        this.misoCookLine = t;
      });
    }
    const b = this.briefing();
    if (!b.id || this.ginkoLines.has(b.id)) return;
    this.ginkoLines.set(b.id, firstGinkoLine(await loadDialogueFile(b.id)));
  }

  private populate(): void {
    this.briefingOpened = false;
    this.clan = CLAN.map((spec) => new ClanMember(spec));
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
    this.removers.push(this.host.addColliders(this.clan.map((c) => c.collider()), 'hub_clan'));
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
    // With the clan in view, two puddles reflecting the den still came to 1.06 M triangles on High: one reflection a frame
    // (the puddles take turns) keeps the hub under the 1.0 M budget.
    this.removers.push(capReflections(1));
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
      // P2-017: once she has taught a dish, Obaa Miso invites Haru to cook instead of shooing him off the stove.
      const miso = this.host.save.get().dishes.length > 0 ? [MISO_COOK_LINE, MISO_STOVE_LINE] : [MISO_STOVE_LINE];
      const ids = who === 'miso' ? miso : tetsuLineCandidates(rankOf(this.host.save.get()).id);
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
        const probe = this.host.cameraProbe(p.pos, p.target);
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

  /** Start or replay: the card closes (the game resumes under the loading screen) and the mission takes over. */
  private launch(id: string): void {
    this.closeCard();
    this.host.startMission(id);
  }
}
