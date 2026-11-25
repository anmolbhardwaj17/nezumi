/**
 * Objective graph engine (pure, no DOM, no three). A mission is a set of objective nodes; a node becomes active once
 * every node in its `after` list is done, so a mission can be a line, a fork or a join. The mission is complete when
 * every non-optional node is done. The runtime feeds it inputs (reach, collect, deliver, talk, cutscene) and time.
 */

export type ObjectiveType = 'reach' | 'collect' | 'deliver' | 'talk' | 'cutscene' | 'timer' | 'scripted' | 'cook';

interface NodeBase {
  id: string;
  /** Text for the objective tracker. */
  text: string;
  /** Tutorial hint under the objective, with `{action}` tokens drawn as the device's button glyphs ("Hold {sneak} to sneak", P2-075). */
  hint?: string;
  /**
   * P6-002: what Ginko says after two catches at this step (`stepHints.ts`): one spoken line, no `{action}` tokens, at most
   * `TIP_MAX` characters. Help, never easier tuning. Its line id is `<mission>_tip_<objective id>` (voice `vo_<id>`).
   */
  tip?: string;
  /** Ids that must be done before this node starts. Empty or missing: starts with the mission. */
  after?: string[];
  /** Optional nodes never block completion. */
  optional?: boolean;
  /** Region the target lives in (used to preload it and to check `reach` against the right anchors). */
  region?: string;
  /** Anchor the HUD marker points at when the node has no target of its own (collect, scripted, timer). */
  marker?: string;
  /** P6-048: the HUD marker's icon for this step (an image id, e.g. M41's `icon_exit_marker_east`); default `icon_objective`. */
  markerIcon?: string;
  /** P7-214: the icon the tracker shows beside this timer's clock (an image id, e.g. M28's `icon_flood_timer`). */
  timerIcon?: string;
  /**
   * P5-015: more anchors the HUD marks while this node is current, beside its own target (a choice: M35's two entrance
   * vents, either one finishes the step).
   */
  markers?: string[];
  /**
   * P5-015 order choice: the id of an either-order group (`anyOf`). Its members (two or more required nodes with the same
   * `after`) are active together and may be done in either order; the tracker shows them as one step pair with a marker
   * each and the "Do either first" hint (`ANY_OF_HINT`). A node after the group lists every member in its `after`.
   */
  anyOf?: string;
}

/** P5-015: the tracker's hint while an either-order group has two or more members open. */
export const ANY_OF_HINT = 'Do either first';

/** Stand within `radius` meters (default 0.25) of an anchor. */
export interface ReachNode extends NodeBase {
  type: 'reach';
  anchor: string;
  radius?: number;
}

/** Pick up `count` (default 1) items whose item id (or prop id) is `item`. */
export interface CollectNode extends NodeBase {
  type: 'collect';
  item: string;
  count?: number;
}

/** Put a carried item (any if `item` is omitted) on the deliver spot `at`; `count` (default 1) deliveries finish it. */
export interface DeliverNode extends NodeBase {
  type: 'deliver';
  at: string;
  item?: string;
  count?: number;
}

/**
 * Finished only by the mission's own script (`MissionScriptHost.complete`): "hide until the cook gives up", a beat the graph
 * cannot read from the world. The script decides when the condition holds.
 */
export interface ScriptedNode extends NodeBase {
  type: 'scripted';
}

/** Hear a dialogue to its end. With `anchor` the player has to walk up and press interact; `auto` plays it at once. */
export interface TalkNode extends NodeBase {
  type: 'talk';
  dialogue: string;
  anchor?: string;
  radius?: number;
  auto?: boolean;
  /** Interact prompt, default "Talk". */
  prompt?: string;
  /** P6-017: a talk Haru opens: the speaker the two-shot frames from his first line (M43's "Tetsu! Are you hurt?"). */
  frame?: string;
  /** P6-017 attempt 2: neither rat of the two-shot nearer the lens than this (m): a tight spot where near candidates fill the frame. */
  lens?: number;
  /** P7-191: the talk is staged as this cutscene (its shots say the dialogue's lines) in place of the play camera two-shot. */
  cutscene?: string;
}

/** A scripted moment. Plays `dialogue` (if any) or waits `seconds` (default 1), then completes. */
export interface CutsceneNode extends NodeBase {
  type: 'cutscene';
  cutscene: string;
  dialogue?: string;
  seconds?: number;
}

/** Counts down `seconds` from the moment it starts, then completes (or fails the mission). */
export interface TimerNode extends NodeBase {
  type: 'timer';
  seconds: number;
  onExpire?: 'complete' | 'fail';
  /** P4-032: the fail reason when it runs out with `onExpire: 'fail'` (M28's flood: `water_took`); default `timer <id> ran out`. */
  failReason?: string;
  /**
   * P4-032: a checkpoint restart leaves it at least this many seconds (a checkpoint saved just before the end would otherwise
   * restart into the same fail again and again).
   */
  retryLeft?: number;
}

/** Grades best first (save.ts `Grade`; repeated here so the graph stays free of imports). */
const COOK_GRADE_ORDER = ['S', 'A', 'B', 'C'] as const;
export type CookGrade = (typeof COOK_GRADE_ORDER)[number];

/**
 * Cook a dish at the stove (P2-017): finished by a cooking result for `dish` (any dish when omitted) at `minGrade` or
 * better (any grade when omitted). The node keeps the grade it was finished with (`ObjectiveGraph.grade`, the snapshot).
 * `marker` points the HUD at the stove.
 */
export interface CookNode extends NodeBase {
  type: 'cook';
  dish?: string;
  minGrade?: CookGrade;
}

export type ObjectiveNode = ReachNode | CollectNode | DeliverNode | TalkNode | CutsceneNode | TimerNode | ScriptedNode | CookNode;

/** What the runtime tells the graph happened. */
export type GraphInput =
  | { type: 'reach'; anchor: string; region?: string }
  | { type: 'collect'; item: string; count?: number }
  | { type: 'deliver'; at: string; item?: string }
  | { type: 'talk'; dialogue: string }
  | { type: 'cutscene'; cutscene: string }
  | { type: 'cook'; dish: string; grade: string };

export type NodeStatus = 'locked' | 'active' | 'done' | 'failed';
export type GraphStatus = 'idle' | 'running' | 'complete' | 'failed';

/** What the graph tells the runtime. */
export type GraphEvent =
  | { type: 'objective_start'; id: string }
  | { type: 'objective_progress'; id: string; have: number; need: number }
  | { type: 'objective_complete'; id: string }
  | { type: 'complete' }
  | { type: 'fail'; reason: string; id?: string };

export interface GraphSnapshot {
  status: GraphStatus;
  nodes: Record<string, { status: NodeStatus; have: number; elapsed: number; grade?: string }>;
}

interface NodeState {
  status: NodeStatus;
  have: number;
  elapsed: number;
  /** A cook node's grade once done (P2-017). */
  grade?: string;
}

/** Problems in a node list: duplicate ids, unknown `after` ids, cycles, nothing to finish. Empty means valid. */
export function validateObjectives(nodes: readonly ObjectiveNode[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const n of nodes) {
    if (ids.has(n.id)) errors.push(`duplicate objective id ${n.id}`);
    ids.add(n.id);
  }
  for (const n of nodes) {
    for (const a of n.after ?? []) {
      if (!ids.has(a)) errors.push(`${n.id}: unknown prerequisite ${a}`);
      if (a === n.id) errors.push(`${n.id}: depends on itself`);
    }
    if (n.type === 'timer' && !(n.seconds > 0)) errors.push(`${n.id}: timer needs seconds above 0`);
    if (n.type === 'collect' && n.count !== undefined && n.count < 1) errors.push(`${n.id}: collect count below 1`);
    if (n.type === 'deliver' && n.count !== undefined && n.count < 1) errors.push(`${n.id}: deliver count below 1`);
  }
  // Cycle check: repeatedly peel nodes whose prerequisites are all peeled.
  const left = new Map(nodes.map((n) => [n.id, new Set((n.after ?? []).filter((a) => ids.has(a)))]));
  let moved = true;
  while (moved && left.size > 0) {
    moved = false;
    for (const [id, deps] of [...left]) {
      if (deps.size === 0) {
        left.delete(id);
        for (const d of left.values()) d.delete(id);
        moved = true;
      }
    }
  }
  if (left.size > 0) errors.push(`cycle among ${[...left.keys()].join(', ')}`);
  if (!nodes.some((n) => !n.optional)) errors.push('no required objective');
  errors.push(...anyOfErrors(nodes, ids));
  return errors;
}

/** P5-015: the either-order groups of a node list: group id to its member ids in list order. */
export function anyOfGroups(nodes: readonly ObjectiveNode[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const n of nodes) {
    if (n.anyOf === undefined) continue;
    const g = out.get(n.anyOf);
    if (g) g.push(n.id);
    else out.set(n.anyOf, [n.id]);
  }
  return out;
}

/**
 * P5-015: an either-order group has two or more members, all required, with the same `after` (so they start together),
 * none after another member; its id is not an objective's.
 */
function anyOfErrors(nodes: readonly ObjectiveNode[], ids: ReadonlySet<string>): string[] {
  const errors: string[] = [];
  const key = (n: ObjectiveNode): string => [...new Set(n.after ?? [])].sort().join(',');
  for (const [g, members] of anyOfGroups(nodes)) {
    if (ids.has(g)) errors.push(`anyOf group ${g} has an objective's id`);
    if (members.length < 2) errors.push(`anyOf group ${g} has ${members.length} member (needs two or more)`);
    const ms = members.map((id) => nodes.find((n) => n.id === id)).filter((n): n is ObjectiveNode => !!n);
    for (const n of ms) {
      if (n.optional) errors.push(`${n.id}: an anyOf member cannot be optional`);
      for (const a of n.after ?? []) if (members.includes(a)) errors.push(`${n.id}: after ${a}, a member of its own anyOf group ${g}`);
    }
    const first = ms[0];
    if (first) for (const n of ms) if (key(n) !== key(first)) errors.push(`${n.id}: anyOf group ${g} members must share the same after (${key(first) || 'none'} vs ${key(n) || 'none'})`);
  }
  return errors;
}

export class ObjectiveGraph {
  private readonly byId = new Map<string, ObjectiveNode>();
  private readonly state = new Map<string, NodeState>();
  private state_: GraphStatus = 'idle';
  /**
   * Events are queued while a call changes the graph and delivered when it has settled, so a listener (checkpoint save,
   * region binding) always sees the finished state, never a half updated one.
   */
  private queue: GraphEvent[] = [];
  private depth = 0;
  private flushing = false;

  constructor(
    readonly nodes: readonly ObjectiveNode[],
    private readonly listener: (e: GraphEvent) => void = () => undefined,
  ) {
    const errors = validateObjectives(nodes);
    if (errors.length > 0) throw new Error(`invalid objectives: ${errors.join('; ')}`);
    for (const n of nodes) {
      this.byId.set(n.id, n);
      this.state.set(n.id, { status: 'locked', have: 0, elapsed: 0 });
    }
  }

  /**
   * Debug (P2-138 forced beat overlap): an objective this returns true for is not completed when it is done; it stays
   * active (and current) until `releaseHeld()` finds the hold lifted. Never set in play.
   */
  hold: ((id: string) => boolean) | null = null;
  private readonly held = new Set<string>();

  get status(): GraphStatus {
    return this.state_;
  }

  /** Objectives done but held back by `hold` (debug). */
  heldIds(): string[] {
    return [...this.held];
  }

  /** Completes every held objective whose hold has been lifted (debug, P2-138). */
  releaseHeld(): void {
    if (this.held.size === 0) return;
    this.batch(() => {
      for (const id of [...this.held]) {
        if (this.hold?.(id)) continue;
        this.held.delete(id);
        this.complete(id);
      }
    });
  }

  node(id: string): ObjectiveNode | undefined {
    return this.byId.get(id);
  }

  nodeStatus(id: string): NodeStatus {
    return this.state.get(id)?.status ?? 'locked';
  }

  progress(id: string): { have: number; need: number } {
    const n = this.byId.get(id);
    return { have: this.state.get(id)?.have ?? 0, need: n?.type === 'collect' || n?.type === 'deliver' ? (n.count ?? 1) : 1 };
  }

  /** Seconds a timer node has left (null for other nodes or inactive timers). */
  timerLeft(id: string): number | null {
    const n = this.byId.get(id);
    const s = this.state.get(id);
    if (n?.type !== 'timer' || !s || s.status !== 'active') return null;
    return Math.max(0, n.seconds - s.elapsed);
  }

  /** Nodes being worked on right now. */
  active(): ObjectiveNode[] {
    return this.nodes.filter((n) => this.nodeStatus(n.id) === 'active');
  }

  /** The objective the tracker shows: the first active required node, else the first active node. */
  current(): ObjectiveNode | null {
    const act = this.active();
    return act.find((n) => !n.optional) ?? act[0] ?? null;
  }

  done(): string[] {
    return this.nodes.filter((n) => this.nodeStatus(n.id) === 'done').map((n) => n.id);
  }

  /**
   * P5-015: the either-order group the tracker shows now: the current objective's group with its members (list order),
   * each `done` or not, while two or more are still open; else null (one left is shown as a plain step).
   */
  currentGroup(): { id: string; members: Array<{ id: string; done: boolean }> } | null {
    const cur = this.current();
    if (!cur?.anyOf) return null;
    const members = this.nodes.filter((n) => n.anyOf === cur.anyOf).map((n) => ({ id: n.id, done: this.nodeStatus(n.id) === 'done' }));
    const open = members.filter((m) => !m.done && this.nodeStatus(m.id) === 'active').length;
    return open >= 2 ? { id: cur.anyOf, members } : null;
  }

  /** `done / required` for the "step 2 of 3" counter. */
  counts(): { done: number; total: number } {
    const req = this.nodes.filter((n) => !n.optional);
    return { done: req.filter((n) => this.nodeStatus(n.id) === 'done').length, total: req.length };
  }

  /** Starts the mission: every node without prerequisites becomes active. */
  start(): void {
    return this.batch(() => this.start_());
  }

  private start_(): void {
    if (this.state_ !== 'idle') return;
    this.state_ = 'running';
    this.activateReady();
  }

  /**
   * Restores a checkpoint start: `ids` and everything they depend on count as done (no events), then the graph runs.
   * Used when a mission starts from a checkpoint without having played up to it. P4-032: `timerElapsed` (s) is how long every
   * timer active at the start has already run (a debug start at M28's checkpoint begins with its water up, `CheckpointDef.clock`).
   */
  startFrom(ids: readonly string[], timerElapsed = 0): void {
    return this.batch(() => this.startFrom_(ids, timerElapsed));
  }

  /** P4-032: gives every active timer with a `retryLeft` at least that many seconds back (a checkpoint restart). */
  ensureRetryLeft(): void {
    for (const n of this.active()) {
      const s = this.state.get(n.id);
      if (n.type !== 'timer' || !s || n.retryLeft === undefined) continue;
      s.elapsed = Math.min(s.elapsed, Math.max(0, n.seconds - n.retryLeft));
    }
  }

  /** P4-032: seconds an active timer node has run (null for other nodes or inactive timers). */
  timerElapsed(id: string): number | null {
    const n = this.byId.get(id);
    const s = this.state.get(id);
    if (n?.type !== 'timer' || !s || s.status !== 'active') return null;
    return s.elapsed;
  }

  private startFrom_(ids: readonly string[], timerElapsed: number): void {
    if (this.state_ !== 'idle') return;
    const closure = new Set<string>();
    const visit = (id: string): void => {
      if (closure.has(id) || !this.byId.has(id)) return;
      closure.add(id);
      for (const a of this.byId.get(id)?.after ?? []) visit(a);
    };
    ids.forEach(visit);
    for (const id of closure) {
      const s = this.state.get(id);
      if (s) s.status = 'done';
    }
    this.state_ = 'running';
    if (this.allRequiredDone()) return void this.finish();
    this.activateReady();
    if (timerElapsed > 0) {
      for (const n of this.active()) {
        const s = this.state.get(n.id);
        if (n.type === 'timer' && s) s.elapsed = Math.min(timerElapsed, n.seconds - 0.001);
      }
    }
  }

  /** Feeds something the player did. Returns true when it advanced an objective. */
  handle(input: GraphInput): boolean {
    return this.batch(() => this.handle_(input));
  }

  private handle_(input: GraphInput): boolean {
    if (this.state_ !== 'running') return false;
    let advanced = false;
    for (const n of [...this.active()]) {
      if (this.state_ !== 'running') break;
      if (this.advance(n, input)) advanced = true;
    }
    return advanced;
  }

  private advance(n: ObjectiveNode, input: GraphInput): boolean {
    const s = this.state.get(n.id);
    if (!s) return false;
    switch (n.type) {
      case 'reach':
        if (input.type === 'reach' && input.anchor === n.anchor && (n.region === undefined || input.region === undefined || input.region === n.region)) return this.complete(n.id);
        return false;
      case 'collect': {
        if (input.type !== 'collect' || input.item !== n.item) return false;
        const need = n.count ?? 1;
        s.have = Math.min(need, s.have + (input.count ?? 1));
        if (s.have >= need) return this.complete(n.id);
        this.emit({ type: 'objective_progress', id: n.id, have: s.have, need });
        return true;
      }
      case 'deliver': {
        if (input.type !== 'deliver' || input.at !== n.at || (n.item !== undefined && input.item !== undefined && input.item !== n.item)) return false;
        const need = n.count ?? 1;
        s.have = Math.min(need, s.have + 1);
        if (s.have >= need) return this.complete(n.id);
        this.emit({ type: 'objective_progress', id: n.id, have: s.have, need });
        return true;
      }
      case 'talk':
        if (input.type === 'talk' && input.dialogue === n.dialogue) return this.complete(n.id);
        return false;
      case 'cutscene':
        if (input.type === 'cutscene' && input.cutscene === n.cutscene) return this.complete(n.id);
        return false;
      case 'cook': {
        if (input.type !== 'cook' || (n.dish !== undefined && input.dish !== n.dish)) return false;
        const g = COOK_GRADE_ORDER.indexOf(input.grade as CookGrade);
        if (g < 0 || (n.minGrade !== undefined && g > COOK_GRADE_ORDER.indexOf(n.minGrade))) return false;
        s.grade = input.grade;
        return this.complete(n.id);
      }
      case 'timer':
      case 'scripted':
        return false;
    }
  }

  /** The grade a cook node was finished with (P2-017), or null. */
  grade(id: string): string | null {
    return this.state.get(id)?.grade ?? null;
  }

  /** Advances timers by `dt` seconds of game time. */
  tick(dt: number): void {
    return this.batch(() => this.tick_(dt));
  }

  private tick_(dt: number): void {
    if (this.state_ !== 'running') return;
    for (const n of [...this.active()]) {
      if (n.type !== 'timer' || this.state_ !== 'running') continue;
      const s = this.state.get(n.id);
      if (!s) continue;
      s.elapsed += dt;
      if (s.elapsed >= n.seconds) {
        if (n.onExpire === 'fail') this.failMission(n.failReason ?? `timer ${n.id} ran out`, n.id);
        else this.complete(n.id);
      }
    }
  }

  /** Forces a node done (debug, scripted beats). */
  forceComplete(id: string): boolean {
    return this.batch(() => this.forceComplete_(id));
  }

  private forceComplete_(id: string): boolean {
    return this.nodeStatus(id) === 'active' ? this.complete(id) : false;
  }

  /** Ends the mission as failed (a guard caught the courier, the timer ran out). */
  failMission(reason: string, id?: string): void {
    return this.batch(() => this.failMission_(reason, id));
  }

  private failMission_(reason: string, id?: string): void {
    if (this.state_ !== 'running') return;
    this.state_ = 'failed';
    if (id) {
      const s = this.state.get(id);
      if (s) s.status = 'failed';
    }
    this.emit(id ? { type: 'fail', reason, id } : { type: 'fail', reason });
  }

  private complete(id: string): boolean {
    const s = this.state.get(id);
    if (!s || s.status !== 'active') return false;
    if (this.hold?.(id)) {
      this.held.add(id);
      return true;
    }
    s.status = 'done';
    this.emit({ type: 'objective_complete', id });
    if (this.allRequiredDone()) {
      this.finish();
      return true;
    }
    this.activateReady();
    return true;
  }

  private finish(): void {
    if (this.state_ !== 'running') return;
    this.state_ = 'complete';
    // Leftover optional objectives close with the mission.
    this.emit({ type: 'complete' });
  }

  private allRequiredDone(): boolean {
    return this.nodes.every((n) => n.optional || this.nodeStatus(n.id) === 'done');
  }

  private activateReady(): void {
    for (const n of this.nodes) {
      const s = this.state.get(n.id);
      if (!s || s.status !== 'locked') continue;
      if ((n.after ?? []).every((a) => this.nodeStatus(a) === 'done')) {
        s.status = 'active';
        this.emit({ type: 'objective_start', id: n.id });
        if (this.state_ !== 'running') return;
      }
    }
  }

  private emit(e: GraphEvent): void {
    this.queue.push(e);
  }

  private batch<T>(fn: () => T): T {
    this.depth++;
    try {
      return fn();
    } finally {
      this.depth--;
      if (this.depth === 0 && !this.flushing) {
        this.flushing = true;
        try {
          for (let e = this.queue.shift(); e; e = this.queue.shift()) this.listener(e);
        } finally {
          this.flushing = false;
        }
      }
    }
  }

  snapshot(): GraphSnapshot {
    const nodes: GraphSnapshot['nodes'] = {};
    for (const [id, s] of this.state) nodes[id] = { ...s };
    return { status: this.state_, nodes };
  }

  /**
   * Puts the graph back exactly as a snapshot had it (checkpoint restart). Emits `objective_start` for active nodes so the runtime
   * rebinds them. P7-429: `force` (a last part skip) completes those ids in order in the same batch, so the runtime hears the
   * starts and the completions together and never binds (plays) a step that is already done when the events reach it.
   */
  restore(snap: GraphSnapshot, force: readonly string[] = []): void {
    return this.batch(() => {
      this.restore_(snap);
      for (const id of force) this.forceComplete_(id);
    });
  }

  private restore_(snap: GraphSnapshot): void {
    this.held.clear();
    for (const [id, s] of this.state) {
      const saved = snap.nodes[id];
      s.status = saved?.status ?? 'locked';
      s.have = saved?.have ?? 0;
      s.elapsed = saved?.elapsed ?? 0;
      if (saved?.grade !== undefined) s.grade = saved.grade;
      else delete s.grade;
    }
    this.state_ = snap.status === 'idle' ? 'idle' : 'running';
    if (this.state_ === 'running') for (const n of this.active()) this.emit({ type: 'objective_start', id: n.id });
  }
}
