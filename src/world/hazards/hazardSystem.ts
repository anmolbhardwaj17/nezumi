import type { EventBus, Vec3Tuple } from '../../core/events';
import {
  gasRadius,
  gasStrength,
  HAZARDS,
  inBox,
  inGas,
  newBreath,
  newGasCloud,
  newHeat,
  segmentInEllipsoid,
  smokeSight,
  gasSight,
  steamSeek,
  steamSightFactor,
  steamThickness,
  stepBreath,
  volumeRadii,
  stepGasCloud,
  stepHeat,
  type BreathState,
  type GasCloud,
  type GasCloudSpec,
  type HeatState,
  type HeatZone,
  type SmokeVolume,
} from '../../systems/hazards';
import {
  chamberLamp,
  chamberSight,
  chamberVents,
  gasCycleAt,
  gasCycleOffset,
  gasCycleSeek,
  gasDensity,
  gasThick,
  GAS_PERIOD,
  inChamber,
  newChamberBreath,
  stepChamberBreath,
  GAS_CYCLE,
  type GasChamberSpec,
  type GasPhase,
} from '../../systems/gasCycle';

/** Seconds between `gas:contact` events for a pup that stays in a cloud (it reacts on the first; the log keeps 600). */
export const HAZARD_CONTACT_EVERY = 0.25;
/** At most this many gas clouds live in a region at once (the drawing's instance cap); the oldest goes first. */
export const GAS_MAX = 6;

/** What the hazard system needs from the region runtime each step. */
export interface HazardEnv {
  bus: EventBus;
  /** The rat now (feet), its stamina after this step and whether it is knocked out; null with no player. */
  rat(): { pos: Vec3Tuple; stamina: number; knockedOut: boolean } | null;
  /** Holds the breath (true) or lets it go: the player's stamina drains and does not refill while held. */
  setBreath(hold: boolean): void;
  /** The rat coughs: a `cough` noise of `radius` m from the player and the cough sound. */
  cough(radius: number): void;
  /** The pups of a group escort (and any other actor gas acts on): id and feet. */
  actors(): readonly { id: string; pos: Vec3Tuple }[];
}

export interface HazardLog {
  coughs: number;
  /** P6-014: pips from a gas chamber's thick gas. */
  chamberPips: number;
  gasPips: number;
  heatPips: number;
  contacts: number;
  spawned: number;
  ended: number;
}

const r3 = (v: readonly number[]): Vec3Tuple => [Math.round((v[0] ?? 0) * 1000) / 1000, Math.round((v[1] ?? 0) * 1000) / 1000, Math.round((v[2] ?? 0) * 1000) / 1000];

/**
 * P3-007: the hazard volumes of the current region on the sim step (after the player's step and the health step): gas clouds
 * drift and thin, the rat holds its breath in one and coughs once the bar is empty (a 2.0 m noise and a pip through
 * `player:damage`, source `gas`), heat zones burn (source `heat`), pups in a cloud get `gas:contact`. Smoke volumes answer
 * the AI's sight rays (`sight`). The drawing reads `clouds`, `heat` and `smoke` (`HazardView`).
 */
export class HazardSystem {
  readonly clouds: GasCloud[] = [];
  readonly heat: readonly HeatZone[];
  readonly smoke: readonly SmokeVolume[];
  /** P6-014: the gas cycle chambers (boxes on the region clock). */
  readonly chambers: readonly GasChamberSpec[];
  /** Staging (`region('hazards', {smoke: false})`): smoke volumes off for the AI's eyes and the drawing (a same page A/B). */
  smokeOn = true;
  /**
   * P4-004: the region clock (s of sim since the load) the steam cycles run on; staging can move it (`seekSteam`) or hold it
   * (`steamHold`, for stills).
   */
  clock = 0;
  steamHold = false;
  readonly breath: BreathState = newBreath();
  private readonly heatState: HeatState = newHeat();
  private readonly chamberBreath = newChamberBreath();
  /** P6-014: each chamber's phase at the last step (a change emits `gas:phase`). */
  private readonly chamberPhase = new Map<string, GasPhase>();
  private readonly env: HazardEnv;
  private seq = 0;
  private gasIn: string | null = null;
  private heatIn: string | null = null;
  private smokeIn: string | null = null;
  /** Pup id -> seconds until its next `gas:contact` while it stays in a cloud. */
  private readonly contactT = new Map<string, number>();
  readonly log: HazardLog = { coughs: 0, chamberPips: 0, gasPips: 0, heatPips: 0, contacts: 0, spawned: 0, ended: 0 };

  constructor(region: { heatZones?: readonly HeatZone[]; smokeVolumes?: readonly SmokeVolume[]; gasClouds?: readonly GasCloudSpec[]; gasChambers?: readonly GasChamberSpec[] }, env: HazardEnv) {
    this.env = env;
    this.heat = [...(region.heatZones ?? [])];
    this.smoke = [...(region.smokeVolumes ?? [])];
    this.chambers = [...(region.gasChambers ?? [])];
    for (const c of this.chambers) this.chamberPhase.set(c.id, gasCycleAt(c, this.clock).phase);
    for (const g of region.gasClouds ?? []) this.spawnGas({ ...g, source: g.source ?? 'region' });
  }

  /** True when the region has anything for the drawing (or may get gas). */
  get any(): boolean {
    return this.clouds.length > 0 || this.heat.length > 0 || this.smoke.length > 0 || this.chambers.length > 0;
  }

  /**
   * The gas spawn API (a mission script, the exterminator's sprayer, debug): a cloud at `pos` with a radius (0.6 to 1.2 m),
   * a drift (at most 0.3 m/s) and a life (12 to 20 s). Returns its id. Past `GAS_MAX` live clouds the oldest goes.
   */
  spawnGas(spec: GasCloudSpec): string {
    const id = spec.id && !this.clouds.some((c) => c.id === spec.id) ? spec.id : `gas_${++this.seq}`;
    const c = newGasCloud(spec, id);
    while (this.clouds.length >= GAS_MAX) this.endGas(this.clouds[0] as GasCloud);
    this.clouds.push(c);
    this.log.spawned++;
    this.env.bus.emit('hazard:gas', { id, phase: 'spawn', pos: r3(c.pos), radius: Math.round(c.radius0 * 1000) / 1000, life: c.life, source: c.source });
    return id;
  }

  /** Takes a cloud out now (a script's clean up). */
  removeGas(id: string): boolean {
    const c = this.clouds.find((g) => g.id === id);
    if (!c) return false;
    this.endGas(c);
    return true;
  }

  private endGas(c: GasCloud): void {
    const i = this.clouds.indexOf(c);
    if (i >= 0) this.clouds.splice(i, 1);
    this.log.ended++;
    this.env.bus.emit('hazard:gas', { id: c.id, phase: 'end', pos: r3(c.pos), radius: Math.round(gasRadius(c) * 1000) / 1000, life: c.life, source: c.source });
  }

  /** The sight factor along an AI's ray: x0.25 through any smoke volume (`HAZARDS.smoke.sight`), steam by its cycle, else 1. */
  sight(from: Vec3Tuple, to: Vec3Tuple): number {
    const smoke = this.smokeOn && this.smoke.length > 0 ? smokeSight(this.smoke, from, to, this.clock) : 1;
    // P6-011: a hiding gas cloud (the raid's sprayers) on the line counts as smoke.
    const gas = this.clouds.length > 0 ? Math.min(smoke, gasSight(this.clouds, from, to)) : smoke;
    // P6-014: a chamber's thick gas on the line counts as smoke too.
    return this.chambers.length > 0 ? Math.min(gas, chamberSight(this.chambers, from, to, this.clock)) : gas;
  }

  /** P6-014: the chamber whose thick gas the point is in, or null. */
  chamberAt(p: Vec3Tuple): GasChamberSpec | null {
    for (const c of this.chambers) if (inChamber(c, p) && gasThick(gasCycleAt(c, this.clock))) return c;
    return null;
  }

  /**
   * Staging (P6-014): moves the region clock to the next time chamber `id` (or the first) is `at` (0 to 1) of `phase`. One
   * clock: every chamber (and the steam) moves with it.
   */
  seekGasCycle(phase: GasPhase, id?: string, at = 0): boolean {
    const c = this.chambers.find((x) => id === undefined || x.id === id);
    if (!c) return false;
    this.clock = gasCycleSeek(c, this.clock, phase, at);
    return true;
  }

  /** P4-004: a steam volume's thickness now (0 thinned out to 1 full); 1 for smoke. */
  thickness(v: SmokeVolume): number {
    return v.steam ? steamThickness(v.steam, this.clock) : 1;
  }

  /** Staging (P4-004): moves the clock to the next middle of steam volume `id`'s (or the first one's) thick or thin phase. */
  seekSteam(phase: 'thick' | 'thin', id?: string): boolean {
    const v = this.smoke.find((s) => s.steam && (id === undefined || s.id === id));
    if (!v?.steam) return false;
    this.clock = steamSeek(v.steam, this.clock, phase);
    return true;
  }

  /** The cloud the point is in, or null. */
  gasAt(p: Vec3Tuple): GasCloud | null {
    for (const c of this.clouds) if (inGas(c, p)) return c;
    return null;
  }

  heatAt(p: Vec3Tuple): HeatZone | null {
    for (const z of this.heat) if (inBox(z.min, z.max, p)) return z;
    return null;
  }

  smokeAt(p: Vec3Tuple): SmokeVolume | null {
    if (!this.smokeOn) return null;
    for (const v of this.smoke) if (segmentInEllipsoid(p, p, v.pos, volumeRadii(v, this.clock))) return v;
    return null;
  }

  /** One sim step, after the player's (its stamina already stepped with the breath held from the step before). */
  step(dt: number): void {
    const bus = this.env.bus;
    if (!this.steamHold) this.clock += dt;
    for (const c of [...this.clouds]) if (!stepGasCloud(c, dt)) this.endGas(c);
    this.stepChambers();
    const rat = this.env.rat();
    if (rat) {
      const mid: Vec3Tuple = [rat.pos[0], rat.pos[1] + HAZARDS.ratAim, rat.pos[2]];
      const live = !rat.knockedOut;
      const gas = live ? this.gasAt(mid) : null;
      const chamber = live && this.chambers.length > 0 ? this.chamberAt(mid) : null;
      this.zone('gas', gas?.id ?? chamber?.id ?? null, rat.pos);
      const inGasNow = gas !== null || chamber !== null;
      this.env.setBreath(inGasNow);
      // P6-014: the chamber's thick gas burns at once (a pip `pipFirst` s in, then every `pipEvery` s), on top of the breath.
      if (stepChamberBreath(this.chamberBreath, { dt, inside: chamber !== null })) {
        this.log.chamberPips++;
        bus.emit('player:damage', { n: GAS_CYCLE.pips, source: 'gas', pos: r3(rat.pos) });
      }
      if (stepBreath(this.breath, { dt, inGas: inGasNow, stamina: rat.stamina })) {
        this.log.coughs++;
        this.env.cough(HAZARDS.gas.coughNoise);
        this.log.gasPips++;
        bus.emit('player:damage', { n: HAZARDS.gas.pips, source: 'gas', pos: r3(rat.pos) });
      }
      // The feet point a few cm up (a rat standing on the hot floor in front of the grill, not the floor under it).
      const feet: Vec3Tuple = [rat.pos[0], rat.pos[1] + 0.02, rat.pos[2]];
      const hot = live ? this.heatAt(feet) : null;
      this.zone('heat', hot?.id ?? null, rat.pos);
      if (stepHeat(this.heatState, { dt, inside: hot !== null })) {
        this.log.heatPips++;
        bus.emit('sfx:play', { id: 'sfx_grill_sizzle_burst', pos: r3(rat.pos), gain: 0.6 });
        bus.emit('player:damage', { n: HAZARDS.heat.pips, source: 'heat', pos: r3(rat.pos) });
      }
      this.zone('smoke', live ? (this.smokeAt(mid)?.id ?? null) : null, rat.pos);
    } else {
      this.env.setBreath(false);
      stepChamberBreath(this.chamberBreath, { dt, inside: false });
      stepBreath(this.breath, { dt, inGas: false, stamina: 1 });
      stepHeat(this.heatState, { dt, inside: false });
    }
    // Pups (and any actor gas acts on): `gas:contact` on the way in, then every HAZARD_CONTACT_EVERY s while inside.
    const seen = new Set<string>();
    for (const a of this.clouds.length > 0 || this.chambers.length > 0 ? this.env.actors() : []) {
      const at: Vec3Tuple = [a.pos[0], a.pos[1] + 0.04, a.pos[2]];
      const c = this.gasAt(at) ?? this.chamberAt(at);
      if (!c) continue;
      seen.add(a.id);
      const left = (this.contactT.get(a.id) ?? 0) - dt;
      if (left > 1e-9) {
        this.contactT.set(a.id, left);
        continue;
      }
      this.contactT.set(a.id, HAZARD_CONTACT_EVERY);
      this.log.contacts++;
      bus.emit('gas:contact', { actorId: a.id, source: c.id });
    }
    for (const id of [...this.contactT.keys()]) if (!seen.has(id)) this.contactT.delete(id);
  }

  /** P6-014: each chamber's phase now; a change emits `gas:phase` with its sound (the hiss at the warning, the vents at the fill and the clear). */
  private stepChambers(): void {
    const bus = this.env.bus;
    for (const c of this.chambers) {
      const s = gasCycleAt(c, this.clock);
      const was = this.chamberPhase.get(c.id);
      if (was === s.phase) continue;
      this.chamberPhase.set(c.id, s.phase);
      const pos = r3([(c.min[0] + c.max[0]) / 2, (c.min[1] + c.max[1]) / 2, (c.min[2] + c.max[2]) / 2]);
      bus.emit('gas:phase', { id: c.id, phase: s.phase, prev: was ?? null, pos, left: Math.round(s.left * 1000) / 1000, clock: Math.round(this.clock * 1000) / 1000 });
      if (s.phase === 'warning') bus.emit('sfx:play', { id: 'sfx_gas_chamber_hiss_cycle', pos: r3(chamberLamp(c)), gain: 0.8 });
      if (s.phase === 'fill' || s.phase === 'clear') for (const v of chamberVents(c)) bus.emit('sfx:play', { id: 'sfx_gas_chamber_vent_open', pos: r3(v), gain: s.phase === 'fill' ? 0.75 : 0.55 });
    }
  }

  private zone(kind: 'gas' | 'heat' | 'smoke', id: string | null, pos: Vec3Tuple): void {
    const key = kind === 'gas' ? 'gasIn' : kind === 'heat' ? 'heatIn' : 'smokeIn';
    const was = this[key];
    if (was === id) return;
    if (was) this.env.bus.emit('hazard:zone', { kind, id: was, phase: 'leave', pos: r3(pos) });
    if (id) this.env.bus.emit('hazard:zone', { kind, id, phase: 'enter', pos: r3(pos) });
    this[key] = id;
  }

  /** The rat left the region or restarted: nothing held, no zone open (no events). */
  reset(): void {
    this.gasIn = null;
    this.heatIn = null;
    this.smokeIn = null;
    Object.assign(this.breath, newBreath());
    Object.assign(this.heatState, newHeat());
    Object.assign(this.chamberBreath, newChamberBreath());
    this.contactT.clear();
  }

  /** Debug and scripts (`region('hazards')`). */
  info(): Record<string, unknown> {
    return {
      gas: this.clouds.map((c) => ({ id: c.id, pos: r3(c.pos), radius: Math.round(gasRadius(c) * 1000) / 1000, strength: Math.round(gasStrength(c) * 1000) / 1000, age: Math.round(c.age * 1000) / 1000, life: c.life === Infinity ? null : c.life, drift: r3(c.drift), source: c.source, standing: c.standing, ...(c.hides ? { hides: true } : {}) })),
      heat: this.heat.map((z) => ({ id: z.id, min: z.min, max: z.max })),
      smoke: this.smoke.map((v) => {
        if (!v.steam) return { id: v.id, pos: v.pos, radii: v.radii };
        const k = steamThickness(v.steam, this.clock);
        return { id: v.id, pos: v.pos, radii: volumeRadii(v, this.clock).map((x) => Math.round(x * 1000) / 1000), steam: { period: v.steam.period, offset: v.steam.offset ?? 0, thickness: Math.round(k * 1000) / 1000, sight: Math.round(steamSightFactor(k) * 1000) / 1000 } };
      }),
      chambers: this.chambers.map((c) => {
        const st = gasCycleAt(c, this.clock);
        return { id: c.id, min: c.min, max: c.max, offset: gasCycleOffset(c), period: GAS_PERIOD, phase: st.phase, u: Math.round(st.u * 1000) / 1000, left: Math.round(st.left * 1000) / 1000, cycleT: Math.round(st.cycleT * 1000) / 1000, density: Math.round(gasDensity(st) * 1000) / 1000, thick: gasThick(st) };
      }),
      smokeOn: this.smokeOn,
      clock: Math.round(this.clock * 1000) / 1000,
      steamHold: this.steamHold,
      rat: {
        gas: this.gasIn,
        heat: this.heatIn,
        smoke: this.smokeIn,
        holding: this.breath.holding,
        out: this.breath.out,
        coughT: Math.round(this.breath.coughT * 1000) / 1000,
        heatT: Math.round(this.heatState.t * 1000) / 1000,
        chamber: this.chamberBreath.inside,
        chamberT: Math.round(this.chamberBreath.t * 1000) / 1000,
      },
      log: { ...this.log },
    };
  }
}
