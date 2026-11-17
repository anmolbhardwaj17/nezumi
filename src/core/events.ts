import type { SfxId } from '../assets/ids.generated';
import type { MissionResults } from '../missions/runtime/results';

export type Vec3Tuple = [number, number, number];

/** What made a noise. The AI (P2) picks reactions by kind. */
export type NoiseKind = 'step' | 'jump' | 'land' | 'gnaw' | 'knock' | 'squeak' | 'drop' | 'squeeze' | 'climb' | 'interact' | 'skid' | 'clutter' | 'cough' | 'scuffle' | 'shout' | 'bell' | 'mew' | 'toss' | 'puff' | 'bang';

/** Typed event bus. Add new event names to GameEvents; payload types are checked at emit and on. */
export interface GameEvents {
  'scene:change': { scene: string; from: string };
  'pause:change': { paused: boolean };
  'timescale:change': { timeScale: number };
  /** Mission runtime events (objective_complete, detected, checkpoint, fail, complete). Used by the debug API. */
  'mission:event': { type: string; data?: unknown };
  /**
   * Something the player or a prop did that AI can hear. `radius` is the hearing distance in meters before ambient
   * masking; `lure` marks a deliberate squeak the player uses to pull attention to `pos`.
   */
  'noise:emit': { kind: NoiseKind; pos: Vec3Tuple; radius: number; surface?: string; lure?: boolean; source?: string };
  /**
   * P3-008: a scheduled masking zone changed phase (`systems/noiseWindows.ts`): `warning` (the rumble builds), `window`
   * (it masks at `factor`), `quiet`. `start`/`end` are the window's region clock times; `falls` the props its shake dropped.
   */
  'noise:window': { zone: string; from: string; to: string; clock: number; start: number; end: number; factor: number; falls?: string[] };
  /**
   * Sound request, played by the AudioBus (src/audio/audioBus.ts). `loop` start/stop is used by gnaw and climb. `surface`
   * (P2B-011): the floor a footstep sounds on, for the audio probe and surface foley (P2B-015: a foley surface such as
   * `tile_wet`, or the line or thing climbed). `rate` (P2B-015): the playback rate, a foley sound's pitch jitter.
   */
  'sfx:play': { id: SfxId; pos: Vec3Tuple; gain?: number; loop?: 'start' | 'stop'; surface?: string; rate?: number };
  /** P6-020: a playing `sfx:play` loop moves (one rain sound for several rooms stays near the listener). */
  'sfx:move': { id: SfxId; pos: Vec3Tuple };
  /**
   * P3-023: a region's automatic door opened wide enough to pass (`open` true, its collider taken out) or closed again
   * (`open` false). `by` is who held it: `human`, `rat` (only from inside, the vestibule's mat switch) or `none`.
   */
  'world:door': { id: string; open: boolean; by: string; pos: Vec3Tuple };
  /**
   * P3-031: a region's light sweep (the M16 Kujo van's headlights, `back_alley/pestVan.ts`) started a pass (`on` true: its
   * beam lights the alley for stealth) or ended it. `pos` is the lamp. Emitted on the sim step the region reads the pass.
   */
  'world:sweep': { id: string; on: boolean; pos: Vec3Tuple };
  /** Player verb state machine transition (see actors/player/playerMode.ts). */
  'player:mode': { from: string; to: string; reason: string };
  /** P4-059: the rat crawled all the way through a squeeze gap: in at mouth `from`, out at `to` (M01's step ends on it). */
  'player:squeezed': { gap: string; from: 'a' | 'b'; to: 'a' | 'b'; pos: Vec3Tuple };
  /** P3-017: a gadget used (the Thread-Line fired at a hook or a zip line). */
  'player:gadget': { id: string; kind: 'hook' | 'zip'; target: string };
  /**
   * P5-016 the magnet charm: a pull started (the item `id`, its kind, `via` a clear line or a grille, mouth to item m, where it
   * flies, the range then), each clink (`start` where it snapped loose, `land`), and where it landed (the mouth, its marked
   * drop, or the feet when the mouth filled meanwhile).
   */
  'magnet:pull': { id: string; kind: string; via: 'clear' | 'grille'; dist: number; to: 'mouth' | 'drop'; range: number };
  'magnet:clink': { id: string; phase: 'start' | 'land'; pos: Vec3Tuple };
  'magnet:land': { id: string; to: 'mouth' | 'drop' | 'feet'; pos: Vec3Tuple };
  /**
   * P3-013 combat verbs: a dodge, bite or lunge started (`start`), landed (`hit`, on `target`) or a lunge's dash ran out
   * (`miss`, the 0.5 s opening). Missions (the M17 tutorial hints) and the combat AI read it.
   */
  /** P4-067: `perfect` (a dodge just as a strike was due: the counter window), `lunge` starts say their `kind` and stamina `cost`. */
  'player:combat': { act: 'dodge' | 'bite' | 'lunge' | 'takedown'; phase: 'start' | 'hit' | 'miss' | 'perfect' | 'block'; target?: string; pos: Vec3Tuple; kind?: string; cost?: number; chain?: number };
  /** P3-013: damage asked for while the dodge's invulnerable window ran was ignored (M17's "dodge ok", M49's dodged pounce). */
  'player:dodged': { source: string; pos: Vec3Tuple };
  /**
   * P5-078: a one-time movement hint is due (`id`, its `text` with `{action}` tokens): `wall_kick_chain` after hops in a
   * chimney with no kick. main.ts shows it once per save (`eventsSeen` `hint:<id>`) and then emits `hud:hint`. P7-178: `every`
   * shows it each time (M22's taught crow dive), `secs` is how long it stays up (sim s).
   */
  'player:hint': { id: string; text: string; every?: boolean; secs?: number };
  /** P5-078: a one-time hint went up on the HUD (the tracker's hint line) for `ms` of sim time. */
  'hud:hint': { id: string; text: string; ms: number };
  /**
   * P5-012 the bottle-cap shield's guard: `up` and `down` (held and let go, or an attack took it down), `drop` (the stamina
   * ran out), `block` (a strike `by` a rat spent on the cap: its `kind` and stamina `cost`), `perfect` (a perfect block: no
   * cost, the rat staggers), `open` (a strike came while up from the `side` or from `behind`: the cap did nothing).
   */
  'player:shield': { phase: 'up' | 'down' | 'drop' | 'block' | 'perfect' | 'open'; by?: string; kind?: 'bite' | 'lunge'; cost?: number; miss?: 'side' | 'behind'; pos: Vec3Tuple };
  /** P3-013: a bite or lunge reached a fight target (`landed` false when the target refused it, a rival dodging). */
  /** P4-067: `finisher` (a hit on a stunned rat ends it), `lunge` the lunge's kind, `knock` m/s, `stop` the hit stop (s). */
  'fight:hit': { target: string; by: string; kind: 'bite' | 'lunge'; n: number; pos: Vec3Tuple; landed: boolean; finisher?: boolean; lunge?: string; knock?: number; stop?: number; /** P4-082: the bite met the rat's guard (no damage). */ blocked?: boolean; /** P4-082: the lunge broke a guard. */ guardBreak?: boolean };
  /**
   * P4-067 fight feel on the game clock (main.ts drives the loop): `hitstop` holds the whole world `sec` s of game time, `slowmo`
   * runs it at `k` of its speed for `sec` s (a perfect dodge).
   */
  /** P4-067: a fight lesson line is up (M17's Ginko): the HUD's control strip lights that row for `ms` wall ms (null: none). */
  'combat:lesson': { row: 'dodge' | 'bite' | 'lunge' | 'guard' | null; ms?: number };
  'fight:feel': { kind: 'hitstop' | 'slowmo'; sec: number; k?: number; why: string };
  /** P2-066: the rat reared up (up true) or dropped back to all fours (false). M01 beat 5 reads it (the pups are spotted reared). */
  'player:rear': { up: boolean };
  /** The rat tucked into (hidden true) or left (false) a hide spot. */
  'player:hide': { hidden: boolean; spot: string; kind: string };
  /** P6-003: an idle moved on: `start`, a tense pose's `end`, a shake's `spray` (the water flying off the coat). Never a noise. */
  'player:idle': { act: 'groom' | 'shake' | 'tense'; phase: 'start' | 'end' | 'spray'; pos: Vec3Tuple; yaw?: number };
  /**
   * P3-022: a fight starts: the first wind-up of a rival in an encounter (`id` names the encounter, `foes` how many rats).
   * The music director plays the fight state; RegionRuntime keeps the HUD pips up (`setFight`). Emitters: the combat
   * verbs and the rival rat AI (P3-013, P3-014, P3-015); debug `region('fight', {on: true})`.
   */
  'fight:start': { id: string; foes: number; by?: string };
  /**
   * P3-022: the fight `id` ended: `won` (every foe beaten: the win stinger), `fled` (the last foe ran off), `lost` (the rat
   * was knocked out) or `abort` (a script stopped it). The music holds the fight state 4 s after the last fight ended.
   */
  'fight:end': { id: string; outcome: 'won' | 'fled' | 'lost' | 'abort' };
  /** P3-022: a rival chase starts (rival rats or a thief, not guards: guards drive the music through their AI states). */
  'chase:start': { id: string; by: string };
  /** P3-022: the rival chase `id` ended: `won` (the rat caught the thief) or `escaped` play the win stinger. */
  'chase:end': { id: string; outcome: 'won' | 'escaped' | 'lost' | 'abort' };
  /**
   * P4-034: a boss fight's music state (M30's white cat): `track` (a music id, `mus_boss_shiro`) takes the mission bed while
   * it is set, null ends it. A mission script raises it on its boss phases; a mission start or a scene change clears it.
   */
  'music:boss': { track: string | null };
  /**
   * The rat was knocked out (P2-058): a fall of more than 6 m, a kill volume or its last health pip (P3-006, cause
   * `health`). The world restarts it at the last checkpoint
   * (the mission restart path when a mission runs, else the region's spawn) after a short message.
   */
  'player:knockout': { height: number; cause: 'fall' | 'volume' | 'health'; pos: Vec3Tuple };
  /** P3-034: the rat touched down from the air (P2-058 landing): the fall height (m) since its last support and the landing kind. */
  /** P5-055: `surface` (the floor's foley surface) and `wet` (a wet floor) pick the landing dust (render only). */
  'player:land': { height: number; kind: string; pos: Vec3Tuple; surface?: string; wet?: boolean };
  /** P2-064: a spring launcher threw the rat (the runtime's launcher view flips it). */
  'launcher:fire': { id: string; pos: Vec3Tuple };
  /**
   * P3-006 damage API: any system asks for `n` pips of damage to the rat for `source` (`bite:<id>`, `lunge:<id>`, `gas`,
   * `heat`, `debug` ...). The region runtime applies it through the health model (`systems/health.ts`): ignored inside the
   * invulnerable window or while knocked out. `pos` is where the hit came from (optional, for the flinch direction).
   */
  'player:damage': { n: number; source: string; pos?: Vec3Tuple; pierce?: boolean };
  /**
   * P3-006: damage landed: pips lost, pips left of the max, and whether it was the last one (the knock out follows at once).
   * The HUD pips, the flinch, the camera shake and the pad rumble react to this.
   */
  'player:hurt': { n: number; source: string; pips: number; max: number; pos: Vec3Tuple; knockout: boolean };
  /** P3-006: a pip came back (10 s with no damage). */
  'player:heal': { pips: number; max: number };
  /** A verb was refused (for a prompt or a tutorial hint), for example squeezing while carrying a bulky item. */
  'player:blocked': { verb: string; reason: string };
  /** Interact prompt focus changed (HUD reads this). `id` null means nothing in reach. */
  'interact:focus': { id: string | null; prompt: string | null; /** World position of the focused spot, for the HUD prompt. */ pos?: Vec3Tuple; /** P2-030: the button the prompt names (default interact; a gnawable shows gnaw, P3-017 a Thread-Line hook or zip line the gadget; P4-056 the swing assist's release cue the jump; P5-011 the Takedown prompt attack). */ action?: 'gnaw' | 'gadget' | 'jump' | 'attack' };
  'interact:use': { id: string; kind: string };
  /** P5-055: `pos` where it was picked up (the pickup sparkle). */
  'item:pickup': { id: string; itemId?: string; bulky: boolean; pos?: Vec3Tuple };
  'item:drop': { id: string; pos: Vec3Tuple };
  'item:deliver': { id: string; at: string };
  /** `tear`: P4-004, a delicate gnawable's tear meter (0 to 1). */
  /** P5-055: `pos` (the bite point) and `kind` (what is gnawed) on the pulses, for the gnaw chips (render only). */
  'gnaw:progress': { id: string; progress: number; tear?: number; pos?: Vec3Tuple; kind?: string };
  /** `torn`: P4-004, a delicate gnawable came free torn (its tear meter filled first). */
  /** P6-051: `pos` and `kind` for the snap burst (render only). */
  'gnaw:done': { id: string; torn?: boolean; pos?: Vec3Tuple; kind?: string };
  /** P6-051: the binding weakened a step (1, 2; the chew set's words in `word`). */
  'gnaw:stage': { id: string; stage: number; kind: string; word: string; pos: Vec3Tuple };
  /**
   * P6-051: a rescue gnaw for the rat it holds (`Gnawable.rescue`): the teeth start (`chew`) and stop (`pause`), the binding
   * weakens (`stage`), it comes free (`release`, `beat` seconds of the release beat, `by` Haru's feet and `yaw`).
   */
  'gnaw:rescue': { who: string; id: string; phase: 'chew' | 'pause' | 'stage' | 'release'; stage: number; by: Vec3Tuple; yaw: number; beat?: number };
  /** P4-004 slow gnaw: a delicate gnawable's tear meter filled: it tore at `progress` (it still completes, `gnaw:done` follows). */
  'gnaw:torn': { id: string; progress: number };
  /** Stamina ran out (sprint is locked until it recovers) or recovered. The HUD arc reads `PlayerSnapshot.stamina` every frame. */
  'stamina:exhausted': { exhausted: boolean };
  /** A region finished loading and is now current (its scene, physics and player exist). */
  'region:loaded': { id: string };
  /**
   * P2-076 playable connectors: a trip through a connector started (the rat is in it), ended (handed over to the next
   * region) or was cut short by another load. `mode` is full (a first trip) or short (a repeat one).
   */
  'connector:trip': { phase: 'start' | 'end' | 'abort'; id: string; from: string; to: string; mode: 'full' | 'short'; seconds?: number | null };
  /** A timed region hazard struck (P2-076, a connector's drip): where, its index in the burst, the burst's last, and whether it hit the rat. */
  'hazard:strike': { id: string; pos: Vec3Tuple; n: number; last: boolean; hit: boolean };
  /**
   * P3-007: a gas cloud was spawned (`spawn`: by a script, a sprayer, the region or debug) or thinned away (`end`).
   */
  'hazard:gas': { id: string; phase: 'spawn' | 'end'; pos: Vec3Tuple; radius: number; life: number; source: string };
  /**
   * P6-014: a gas cycle chamber changed phase (safe, warning, fill, gas, clear) on the region clock: its id, the new phase and
   * the one before (null on a first read), the box's middle, the seconds left in the new phase, the region clock.
   */
  'gas:phase': { id: string; phase: 'safe' | 'warning' | 'fill' | 'gas' | 'clear'; prev: 'safe' | 'warning' | 'fill' | 'gas' | 'clear' | null; pos: Vec3Tuple; left: number; clock: number };
  /** P3-007: the rat went into (`enter`) or out of (`leave`) a hazard volume: a gas cloud, a heat zone, a smoke volume. */
  'hazard:zone': { kind: 'gas' | 'heat' | 'smoke'; id: string; phase: 'enter' | 'leave'; pos: Vec3Tuple };
  /** P2-022: a flow zone swept the rat off its end (`zone`); it is carried to the reset anchor `anchor` (from `pos`). */
  'water:swept': { zone: string; anchor: string; pos: Vec3Tuple };
  /** P4-012: the rat went into the water (swimming) or out of it (`reason` the mode change: swim_in, swim_stand, swim_out ...). */
  'player:swim': { swimming: boolean; reason: string };
  /**
   * P4-012 rising water: a mission drives the region's `WaterLevel` (`RegionRuntime`): `rise` starts a rise (levels in m over
   * the room's floor, `t` s already run on the mission timer), `t` alone moves the clock of the running rise, `hold` holds the
   * water at a level (0 drains the room).
   */
  'water:rise': { rise?: { from: number; to: number; over: number }; t?: number; hold?: number };
  /** P4-012: an island of the flooding room went under (or came back up), its top and the level (m over the floor). */
  'water:island': { id: string; under: boolean; top: number; level: number };
  /** P5-005: a swimming rat came into a current (`BuiltRegion.flows`): its id, speed (m/s) and direction [x, z]. */
  'flow:enter': { id: string; speed: number; dir: [number, number]; pos: Vec3Tuple };
  /** P5-005: the rat stepped onto a floating raft (`BuiltRegion.rafts`); `sinks` when it will sink under him. */
  'raft:board': { id: string; kind: string; sinks: boolean; pos: Vec3Tuple };
  /** P5-005: a sinking raft took 2.5 s of weight and starts down (0.3 m over 1.5 s, a splash noise 1.0 m). */
  'raft:sink': { id: string; pos: Vec3Tuple };
  /** P4-019: a hinged sign came down (the rooftops' neon sign after its stay was gnawed): its rest angle (degrees) and the trapped zone it closed. */
  'sign:tilt': { id: string; angle: number; trap: { min: Vec3Tuple; max: Vec3Tuple } };
  /** Subtitle line started / dialogue over (the HUD and the mission runtime read these). */
  /** A voiced line's voice length (the time it must stay up, without the pause after it) is known; it replaces the planned `seconds` of its `dialogue:line`. */
  'dialogue:voice': { dialogue: string | null; line: string | null; seconds: number };
  'dialogue:line': { speaker: string; text: string; index: number; total: number; /** Id of the dialogue this line belongs to (barks: `CH1_bark_<archetype>_<state>`). */ dialogue?: string | null; /** The line's id (P2-116) and its planned seconds on screen (read time). */ line?: string | null; seconds?: number; /** P2-129: the line answers the question just before it (the pair is one block). */ answers?: boolean; /** P4-074: the speaker is off screen by design (`DialogueLine.offscreen`). */ offscreen?: string; /** P4-086: in person, but this off screen voice once the rat left its speaker (`DialogueLine.away`). */ away?: string };
  'dialogue:end': { id: string };
  /** P2-032 cutscenes: start (shot count, planned seconds), each shot (a painted still, the camera fallback used, the pose clear), end (skipped or played out). */
  'cutscene:start': { id: string; shots: number; seconds: number };
  'cutscene:shot': { id: string; shot: string; index: number; still: boolean; fallback: string; clear: boolean };
  /** P7-258: a shot asked for the next shot's region to build ahead in the background. */
  'cutscene:ahead': { id: string; shot: string; region: string };
  /** P7-222: a caption of a cutscene shot starts typing on. */
  'cutscene:caption': { id: string; shot: string; text: string; kind: string };
  'cutscene:end': { id: string; skipped: boolean };
  /** The subtitle box shows or hides (the follow camera lifts the rat clear of it while it is up). */
  'subtitle:visible': { visible: boolean };
  /** A hidden cheese was picked up. `found` and `total` count this mission. */
  'cheese:collect': { id: string; found: number; total: number; /** P5-055: where it lay (the pickup sparkle). */ pos?: Vec3Tuple };
  /** A sleeper (the M01 pups) changed state: `event` is the transition, `state` and `meter` the result. */
  'pup:state': { id: string; event: 'stirred' | 'woke' | 'calmed' | 'asleep_again'; state: 'asleep' | 'stirred' | 'awake'; meter: number; pos?: Vec3Tuple };
  /** Mission scripts drive the den's flood: `level` 0 (dry) to 1 (the trench is brimming and the pipe is awash); `blocked` takes the pipe away. */
  'world:flood': { level: number; blocked: boolean };
  /** P2-017: a cook at the stove finished (Done on the final card): the dish, its grade and recipe score. */
  'cook:done': { dish: string; grade: string; score: number };
  /** P2-017: ingredients went into the den pantry (a mission delivery or completion, a debug save). */
  'kitchen:ingredients': { ids: string[]; source: string };
  /** P2-144: the den hub lays its crate lid over the drain trench (`on`) or takes it away (den/layout.ts HUB_PLANK). */
  'den:plank': { on: boolean };
  /** P2-160: a den story event fires (once per save, denHubLogic DEN_STORY_EVENTS): its `event:<type>` dialogue plays. */
  'den:event': { type: string };
  /** A guard changed what it is doing (see actors/ai/brain.ts): `id` is the spawn id, `reason` says why (seen, heard, escalated, calmed, searched, resumed ...). */
  'ai:state': {
    id: string;
    from: string;
    to: string;
    reason: string;
    /** Human variant (night_cook, officer ...), for barks. */
    archetype?: string;
    /** P5-019: the chapter whose bark bank he speaks from (`HumanSpawn.bark.chapter`: the koban's officers use the CH2 officer lines), else the mission's. */
    barkChapter?: number;
  };
  /**
   * A guard's attack moved on (P2-070): `windup` (the foot lifts, `spot` is where it lands 0.6 s later), `contact` (the foot is
   * down, `hit` says it caught the rat), `grab_start`, `grab_abort`. Scripts assert attacks from these instead of sampling state.
   */
  'ai:attack': { id: string; phase: 'windup' | 'contact' | 'grab_start' | 'grab_abort' | 'pounce'; spot?: Vec3Tuple; hit?: boolean };
  /**
   * P2-020: a bicycle patrol's ride moved on: `bell` (rung before he enters), `enter` (on stage at the head of his lane),
   * `brake` (no longer calm), `stopped`, `dismounted` (a normal human now), `mount`, `mounted` (riding on), `exit` (off stage).
   * `lap` is the lap slot (lap k starts `offset + k * period` s after the spawn).
   */
  'ai:bike': { id: string; phase: 'bell' | 'enter' | 'brake' | 'stopped' | 'dismounted' | 'mount' | 'mounted' | 'exit'; lap: number; pos: Vec3Tuple };
  /**
   * P3-010: a CCTV camera (`actors/ai/cctvCamera.ts`) moved on: `state` (from, to: unaware, suspicious, investigating, alert,
   * off), `seen_first` (the rat is near with a clear line to the lens), `spotted` (a fresh alert, `pos` the spot), `call`
   * (it called the nearest human, `by` his id), `gnaw_start` (its cable is being chewed), `off` (cut), `passed` (the rat
   * reached the camera's pass zone without an alert).
   */
  /**
   * P4-006 crows (`actors/crow`): lock (it has the rat), lost (cover, out of range, night), dive (the telegraph starts),
   * aim (the spot is fixed, 0.4 s before impact), hit, miss (why: dodge, cover, out), roost and wake. `spot` is the dive's
   * spot, `dist` the rat's distance from it at impact.
   */
  'ai:crow': { id: string; phase: 'lock' | 'lost' | 'dive' | 'aim' | 'hit' | 'miss' | 'roost' | 'wake' | 'swoop' | 'strike'; why?: string; pos: Vec3Tuple; spot?: Vec3Tuple; dist?: number };
  'ai:camera': { id: string; phase: 'state' | 'seen_first' | 'spotted' | 'call' | 'gnaw_start' | 'off' | 'passed'; from?: string; to?: string; reason?: string; pos?: Vec3Tuple; by?: string };
  /**
   * P5-019: a shared feed cable was gnawed through (the koban camera room's): every camera on it (`cameras`) is blind for good and
   * the monitor bank shows static. `pos` is the bite.
   */
  'camera:blind': { feed: string; cameras: string[]; pos: Vec3Tuple };
  /**
   * P5-019: a region's staff schedule moved a human on (koban, `koban/staff.ts`): `stretch` (the desk sitter stands up), `sit`
   * (back on his seat), `swap` (the hall pair change places), `coffee` (Mori goes for coffee), `look` (Mori looks round from his
   * seat), `check` (an officer goes to look at the blinded camera room), `checked` (he got there), `dispatch` (the alarm sent
   * him to the keypad), `back` (back to his work). `at` is where he goes, `why` what set it off.
   */
  'ai:patrol': { id: string; phase: 'stretch' | 'sit' | 'swap' | 'coffee' | 'look' | 'check' | 'checked' | 'dispatch' | 'back'; at?: Vec3Tuple; why?: string };
  /** P7-320: a calm man walked into the rat in the open and felt it (`BUMP`): the meter after it. */
  'ai:bump': { id: string; pos: Vec3Tuple; meter: number };
  /**
   * P3-009: a guard on the spill chore (`Guard.attendSpill`, steel balls): `called` (he heard or saw the spill, `how`, and
   * walks to `pos`, the spot he sweeps from), `sweep` (he stands there sweeping), `done` (swept, he goes back to work),
   * `abort` (something else took him off it: the rat, another noise).
   */
  /**
   * P3-011: a seated man counting money (the bagman, `GuardSeat.count`) looks up from the cash (`up`) or back down to it;
   * `window` is the glance's index on his seeded schedule (a noise from above also lifts his head). P5-074: `why` on a look up
   * says which: his own `glance`, or a noise he `heard`.
   */
  'ai:glance': { id: string; up: boolean; pos: Vec3Tuple; window: number; why?: 'glance' | 'heard' | null };
  /**
   * P7-294: a counting man's scan (`ai/watchScan.ts`): `beat` (he stirs, just before his own glance), `look` (his head comes
   * up, with `why`), `release` (back down to the cash). `pos` his eyes, `dist` m to the rat (-1: none); `near` when within
   * `SCAN.cueRange` (the cues sound only then).
   */
  'ai:scan': { id: string; phase: 'beat' | 'look' | 'release'; why?: 'glance' | 'heard' | 'seen'; pos: Vec3Tuple; dist: number; near: boolean };
  /**
   * P6-013: a hazmat staff's filter breath (every 3 s on his age clock): from his mask at `pos`, `dist` m from the rat (-1: no
   * rat), `heard` when the rat is within the breath's range (the sound plays then), `age` his clock.
   */
  'ai:breath': { id: string; pos: Vec3Tuple; dist: number; heard: boolean; age: number };
  /**
   * P3-012: a human's work (`humanWork.ts`): the exterminator lays a bait box (`place`, `at` its spot on the floor and his
   * `yaw`) and sprays a puff over it (`puff`, the gas cloud's id or null), or sprays at a rat he sees (`kind` spray); the
   * maintenance worker looks up at a lamp (`kind` lamp, `at` the lamp). `start` and `end` frame each job.
   */
  /**
   * P4-015: a sleeper (`actors/ai/sleeper.ts`): `stir` (a noise half woke him, `by` its kind, `dist` m), `calm` (back to deep sleep),
   * `wake` (`by` the noise or `staged`), `shout` (he saw the rat at `at`; `called` is the human sent to the spot), `doze` (asleep
   * again). `wake` is his wake meter after it.
   */
  'ai:sleeper': { id: string; phase: 'stir' | 'calm' | 'wake' | 'shout' | 'doze'; wake: number; pos: Vec3Tuple; by?: string; dist?: number; at?: Vec3Tuple; called?: string };
  /**
   * P4-013 tail a human (`systems/tail.ts`): the tailed man's look-back schedule (`tell`: he slows and turns his head; `look`: he
   * stops and looks back; `resume`), his arrival at the last route point (`tail:end`, with the hand over to the next region),
   * the tail meter's band changes (`why`: ok, far, unseen, close, lost, out_of_sight, in_view; `dist` m, `unseen` s) and its
   * fail (`lost` after 5 s red, `seen` when his meter reached alert).
   */
  'tail:look': { id: string; phase: 'tell' | 'look' | 'resume'; index: number; pos: Vec3Tuple; yaw: number };
  'tail:end': { id: string; pos: Vec3Tuple; handover?: { region: string; anchor: string } };
  'tail:band': { id: string; from: string; to: string; why: string; dist: number; unseen: number };
  'tail:fail': { id: string; why: 'lost' | 'seen'; dist: number; unseen: number };
  /**
   * P4-013 crowds (`actors/crowd`): a pedestrian kicked the rat aside (`at` the rat's feet before, `dir` the flat direction,
   * `dist` m), or noticed it and shrieked (`at` the rat's spot; a 4 m lure noise there, his alert bark).
   */
  'crowd:kick': { id: string; pos: Vec3Tuple; at: Vec3Tuple; dir: [number, number]; dist: number };
  'crowd:shriek': { id: string; pos: Vec3Tuple; at: Vec3Tuple; meter: number };
  'ai:work': { id: string; kind: 'bait' | 'lamp' | 'spray' | 'sweep'; phase: 'start' | 'place' | 'puff' | 'end'; pos: Vec3Tuple; at?: Vec3Tuple; gas?: string | null; target?: 'bait' | 'rat'; yaw?: number };
  /** P4-011: a guard saw a curious target (the kitten, `GuardEnv.curios`) and walks over to look at it from `spot`. */
  'ai:curious': { id: string; target: string; at: Vec3Tuple; spot: Vec3Tuple };
  /** P6-011: the raid was laid over the current region (or taken off it): its searchers, gas, trap, van and sirens. */
  'raid:state': { region: string; on: boolean; humans: string[] };
  /** P6-011: a raid sprayer's tank left a drifting cloud behind him (the gas id). */
  'raid:gas': { by: string; id: string; pos: Vec3Tuple };
  /**
   * P4-007 throwables (`world/throwables/throwSystem.ts`): `toss` (the rat threw `item` from `from` to land at `at`; `left` throws
   * of it remain), `empty` (a press with none left: nothing happens), `land`, `puff` (a pepper pellet burst at `at`), `fuse` (a
   * firecracker lies lit at `at`), `bang` (it went off: `heard` lists who heard it and what each did: look, wake).
   */
  /**
   * P4-007 a throw's phases. P5-022 the fish scrap: `scrap` (it lies), `lure` (cats it turned: `cats`), `eaten`, `gone` (it
   * went stale untouched); `id` names the scrap.
   */
  'throw:event': { phase: 'toss' | 'empty' | 'land' | 'puff' | 'fuse' | 'bang' | 'scrap' | 'lure' | 'eaten' | 'gone'; item: string; at: Vec3Tuple; from?: Vec3Tuple; left?: number; dist?: number; heard?: Array<{ id: string; kind: 'human' | 'cat' | 'walker'; did: 'look' | 'wake' | 'none'; dist: number }>; id?: string; cats?: string[] };
  /**
   * P4-007: a human, a cat or a moving cat (`walker`: Shiro, his reaction is the Shiro hunter task P4-009) breathed a pepper
   * puff: it sneezes and is blind `seconds` (perception off). `puff` is the puff's id.
   */
  'ai:sneeze': { id: string; kind: 'human' | 'cat' | 'walker'; pos: Vec3Tuple; seconds: number; puff: string; archetype?: string };
  /**
   * P4-011: young Shiro, the kitten follower (`actors/cat/kittenSystem.ts`): its state changed (follow, sit, left, hide,
   * bolt, basket, out, sleep) and why.
   */
  'kitten:state': { id: string; from: string; to: string; reason?: string; pos: Vec3Tuple };
  'ai:sweep': { id: string; phase: 'called' | 'sweep' | 'done' | 'abort'; pos: Vec3Tuple; at?: Vec3Tuple; how?: 'heard' | 'seen' };
  /**
   * P3-009: steel balls (`world/balls`): a ball box spilled (`spill`: `count` balls from `pos`, poured toward `dir`, `how` it
   * went: tipped over or fell and hit the floor).
   */
  'world:balls': { id: string; phase: 'spill'; pos: Vec3Tuple; dir: [number, number]; count: number; how: 'tip' | 'fall' };
  /** P3-009: the rat ran over steel balls and slipped (`balls` stepped on in the window, its speed): 0.5 s, a 1.2 m noise. */
  /** P3-009 steel balls (`balls` under the feet); P4-004 a wet floor (`wet`: a gallop stop or a sharp turn, `balls` 0). */
  'player:slip': { pos: Vec3Tuple; balls: number; speed: number; wet?: 'stop' | 'turn' };
  /** P4-005: a wind gust threw the rat off a balance line (`side` +1 left of the line, -1 right: downwind). */
  'player:gust': { what: 'thrown'; zone: string; line: string; pos: Vec3Tuple; side: number; speed: number; style: string };
  /** P6-023: a typhoon gust blew the rat off a ledge, the dock edge or a line. */
  'player:blown_off': { what: 'ledge' | 'line'; zone: string; pos: Vec3Tuple; style: string; line?: string };
  /** P6-024: tells the harbor's Kujo boat what to do: the gangway comes up, the boat leaves, or all back as it was (a restart). */
  'boat:order': { op: 'hold' | 'gangway' | 'depart' | 'sail' | 'reset' };
  /** P6-024: the boat's run: the gangway came up, it left, its ropes slipped, it is 3 m off (`gone`). */
  'boat:state': { phase: 'gangway_up' | 'depart' | 'ropes_slip' | 'gone' };
  /** P6-023: a flying debris piece's life: `telegraph` (0.8 s before it flies), `launch`, `hit` (the rat), `crash` (blocked), `gone`. */
  'debris:event': { what: 'telegraph' | 'launch' | 'hit' | 'crash' | 'gone'; id: string; kind: string; zone: string; clock: number; pos: Vec3Tuple; dir: [number, number]; blockedBy?: string };
  /** P4-005: a gust zone's phase changed (quiet, warning, gust) on the region clock. */
  'gust:phase': { zone: string; from: string; to: string; clock: number; warning: number; start: number; end: number };
  /** A guard caught the rat (stomp or grab). */
  'ai:caught': { id: string; how: 'stomp' | 'grab' | 'pounce' };
  /** P6-038: the washed morning was laid over a region or taken off it (`world/morning/morningRun.ts`). */
  'morning:state': { region: string; on: boolean; humans: string[] };
  /** P2-029: the escort (Kobu, `actors/ai/escort.ts`) changed state: follow, wait, freeze, hide, stuck, blocked. */
  'escort:state': { id: string; from: string; to: string };
  /** P2-029: the escort squeaked (left behind over 3 m, or stuck in a trap): the HUD shows a direction hint toward `pos`. */
  'escort:squeak': { id: string; pos: Vec3Tuple; reason: 'behind' | 'stuck' };
  /** P2-029: the escort says a bark: the dialogue `<prefix>_bark_<who>_<state>` (M07_bark_kobu_freeze), else a fallback line. */
  'escort:bark': { id: string; who: string; state: string; prefix: string };
  /**
   * P5-023: Ginko the ally (`actors/ai/allySystem.ts`) changed state: follow, wait, blocked, hide, go, rattle, back, hurt,
   * out. `order` is her standing order (follow or wait), `pips` her pips left.
   */
  'ally:state': { id: string; from: string; to: string; order: string; pips: number };
  /** P5-023: a command to the ally: `hold` (Wait here / Follow) or `distract`; refused with `why` (busy, no_path, hurt, out, off). */
  'ally:command': { id: string; cmd: 'hold' | 'distract'; ok: boolean; order?: string; why?: string; to?: Vec3Tuple; dist?: number };
  /** P5-023: the ally's rattle: `start` (the guards sent to look), `noise` (each rattle sound), `end` (time, guard, hurt). */
  'ally:rattle': { id: string; phase: 'start' | 'noise' | 'end'; at: Vec3Tuple; why?: string; guards?: string[] };
  /** P5-023: a guard saw the ally: one pip gone (`pips` left); at 0 she is out and the mission fails ("Ginko is hurt"). */
  'ally:hurt': { id: string; pips: number; by: string };
  /** P5-023: the ally cannot follow Haru (a climb he took): she waits and calls once. */
  'ally:call': { id: string; pos: Vec3Tuple };
  /**
   * P3-014: a Dobu-kai rival rat (`actors/dobu/rival.ts`) changed mode: idle, hunt, blocked (only a squeeze gap leads to
   * Haru: `too_big`), search, return, flee (beaten), gone.
   */
  'rival:state': { id: string; from: string; to: string; reason: string };
  /**
   * P3-014: a rival's attack moved on: `windup` (the telegraph: a rear back before a bite, a crouch before a lunge),
   * `strike`, then `hit` (it bit Haru) or `miss`; `dodged` (Haru dodged it). Scripts assert attacks from these.
   */
  /** P5-012: `blocked` (it met Haru's shield) and `parried` (a perfect block: it staggers, open to a finisher). */
  'rival:attack': { id: string; kind: 'bite' | 'lunge'; phase: 'windup' | 'strike' | 'hit' | 'miss' | 'dodged' | 'blocked' | 'parried'; pos: Vec3Tuple };
  /**
   * P5-025 Gonzo the boss (`actors/boss/gonzoActor.ts`): `gonzo:act` his act or a move's phase changed (`move` the move, the
   * phase tell, strike, recover or hold); `gonzo:hit` Haru's bite or lunge landed (`ticks` taken, `left` of `max`, `bars`
   * left, his `reaction`, `gated` when the bar's wall gate held it); `gonzo:bar` a bar emptied (`bar` its index, `left` bars
   * left, 0 beaten); `gonzo:strike` one of his strikes (`phase` impact, release, land, hit, miss, dodged, blocked, parried);
   * `gonzo:stun` a charge met a wall; `gonzo:roar` the roar (phase 2 calls the grunts in).
   */
  'gonzo:act': { id: string; from: string; act: string; phase: string; move: string | null };
  'gonzo:hit': { id: string; kind: 'bite' | 'lunge'; ticks: number; left: number; max: number; bars: number; reaction: string; stunned: boolean; gated: boolean };
  'gonzo:bar': { id: string; bar: number; left: number };
  'gonzo:strike': { id: string; move: string; phase: 'impact' | 'release' | 'land' | 'hit' | 'miss' | 'dodged' | 'blocked' | 'parried'; pos: Vec3Tuple; landed?: boolean };
  'gonzo:stun': { id: string; why: 'wall'; sec: number; wallStuns: number; pos: Vec3Tuple };
  'gonzo:roar': { id: string; pos: Vec3Tuple };
  /**
   * P5-027 the arena's hazards (`world/regions/storm_drains/arenaHazards.ts`, the world side; the boss brain reads them):
   * `gonzo:swept` the flood current caught a staggered Gonzo in its path (`from` where); `gonzo:slam` it carried him `carried`
   * m into the wall and knocked him out (`pos` where he hit).
   */
  'gonzo:swept': { id: string; from: Vec3Tuple };
  'gonzo:slam': { id: string; from: Vec3Tuple; pos: Vec3Tuple; carried: number };
  /**
   * P5-027 the arena's valves: `valve:turn` Haru started turning a wheel (a hold of interact, noise 1.0 m), `valve:cancel` he let
   * go before the 3 s (`k` how far it got, 0..1), `valve:open` the 3 s turn is done (valve A floods the low ring, valve B opens
   * the inflow and the current).
   */
  'valve:turn': { id: string; pos: Vec3Tuple };
  'valve:cancel': { id: string; k: number };
  'valve:open': { id: string; pos: Vec3Tuple };
  /** P6-018: a wire of the cable bundle was bitten through; `left` still whole. */
  'wire:cut': { id: string; left: number; pos: Vec3Tuple };
  /** P6-018: the bundle's last wire cut the master switch: every cage unlocks. */
  'cages:open': { by: string; pos: Vec3Tuple };
  /** P6-018: the sprinklers came on: the rooms, the cameras blinded, the staff who leave and the staff posted at the dock. */
  'sprinklers:on': { rooms: string[]; cameras: string[]; leaving: string[]; posted: string[]; pos: Vec3Tuple };
  /** P6-018: a staff member's order from the sprinklers: `leave`, `post`, or `out` (gone by the front door). */
  'facility:staff': { id: string; phase: 'leave' | 'post' | 'out'; at: Vec3Tuple };
  /** P6-018: the rat stepped onto a conveyor belt or came off it. */
  'belt:ride': { id: string; phase: 'board' | 'off'; pos: Vec3Tuple };
  /**
   * P5-027: the arena's water: `arena:flood` a rise starts (`level` m over the low ring's floor it goes to, `over` s, `why`
   * valve_a, valve_b, phase3 or debug); `arena:current` the flood current on or off; `arena:sink` a platform starts down
   * (`order` 1 first); `arena:phase` asks the world for a phase's hazards (the brain or a script emits it: 3 floods the middle
   * to swim depth and sinks the platforms).
   */
  'arena:flood': { level: number; over: number; why: string };
  'arena:current': { on: boolean };
  'arena:sink': { id: string; order: number; depth: number };
  'arena:phase': { phase: number };
  /**
   * P5-028 the boss brain (`actors/boss/gonzoBrain.ts`): `boss:phase` a phase of the fight starts (`n` 1 to 3: each is a
   * checkpoint; `retry` true when Haru was knocked out and the fight went back to its start); `boss:end` the fight is over
   * (`won`: the current slammed him; the mission raises its finish cutscene).
   */
  'boss:phase': { id: string; n: number; retry: boolean };
  'boss:end': { id: string; outcome: 'won' };
  /** P5-028: the floor of an area changed (the arena's platforms sank or came back up): the rival nav grid is stale. */
  'nav:changed': { why: string };
  /** P5-095: one of Gonzo's strikes knocks Haru back (`dir` x, z unit; `dist` m over `sec` s): the charge and the slam. */
  'gonzo:knock': { id: string; move: string; dir: [number, number]; dist: number; sec: number };
  /**
   * P6-028 Shiro the boss: `type` tell, leap, strike, land, slam, stunned, stun_end, pin, pin_miss, pin_end, struggle, slip, hang_claws, hang_tail,
   * pull_up, pulled_up, walk_away, bell, gone, will. `data` by type (`ShiroBossActor`).
   */
  'shiro:boss': { id: string; type: string; pos: Vec3Tuple; data: Record<string, unknown> };
  /**
   * P6-030 the tail hold (`TailEventType`): `window` the press may come, `missed` it did not (the slip replays), `fired`, `caught`, `tetsu` (8 s), `shiro_pulled_up`
   * (12 s), `let_go` (0 stamina), `restart`, `done`. What the brain listens for: `shiro_pulled_up` and `let_go`.
   */
  'tail_hold:event': { type: string; held: number; stamina: number; misses: number; letGoes: number };
  /** P6-029: the Kurosawa roof's hazards (`RoofHazardType`): bolts, the letter's creak, fall and landing, slams, the bent antenna. */
  'roof:hazard': { type: string; pos: Vec3Tuple; data: Record<string, unknown> };
  /** P6-029: put the roof back: `keep` a phase restart (the bolts stay gnawed, decisions.md), else all clear. */
  'roof:restart': { keep: boolean };
  /** P3-014: a rival says a bark: the CH2 line `CH2_bark_<archetype>_<state>` (dobu_grunt: alert, fight, hurt, lost, back_to_work). */
  'rival:bark': { id: string; archetype: string; state: string };
  /** P3-014: a rival cannot reach Haru: `why` too_big (only `gap`, a squeeze gap, leads to him) or no_path. */
  'rival:blocked': { id: string; why: string; gap: string | null; pos: Vec3Tuple };
  /**
   * P3-015: a rival gave Haru up (GAME.md "Tail and lose": not seen for 5 s and no path to where it saw him last). `was`
   * tail (a tailing rat: it taunts and walks off) or hunt; `why` what stopped it (too_big at `gap`, balance_line, climb,
   * too_high, no_path) or unseen.
   */
  'rival:lost': { id: string; was: 'tail' | 'hunt'; why: string; gap: string | null; pos: Vec3Tuple; unseen: number };
  /**
   * P5-006 camp stealth: a camp rival's detection meter changed state (unaware, suspicious, investigating, alert: the shared
   * meter), with its act now (`camp.ts` CampAct) and why (seen, heard, partner, whistle, body).
   */
  'rival:detect': { id: string; from: string; to: string; act: string; reason: string; meter: number };
  /** P5-006: a camp rival found a downed mate (`body`): it goes to look (investigating, never alert). */
  'rival:body': { id: string; body: string; pos: Vec3Tuple };
  /**
   * P5-011 sneak takedown (`systems/takedown.ts`): Haru's bite at the nape put rival `id` down (stunned `sec` s). Mission scripts
   * and a "No takedowns" optional listen for it.
   */
  'takedown:done': { id: string; by: string; pos: Vec3Tuple; sec: number };
  /** P5-011: the taken down rat stirs (the last 3 s of its stun: a small shake; also `mission:event` `grunt_waking`). */
  'takedown:stir': { id: string; pos: Vec3Tuple; left: number };
  /** P5-011: the taken down rat is up again, dazed, and searches (its camp act `search`). */
  'takedown:wake': { id: string; pos: Vec3Tuple };
  /**
   * P5-006: a sentry went alert and blew its whistle at `pos` (heard `radius` m, through any masking): every rival within `call`
   * m hunts Haru at `at` (his last known spot); `called` lists them.
   */
  'dobu:whistle': { id: string; pos: Vec3Tuple; at: Vec3Tuple; radius: number; call: number; called: string[] };
  /** P5-006: a sentry's lighter lamp changed phase: `sputter` (the flame stutters), `gap` (out while it is struck again), `on`. */
  'dobu:lamp': { id: string; phase: 'on' | 'sputter' | 'gap' };
  /**
   * P5-015 heist toolkit (`systems/heist.ts`, `world/heist/heistSet.ts`): Haru pressed plate `key` of keypad `id` and it was the
   * next digit of the code (`typed` digits right so far, a chirp); `keypad:wrong` a wrong press (a buzz heard `KEYPAD.wrongNoise`
   * m; the entry reset; `wrongs` in a row, `alarm` when this one rang it); `keypad:ok` the last digit: it opens.
   */
  'keypad:digit': { id: string; key: string; typed: number; pos: Vec3Tuple };
  'keypad:wrong': { id: string; key: string; wrongs: number; alarm: boolean; pos: Vec3Tuple };
  'keypad:ok': { id: string; pos: Vec3Tuple };
  /** P5-015: three wrong presses in a row at keypad `id` rang the station alarm at `pos` (a mission sends the nearest officer). */
  'heist:alarm': { id: string; pos: Vec3Tuple };
  /** P5-015: a drawer's pull started (`drawer:pull`, a scrape) and, `DRAWER.open` s later, it is open with `item` showing. */
  'drawer:pull': { id: string; pos: Vec3Tuple };
  'drawer:open': { id: string; item: string | null; pos: Vec3Tuple };
  /** P5-015: Haru committed to entrance `id` of a heist (walked into its commit zone first). */
  'heist:entry': { id: string; pos: Vec3Tuple };
  /** P3-015: the thief got away: Haru was more than 8 m behind him for 6 s (his chase ends `lost`). */
  'thief:lost': { id: string; behind: number; pos: Vec3Tuple };
  /** P3-015: the thief reached the end of his run (`lost`: he had already got away); he is gone. */
  'thief:goal': { id: string; behind: number; lost: boolean; pos: Vec3Tuple };
  /** P3-016: a guard caught an escort that is taken when caught (a pup of the group escort): it is lost. */
  'escort:grabbed': { id: string; by: string; how: 'stomp' | 'grab' };
  /**
   * P3-016: an actor is in a gas cloud. The hazard system (P3-007 gas clouds, `world/hazards/hazardSystem.ts`) emits it for
   * every pup it finds inside one: on the step it goes in, then every `HAZARD_CONTACT_EVERY` (0.25 s) while it stays (the
   * event log keeps 600 entries); `source` is the cloud id. A pup of the group escort (`actors/pup/pupEscort.ts`) runs back to its nest.
   */
  'gas:contact': { actorId: string; source?: string };
  /** P3-016: a pup of the group escort changed state (nest, follow, sit, flee, lost). */
  'pups:state': { id: string; from: string; to: string };
  /** P3-016: a squeak called these pups (front of the line first). */
  'pups:called': { ids: string[]; pos: Vec3Tuple };
  /** P6-019: a prisoner of the mass escort changed state (nest, follow, sit, flee, lost). */
  'prisoners:state': { id: string; from: string; to: string };
  /** P6-019: a squeak called these prisoners (front of the line first). */
  'prisoners:called': { ids: string[]; pos: Vec3Tuple };
  /** P6-019: a prisoner in the line came onto a belt or left it. */
  'prisoners:ride': { id: string; belt: string; phase: 'board' | 'off'; pos: Vec3Tuple };
  /** A cat's state changed (P2-023, `actors/cat`): asleep, stirred, awake, crouch, pounce, land, caught, return, settle. */
  'cat:state': { id: string; from: string; to: string; reason: string; meter: number };
  /**
   * P4-009 Shiro the hunter (`actors/cat/shiro.ts`): `type` state (from, to, reason), ambush (spot, exit, his and Haru's
   * predicted arrival times), arrived, tell, leap, land (hit, dist, why), search (order), searched, found, lose, tick (the
   * bell tick within 2 m), sniff, learn (a hide spot Haru used: count), blind, look. `pos` is Shiro's feet.
   */
  'ai:shiro': { id: string; type: string; pos: Vec3Tuple; from?: string; to?: string; reason?: string; data?: Record<string, unknown> };
  /**
   * P5-022 the hired market cat (`actors/cat/marketCat.ts`): `type` state (from, to, reason), ambush (it springs to its post),
   * lure (a scrap turned it: scrap, at, dist), eat (it eats: scrap, yaw), ate, leave (it left a scrap unfinished: why), tell,
   * leap, land (hit, dist, why), blind. `pos` is its feet.
   */
  'ai:marketcat': { id: string; type: string; pos: Vec3Tuple; from?: string; to?: string; reason?: string; data?: Record<string, unknown> };
  /**
   * P5-022 the market cat's ambush trigger (a mission script or a region trigger): every lurking market cat of the region
   * (or only `id`) springs to its post. `by` says what pulled it.
   */
  'cat:ambush': { id?: string; by?: string };
  /** P5-024: a market cat (or every one) turned for good: it rests at `post` and no longer hunts the rat. */
  'cat:turn': { id?: string; post?: { at: Vec3Tuple; yaw: number } | null; by?: string };
  /** The mission ended (complete or failed); the results screen reads this. */
  'mission:results': MissionResults;
  /**
   * P2B-106: the HUD put a toast on screen (the caught flow's reason, a knock out). Scripts wait for this event instead of
   * reading `hud.toast` at a fixed time: the toast runs on the wall clock and is gone after `ms` on a loaded page.
   */
  /** P4-057: `sub` the second line (a checkpoint's number, where a retry goes back to), `icon` its drawn icon. */
  'hud:toast': { text: string; ms: number; sub?: string; icon?: 'checkpoint' | 'retry' };
  /** P5-053: the HUD's optional goal row changed state in play (done: ticked green, lost: greyed out); scripts assert it. */
  'hud:optional': { id: string; state: 'open' | 'done' | 'lost'; text: string };
  /** P4-083: the HUD showed the checkpoint save mark (bottom right): the checkpoint's number of the mission's total. */
  'hud:save': { n: number | null; total: number | null };
}

type Handler<T> = (payload: T) => void;
type AnyHandler = (type: string, payload: unknown) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();
  private anyHandlers = new Set<AnyHandler>();

  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => this.off(type, fn);
  }

  once<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    const off = this.on(type, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  off<K extends keyof E>(type: K, fn: Handler<E[K]>): void {
    this.handlers.get(type)?.delete(fn as Handler<never>);
  }

  /** Listen to every event (debug log, replay). */
  onAny(fn: AnyHandler): () => void {
    this.anyHandlers.add(fn);
    return () => this.anyHandlers.delete(fn);
  }

  /** P7-305 debug (the frame trace): when set, every emit's handler time in ms by event type. Null (free) otherwise. */
  static timer: ((type: string, ms: number) => void) | null = null;

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const timer = EventBus.timer;
    const t0 = timer ? performance.now() : 0;
    // Copy so handlers may unsubscribe while we iterate.
    for (const h of [...(this.handlers.get(type) ?? [])]) (h as Handler<E[K]>)(payload);
    for (const h of [...this.anyHandlers]) h(String(type), payload);
    if (timer) timer(String(type), performance.now() - t0);
  }

  clear(): void {
    this.handlers.clear();
    this.anyHandlers.clear();
  }
}

/**
 * P2B-103: a bus a region is handed (`RegionPhysicsApi.bus`): it listens and emits on the game's bus, and `release()`
 * takes every listener it added off at once and drops its later emits. A region left behind by a connector hand over is
 * released in the swap, so it never hears (or answers) the next region's events while its GPU frees wait two frames.
 */
export class ScopedBus<E extends object = GameEvents> extends EventBus<E> {
  private readonly offs = new Set<() => void>();
  private released = false;

  constructor(private readonly target: EventBus<E>) {
    super();
  }

  override on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    if (this.released) return () => undefined;
    const off = this.target.on(type, fn);
    const o = (): void => {
      off();
      this.offs.delete(o);
    };
    this.offs.add(o);
    return o;
  }

  override off<K extends keyof E>(type: K, fn: Handler<E[K]>): void {
    this.target.off(type, fn);
  }

  override onAny(fn: AnyHandler): () => void {
    if (this.released) return () => undefined;
    const off = this.target.onAny(fn);
    const o = (): void => {
      off();
      this.offs.delete(o);
    };
    this.offs.add(o);
    return o;
  }

  override emit<K extends keyof E>(type: K, payload: E[K]): void {
    if (!this.released) this.target.emit(type, payload);
  }

  /** Only this scope's listeners: the game's bus keeps everyone else's. */
  override clear(): void {
    for (const o of [...this.offs]) o();
  }

  /** Every listener added through this scope off, and its later emits dropped. */
  release(): void {
    this.clear();
    this.released = true;
  }

  /** Listeners this scope still has on the game's bus (tests, debug). */
  get listeners(): number {
    return this.offs.size;
  }

  get isReleased(): boolean {
    return this.released;
  }
}
