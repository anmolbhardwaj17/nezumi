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

const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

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
];

export const BAD_SNIPPETS = [
  "d.respawn('start')",
  "D.region('cameraPlace', { feet })",
  "player.pos = [0, 0, 0]",
  "mesh.position.set(1, 2, 3)",
  "d.mission('complete')",
  "region.travel('x')",
];

describe('autopilot anti-cheat guard', () => {
  it('catches the things it is meant to forbid', () => {
    for (const bad of BAD_SNIPPETS) expect(FORBIDDEN.some(([re]) => re.test(strip(bad))), bad).toBe(true);
    expect(FORBIDDEN.some(([re]) => re.test(strip("d.input('move', [0, 1]); // respawn is forbidden")))).toBe(false);
  });
  const list = DIRS.flatMap(files);
  it('finds the autopilot and solution sources', () => {
    expect(list.some((f) => f.endsWith('runner.ts'))).toBe(true);
    expect(list.some((f) => f.endsWith('TEST.solution.ts'))).toBe(true);
  });
  for (const file of list) {
    it(`${file.slice(ROOT.length + 1)} has no teleports, respawns or state writes`, () => {
      const src = strip(readFileSync(file, 'utf8'));
      const hits = FORBIDDEN.filter(([re]) => re.test(src)).map(([, why]) => why);
      expect(hits).toEqual([]);
    });
  }
  it('only reads the region and mission command channels it whitelists', () => {
    const src = strip(readFileSync(join(DIRS[0] as string, 'index.ts'), 'utf8'));
    expect(src).toContain("new Set(['anchorPos', 'cameraYaw'])");
  });
});
