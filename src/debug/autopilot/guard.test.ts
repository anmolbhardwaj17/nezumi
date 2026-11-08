import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Anti-cheat guard (VERIFY.md): the autopilot and the solution scripts may only press input actions and read state.
 * This greps their sources (comments stripped) for anything that moves, places or edits the game directly.
 */
const ROOT = join(__dirname, '..', '..');
const DIRS = [join(ROOT, 'debug', 'autopilot'), join(ROOT, 'missions', 'solutions')];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) out.push(p);
  }
  return out;
}

/**
 * Removes comments but keeps string contents, so a `//` inside a string (a URL, "//") cannot hide the rest of the line
 * and a forbidden word inside a string is still seen. Handles '...', "..." and `...` with escapes (template `${}` bodies
 * are kept as text, which is the safe direction for a guard).
 */
export function strip(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i] as string;
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      out += c;
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\') {
          out += src[i] as string;
          i++;
        }
        if (i < src.length) out += src[i] as string;
        i++;
      }
      if (i < src.length) out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const FORBIDDEN: Array<[RegExp, string]> = [
  [/respawn/i, 'debug.respawn puts the player on an anchor'],
  [/cameraPlace|cameraAim|cameraShot|setCamera|manualCamera/, 'camera placement or aiming'],
  [/teleport/i, 'teleport'],
  [/setFeet|driveTo|\.place\s*\(|setTranslation|translation\s*=|\.setPos/, 'direct writes to player or physics state'],
  [/\.position\b|\.pos\s*=(?!=)|\.pos\[\d\]\s*=(?!=)/, 'position writes'],
  [/forcedState|playerState|playerTuning|playerCosmetics/, 'player state or tuning edits'],
  [/mission\(\s*['"`](?!state['"`])/, 'mission commands other than state (complete, fail, restart, skipDialogue ...)'],
  [/forceComplete|skipDialogue/, 'skipping objectives or dialogue'],
  [/loadRegion|\.travel\b|regions\.|world\./, 'loading or traveling regions directly'],
  [/\bsetTime\b|setWeather/, 'changing the environment'],
  // A region command must be a plain literal from the whitelist, never built from pieces ('camera' + 'Place'), a template or a variable.
  // The only UI command the bot may call is the read only cooking state (P2-016): never cookingDemo, den, setting ...
  [/\.ui\s*\(\s*(?!['"`]cooking['"`]\s*\))/, 'ui command other than the read only cooking state'],
  [/\.region\s*\(\s*(?!['"`](?:anchorPos|cameraYaw|aiState|moveMetrics|catAnatomy)['"`]\s*[,)]|['"`](?:escort|rivals|pupLine|prisoners|gadget|swing|crows|gusts|kitten|shiro|tail|crowd|rafts|camp|kobanStaff|ally|marketCat|boss|gasCycle|shiroFight|tailHold|kurosawa)['"`]\s*\)|['"`]cctv['"`]\s*,\s*\{\s*id\s*\}\s*\)|\))/, 'region command that is not a whitelisted literal (anchorPos, cameraYaw, aiState, moveMetrics, escort, rivals or pupLine without arguments, cctv with only { id })'],
];

/** The one place that forwards a variable command: it checks the whitelist itself (asserted below). */
const REGION_FORWARDER = join('debug', 'autopilot', 'index.ts');

export const BAD_SNIPPETS = [
  "d.respawn('start')",
  "D.region('cameraPlace', { feet })",
  "player.pos = [0, 0, 0]",
  "mesh.position.set(1, 2, 3)",
  "d.mission('complete')",
  "region.travel('x')",
  // A '//' inside a string must not hide what follows it on the same line.
  "const u = 'http://x'; d.respawn('start')",
  'const u = "//"; d.respawn("start")',
  'const u = `//${1}`; d.respawn(`start`)',
  // Region command names built from pieces or variables.
  "D.region('camera' + 'Place', {})",
  "D.region(`camera${'Place'}`, {})",
  "D.region(['camera', 'Place'].join(''), {})",
  "D.region(cmdName, {})",
  "d.ui('cookingDemo', { dish })",
  "d.ui(`cooking${'Demo'}`)",
];

describe('autopilot anti-cheat guard', () => {
  it('catches the things it is meant to forbid', () => {
    for (const bad of BAD_SNIPPETS) expect(FORBIDDEN.some(([re]) => re.test(strip(bad))), bad).toBe(true);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.input('move', [0, 1]); // respawn is forbidden")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("/* respawn */ d.input('move', [0, 1]) // teleport")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('cameraYaw'); d.region('anchorPos', { name }); d.region('aiState', { id }); w.region()")))).toBe(false);
    // The movement probe is read only, so it is allowed; the debug sim hold next to it is not.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('moveMetrics', { start: true }); d.region('moveMetrics', { stop: true })")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('simHold', { at: 1 })")))).toBe(true);
    // Other region commands stay forbidden, the AI ones too: nothing may spawn, move or edit a guard.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('aiSpawn', {})")))).toBe(true);
    // P6-062: the cat anatomy probe poses its own model: read only with any argument.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('catAnatomy', { look: 'shiro' })")))).toBe(false);
    // P2-030: the escort's snapshot is read only without arguments; any op (spawn, free) is a write.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('escort')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('escort', { op: 'free' })")))).toBe(true);
    // P4-006: the crows' snapshot is read only without arguments; any op (stage, reset, spawn) is a write.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('crows')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('crows', { op: 'stage', mode: 'dive' })")))).toBe(true);
    // P4-028: the white cat's hunt snapshot is read only without arguments; an op (hunt, plan, pose) stages him.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('shiro')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('shiro', { op: 'hunt' })")))).toBe(true);
    // P4-031: the tail meter and the pedestrians are read only without arguments; a reset or a crowd op stages them.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('tail'); d.region('crowd')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('tail', { op: 'reset' })")))).toBe(true);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('crowd', { op: 'spawn', count: 4 })")))).toBe(true);
    // P5-010: the rafts and the camp are read only without arguments; staging a raft or the camp is not.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('rafts'); d.region('camp')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('rafts', { op: 'stage', id: 'ferry', s: 0 })")))).toBe(true);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('camp', { op: 'flicker', id: 'sentry_a', to: 'gap' })")))).toBe(true);
    // P4-027: the gusts' state is read only without arguments; a clock or a seek moves the region clock.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('gusts')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('gusts', { seek: 'quiet' })")))).toBe(true);
    // P3-014: the rivals' snapshot is read only without arguments; any op (spawn, windup, remove) is a write.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('rivals')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('rivals', { op: 'windup', id: 'a' })")))).toBe(true);
    // P3-031: the pups' snapshot is read only without arguments; any op (spawn, gas, grab, remove) is a write.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('pupLine')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('pupLine', { op: 'gas', id: 'pup1' })")))).toBe(true);
    // P3-030: the cameras' snapshot is read only with just the id; a staging argument (cut it, set its sweep) is a write.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('cctv', { id })")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('cctv', { id, off: true })")))).toBe(true);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('cctv', { sweepT: 2 })")))).toBe(true);
    expect(strip("const a = 'x//y'; // gone")).toBe("const a = 'x//y'; ");
    expect(FORBIDDEN.some(([re]) => re.test(strip("cooking: () => d.ui('cooking')")))).toBe(false);
    // P6-034: Shiro's fight, the tail hold and the roof's hazards are read only without arguments; their ops stage them.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('shiroFight'); d.region('tailHold'); d.region('kurosawa')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('tailHold', { op: 'stage', needle: 0.5 })")))).toBe(true);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('kurosawa', { op: 'bolts', k: [1, 1, 1] })")))).toBe(true);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('shiroBoss', { op: 'pose' })")))).toBe(true);
    // P3-034: the Thread-Line's state (the aim, the line held) and the swing are read only without arguments; staging the save's
    // gadgets or hanging the rat on a cord is a write.
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('gadget'); d.region('swing')")))).toBe(false);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('gadget', { owned: ['thread_line'] })")))).toBe(true);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.region('swing', { cord: 'c', theta: 30 })")))).toBe(true);
  });
  const list = DIRS.flatMap(files);
  it('finds the autopilot and solution sources', () => {
    expect(list.some((f) => f.endsWith('runner.ts'))).toBe(true);
    expect(list.some((f) => f.endsWith('TEST.solution.ts'))).toBe(true);
  });
  for (const file of list) {
    it(`${file.slice(ROOT.length + 1)} has no teleports, respawns or state writes`, () => {
      const src = strip(readFileSync(file, 'utf8'));
      const hits = FORBIDDEN.filter(([re, why]) => !(file.endsWith(REGION_FORWARDER) && why.startsWith('region command')) && re.test(src)).map(([, why]) => why);
      expect(hits).toEqual([]);
    });
  }
  it('only reads the region and mission command channels it whitelists', () => {
    const src = strip(readFileSync(join(DIRS[0] as string, 'index.ts'), 'utf8'));
    expect(src).toContain("new Set(['anchorPos', 'cameraYaw', 'aiState', 'moveMetrics', 'escort', 'rivals', 'cctv', 'pupLine', 'prisoners', 'gadget', 'swing', 'crows', 'slide', 'gusts', 'kitten', 'shiro', 'tail', 'crowd', 'rafts', 'camp', 'kobanStaff', 'ally', 'marketCat', 'boss', 'gasCycle', 'catAnatomy', 'shiroFight', 'tailHold', 'kurosawa'])");
  });
});
