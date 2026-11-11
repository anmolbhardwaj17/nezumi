import { climb, face, goto, hold, retry, shot, sneak, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { BENCH, BENCH_HIDE_X, CHANNEL, CHANNEL_X1, DUCKBOARD, L12_X, LOCKERS, LOCKERS_X1, PIPE, PIT, SENTO_ANCHORS, TOWEL } from '../../world/regions/sento/layout';
import { CHEESE } from '../m26/data';

/**
 * P4-030: M26's walks in the sento as autopilot steps (input only), shared by the solution and the headless tests
 * (`m26Routes.test.ts`, `cheeseReach.test.ts`). The way in is route A's first half (layout.ts ROUTES.A, "locker tops, the
 * wall pipe and the towel rail"): through the noren, up the bath towel on the lockers' west end onto the locker tops, east
 * along them and out onto the hot water pipe for the wedge on it, back onto the tops over locker 12 and a soft drop in front
 * of its door. The way out is route B's end: through the glass door into the bath hall, along its east aisle in the steam by
 * the drain to the channel's head and the drain slide into the sump (drain_channel). Each list starts where its first goto
 * can walk from and ends standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const z = (w: World): number => w.pos()?.[2] ?? 0;
const mode = (w: World): string | undefined => w.state().player?.mode;
const grounded = (w: World): boolean => mode(w) === 'ground';
const at = (name: string): P => {
  const a = SENTO_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
/** Standing on a top `h` m high (on the floor mode, within `tol`). */
export const onTop = (h: number, tol = 0.04) => (w: World): boolean => grounded(w) && Math.abs(y(w) - h) < tol;
export const onFloor = (w: World): boolean => grounded(w) && Math.abs(y(w)) < 0.05;
export const onTops = onTop(LOCKERS.top, 0.04);
export const onPipe = (w: World): boolean => mode(w) === 'balance' && y(w) > PIPE.top - 0.06;
/** Inside locker 12's box (on its floor, south of the door). */
export const inLocker = (w: World): boolean => {
  const p = w.pos();
  return !!p && Math.abs(p[0] - L12_X) < 0.2 && p[2] < LOCKERS.z1 - 0.01 && p[1] < 0.3;
};
/** On the changing room boards in front of locker 12, out of its slit. */
export const outOfLocker = (w: World): boolean => onFloor(w) && z(w) > LOCKERS.z1 + 0.05;
export const inSump = (w: World): boolean => grounded(w) && y(w) < PIT.floor + 0.05;

/** The noren doorway's two sides (the entrance's concrete, the changing room's boards). */
const NOREN_IN: P = [2.6, 2.2];
const NOREN_OUT: P = [3.2, 2.2];
/** The towel corner at the lockers' west end, facing the towel (route A's climb). */
export const TOWEL_FOOT: P = at('a_towel');
/** On the locker tops over locker 12, on the tops' middle line. */
export const OVER_L12: P = [L12_X, 0.25];
/** On the boards in front of locker 12 (the `lockers` anchor) and in the box at the notebook. */
export const L12_FRONT: P = at('lockers');
export const L12_IN_AT: P = [L12_X, 0.36];

/** From entrance_shoes east through the noren and round the bandai's south to the towel at the lockers' west end, sneaking. */
export const entranceToTowel = (): Step[] => [
  sneak(true),
  goto(NOREN_IN, { tol: 0.08, timeout: 12 }),
  goto(NOREN_OUT, { tol: 0.08, timeout: 8 }),
  goto([TOWEL_FOOT[0], 0.75], { tol: 0.06, timeout: 10 }),
  goto(TOWEL_FOOT, { tol: 0.04, timeout: 6 }),
  face({ yaw: PI / 2 }),
];

/** Up the bath towel on the rail (a climb, pushed into it) and over onto the locker tops. */
export const towelUp = (): Step[] => [retry([goto(TOWEL_FOOT, { tol: 0.05, timeout: 4 }), face({ yaw: PI / 2 }), climb([TOWEL.x + 0.2, TOWEL_FOOT[1]], { timeout: 12 }), waitUntil('up on the locker tops', onTops, { timeout: 3 })], onTops, { tries: 3 })];

/** East along the locker tops (sneaking) to the column over locker 12. */
export const topsToL12 = (): Step[] => [sneak(true), goto([LOCKERS.x0 + 0.35, 0.25], { tol: 0.06, timeout: 8 }), goto(OVER_L12, { tol: 0.04, timeout: 12 })];

/**
 * From over locker 12 east along the tops, out onto the hot water pipe (balance) to the wedge over the cooler's corner, then
 * back west onto the tops over locker 12 (the pipe runs both ways: the stick along it).
 */
export const pipeCheese = (): Step[] => [
  sneak(true),
  goto([LOCKERS_X1 - 0.12, PIPE.z], { tol: 0.04, timeout: 12 }),
  face({ yaw: PI / 2 }),
  goto([CHEESE.pipe[0], PIPE.z], { tol: 0.05, timeout: 14 }),
  waitUntil('on the pipe', onPipe, { timeout: 2 }),
  face({ yaw: -PI / 2 }),
  goto([LOCKERS_X1 - 0.2, PIPE.z], { tol: 0.05, timeout: 14, until: (w) => onTops(w) && (w.pos()?.[0] ?? 99) < LOCKERS_X1 - 0.15 }),
  waitUntil('back on the locker tops', onTops, { timeout: 3 }),
  goto(OVER_L12, { tol: 0.04, timeout: 14 }),
];

/**
 * Off the tops' front edge over locker 12 (sneak held: a soft landing, 1.8 m), onto the boards in front of its door. A drop
 * that lands off line walks back in front of the slit.
 */
export const dropToL12 = (): Step[] => [
  sneak(true),
  face({ yaw: 0 }),
  goto([L12_X, LOCKERS.z1 + 0.3], { tol: 0.06, timeout: 8, until: onFloor }),
  waitUntil('down on the boards', onFloor, { timeout: 4 }),
  goto(L12_FRONT, { tol: 0.05, timeout: 6 }),
];

/** Into locker 12 through the ventilation slit (pushed into it: the squeeze), on in to the notebook. */
export const intoSlit = (): Step[] => [
  sneak(true),
  face({ yaw: PI }),
  // P5-091: the in leg twice. Its target is 8 cm past the slit's exit, and a goto lets go on a slide it predicts from the
  // rat's speed: on a long tick (a loaded machine) round the squeeze's snap it let go inside the slit (the crawl stops with
  // the stick: parked in `squeeze`) or just past it, and every try did the same. The second goto starts from rest and walks
  // the rest (a no-op when the first one got there).
  retry([goto([L12_X, LOCKERS.z1 + 0.12], { tol: 0.04, timeout: 6 }), goto(L12_IN_AT, { tol: 0.03, timeout: 12 }), goto(L12_IN_AT, { tol: 0.03, timeout: 6 })], (w) => inLocker(w) && grounded(w) && z(w) < L12_IN_AT[1] + 0.04, { tries: 3 }),
];

/** Out through the slit again (pushed north into it from the box) onto the boards in front of the door. */
export const outOfSlit = (): Step[] => [sneak(true), retry([goto([L12_X, LOCKERS.z1 + 0.3], { tol: 0.05, timeout: 12 })], outOfLocker, { tries: 3 })];

/** The bench's hide spot (under it, the dozing bather on top) and the way there from locker 12's front. */
export const BENCH_HIDE: P = [BENCH_HIDE_X, (BENCH.z0 + BENCH.z1) / 2];
/** Under the seat's south edge in front of the bench's hide spot (in the Hide prompt's reach), facing north. */
export const BENCH_SOUTH: P = [BENCH_HIDE_X, BENCH.z0 + 0.01];
export const toBench = (): Step[] => [sneak(true), goto([BENCH_HIDE_X, 2.0], { tol: 0.08, timeout: 10 }), goto(BENCH_SOUTH, { tol: 0.05, timeout: 6 })];

/** The glass door and the duckboard inside it; the hall's east aisle; the channel's head (route B's `b_slide`, facing east). */
export const DOOR_OUT: P = [7.0, 4.75];
export const HALL_IN: P = [7.0, (DUCKBOARD.z0 + DUCKBOARD.z1) / 2];
export const SLIDE_HEAD: P = at('b_slide');

/** From the bench north to the glass door, through it over the duckboard into the bath hall. */
export const benchToHall = (): Step[] => [
  // Sneaking while the dozing bather is within 1.6 m (a walk's step is heard 1.4 m off), then a walk: quick, before the
  // attendant comes back through the door.
  sneak(true),
  goto([BENCH_HIDE_X, 3.3], { tol: 0.1, timeout: 8 }),
  goto([6.3, 3.95], { tol: 0.12, timeout: 10 }),
  sneak(false),
  goto(DOOR_OUT, { tol: 0.1, timeout: 8 }),
  goto(HALL_IN, { tol: 0.1, timeout: 8 }),
];

/**
 * Along the hall's south side to its east aisle and north up it on the wet tiles (no sharp turns: a slip), into the steam by
 * the drain, to the channel's head; then down the drain slide under the grate and the wall into the sump: drain_channel.
 */
export const hallToSteam = (): Step[] => [goto([8.6, 6.1], { tol: 0.15, timeout: 10 }), goto([SLIDE_HEAD[0], 7.2], { tol: 0.15, timeout: 10 }), goto([SLIDE_HEAD[0], 9.3], { tol: 0.1, timeout: 14 })];
export const steamToSlide = (): Step[] => [
  goto(SLIDE_HEAD, { tol: 0.06, timeout: 8 }),
  face({ yaw: PI / 2 }),
  sneak(false),
  retry([goto([CHANNEL.x0 + 0.5, CHANNEL.z], { tol: 0.1, timeout: 8, until: (w) => mode(w) === 'slide' || inSump(w) }), waitUntil('down in the sump', inSump, { timeout: 8 })], inSump, { tries: 3 }),
];
export const hallToSlide = (): Step[] => [...hallToSteam(), ...steamToSlide()];

/** In the sump from the slide's foot to the outflow pipe (drain_channel). */
export const DRAIN: P = at('drain_channel');
/** `until` (P7-180): ends both legs early (the drain's 0.5 m radius ends M26's step and its outro takes Haru). */
export const sumpToDrain = (until?: (w: World) => boolean): Step[] => [goto([Math.min(DRAIN[0] - 0.1, CHANNEL_X1 + 0.4), CHANNEL.z], { tol: 0.1, timeout: 6, ...(until ? { until } : {}) }), goto(DRAIN, { tol: 0.1, timeout: 6, ...(until ? { until } : {}) })];

/** The latest event time in the log (a mark: the log is a ring, never mark by its length). */
const lastT = (w: World): number => w.events().at(-1)?.t ?? -Infinity;
/** Mori's page came free (whole or torn) since `mark`. */
export const pageOut = (w: World, mark = -Infinity): boolean => w.events().some((e) => e.t > mark && e.type === 'gnaw:done' && (e.data as { id?: string } | undefined)?.id === 'mori_page');
/** The page's gnaw progress at its last pulse (0 before any). */
export const pageProgress = (w: World): number => {
  const ev = w.events();
  for (let i = ev.length - 1; i >= 0; i--) {
    const e = ev[i];
    if (e?.type === 'gnaw:progress' && (e.data as { id?: string } | undefined)?.id === 'mori_page') return (e.data as { progress?: number }).progress ?? 0;
  }
  return 0;
};

/**
 * One careful bite: gnaw held until the next noise pulse of the page (0.45 s of teeth: its tear meter reads at most a
 * quarter) or the page is out, then let go for `rest` s while the meter cools (0.6 a second): it never fills.
 */
const bite = (rest: number): Step[] => {
  let mark: number | null = null;
  const pulsed = (w: World): boolean => {
    mark ??= lastT(w);
    const m = mark;
    return w.events().some((e) => e.t > m && (e.type === 'gnaw:progress' || e.type === 'gnaw:done') && (e.data as { id?: string } | undefined)?.id === 'mori_page');
  };
  return [hold('gnaw', { until: pulsed, timeout: 3 }), wait(rest)];
};

/** Slow gnaw by taps until Mori's page is out whole (`n` bites at most), the shot `shotAt` once it is half out. */
export const tapGnaw = (o: { n?: number; rest?: number; shotAt?: { progress: number; name: string } } = {}): Step[] => {
  const steps: Step[] = [];
  let mark: number | null = null;
  const out = (w: World): boolean => {
    mark ??= lastT(w) - 1e-6;
    return pageOut(w, mark);
  };
  let shotDone = false;
  for (let i = 0; i < (o.n ?? 16); i++) {
    steps.push(when((w) => !out(w), bite(o.rest ?? 0.6)));
    if (o.shotAt) {
      const s = o.shotAt;
      steps.push(
        when(
          (w) => !shotDone && !out(w) && pageProgress(w) >= s.progress,
          [
            waitUntil('a beat after the bite', () => {
              shotDone = true;
              return true;
            }),
            shot(s.name),
          ],
        ),
      );
    }
  }
  steps.push(waitUntil("Mori's page out", out, { timeout: 4 }));
  return steps;
};
