/**
 * Dancing Bonito's cat distraction (P4-017, GAME.md "Chapter 3 systems", items.json `bonito_flakes`, buff
 * `cat_distract_seconds`). Pure: the first time each cat (Shiro included) would start a pounce or a chase in a mission,
 * it sniffs the air for the buff's seconds instead. Once per cat per mission: the tracker is reset when a mission starts
 * (and when one ends), never on a checkpoint restart.
 *
 * `RegionRuntime.catDistract` owns the one tracker for the run (it survives region loads); the dish buff sets
 * `seconds` through `RegionRuntime.applyBuff`. A cat brain asks before it commits:
 *
 *   const sniff = runtime.catDistract.tryDistract(catId, simTime);
 *   if (sniff > 0) { enter a sniff state for `sniff` seconds; } else { pounce or chase as usual; }
 *
 * and may read `sniffing(catId, simTime)` while it holds the pose. Read by Shiro (P4-009, `ShiroBrain`: a sniff state
 * before his first chase or pounce) and the alley cats (`CatActor`: its first crouch is called off for the sniff).
 */
export class CatDistract {
  /** Seconds a distracted cat sniffs (the buff's value times the grade's strength); 0: no buff, nobody is distracted. */
  private secondsLeft = 0;
  /** Cats that already used their one distraction this mission. */
  private readonly used = new Set<string>();
  /** Sim time each distracted cat stops sniffing. */
  private readonly until = new Map<string, number>();
  /** Log of distractions this mission (debug `region('catDistract')`). */
  private readonly log: Array<{ cat: string; at: number; seconds: number }> = [];

  get seconds(): number {
    return this.secondsLeft;
  }

  /** The buff's seconds (0 or less turns it off). A change keeps who already used theirs. */
  setSeconds(s: number): void {
    this.secondsLeft = Number.isFinite(s) && s > 0 ? s : 0;
  }

  /** A new mission (or none): every cat gets its one distraction back. */
  reset(): void {
    this.used.clear();
    this.until.clear();
    this.log.length = 0;
  }

  /**
   * A cat is about to start a pounce or a chase at sim time `now`: the seconds it sniffs instead (its first time this
   * mission with the buff on), else 0 (go ahead).
   */
  tryDistract(catId: string, now: number): number {
    if (this.secondsLeft <= 0 || this.used.has(catId)) return 0;
    this.used.add(catId);
    this.until.set(catId, now + this.secondsLeft);
    this.log.push({ cat: catId, at: now, seconds: this.secondsLeft });
    return this.secondsLeft;
  }

  /** True while the cat's sniff runs. */
  sniffing(catId: string, now: number): boolean {
    const end = this.until.get(catId);
    return end !== undefined && now < end;
  }

  /** True when the cat has used its distraction this mission. */
  spent(catId: string): boolean {
    return this.used.has(catId);
  }

  info(now: number): { seconds: number; used: string[]; sniffing: string[]; log: Array<{ cat: string; at: number; seconds: number }> } {
    return {
      seconds: this.secondsLeft,
      used: [...this.used],
      sniffing: [...this.until.keys()].filter((id) => this.sniffing(id, now)),
      log: this.log.map((e) => ({ ...e })),
    };
  }
}
