import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from './lib.mjs';
import { closeMatches, unknownNames, checkVerifyArgs, checkFlakeArgs, VERIFY_BOOLEANS, FLAKE_BOOLEANS, scenarioNames, missionIds } from './cliguard.mjs';

const BIN = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(BIN, '..', '..');
const SCEN = ['move_seq_camera_jump', 'move_seq_sprint', 'test_street_day', 'test_street_night_rain', 'rat_face'];
const MIS = ['CUT', 'M01', 'M02', 'M20', 'TEST'];
const v = (argv) => checkVerifyArgs(parseArgs(argv, { booleans: VERIFY_BOOLEANS }), { scenarios: SCEN, missions: MIS });
const f = (argv) => checkFlakeArgs(parseArgs(argv, { booleans: FLAKE_BOOLEANS }), { scenarios: SCEN, missions: MIS });

describe('verify and flakecheck name checks (P5-089)', () => {
  it('finds close matches by containment, case and small typos', () => {
    expect(closeMatches('camera_jump', SCEN)[0]).toBe('move_seq_camera_jump');
    expect(closeMatches('m20', MIS)[0]).toBe('M20');
    expect(closeMatches('rat_fcae', SCEN)).toContain('rat_face');
    expect(closeMatches('zzzzzzzzzz', SCEN)).toEqual([]);
  });
  it('matches prefixes and names exactly', () => {
    expect(unknownNames(['test_street*', 'rat_face'], SCEN)).toEqual([]);
    expect(unknownNames(['camera_jump', 'nope*'], SCEN).map((u) => u.name)).toEqual(['camera_jump', 'nope*']);
  });
  it('lets good runs through', () => {
    expect(v([]).exit).toBeNull();
    expect(v(['--quick']).exit).toBeNull();
    expect(v(['--only', 'move_seq_camera_jump,test_street*', '--no-build', '--jobs', '2']).exit).toBeNull();
    expect(v(['--mission', 'M01,M20', '--no-build', '--no-checks', '--report', 'x.json']).exit).toBeNull();
    expect(v(['--all', '--dry']).exit).toBeNull();
  });
  it('refuses an unknown --only name and names the close match', () => {
    const r = v(['--only', 'camera_jump']);
    expect(r.exit).toBe(2);
    expect(r.text).toContain('unknown scenario "camera_jump"; close matches: move_seq_camera_jump');
    expect(v(['--only', 'move_seq_sprint,nope*']).text).toContain('"nope*"');
  });
  it('refuses a space separated mission list and says to use commas', () => {
    const r = v(['--mission', 'M01', 'M20']);
    expect(r.exit).toBe(2);
    expect(r.text).toContain('use --mission M01,M20');
    expect(v(['--only', 'rat_face', 'move_seq_sprint']).text).toContain('use --only rat_face,move_seq_sprint');
    expect(v(['--no-build', 'rat_face']).text).toContain('unknown word: rat_face');
  });
  it('refuses an unknown mission, an empty list and an unknown flag', () => {
    expect(v(['--mission', 'M99']).text).toContain('unknown mission "M99"');
    expect(v(['--mission', 'm20']).text).toContain('close matches: M20');
    expect(v(['--mission']).exit).toBe(2);
    expect(v(['--only=']).exit).toBe(2);
    expect(v(['--quikc']).text).toContain('close matches: --quick');
  });
  it('flakecheck refuses unknown scenarios, missions, load-set names and flags; space or comma lists both work', () => {
    expect(f(['move_seq_sprint', 'M01,rat_face', '--runs', '5', '--no-build']).exit).toBeNull();
    expect(f(['M01', '--no-build', 'rat_face']).exit).toBeNull();
    const r = f(['camera_jump', 'M99']);
    expect(r.exit).toBe(2);
    expect(r.text).toContain('move_seq_camera_jump');
    expect(r.text).toContain('unknown mission "M99"');
    expect(f(['rat_face', '--load-set', 'rat_face,nope']).text).toContain('--load-set: unknown scenario "nope"');
    expect(f(['rat_face', '--rnus', '5']).text).toContain('--runs');
  });
  it('reads the real scenario and mission lists', () => {
    expect(scenarioNames(ROOT)).toContain('move_seq_camera_jump');
    expect(missionIds(ROOT)).toEqual(expect.arrayContaining(['M01', 'TEST', 'CUT']));
  });
  it('verify.mjs and flakecheck.mjs exit 2 before building', () => {
    const run = (tool, a) => spawnSync(process.execPath, [path.join(BIN, tool), ...a], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    for (const [tool, a, want] of [
      ['verify.mjs', ['--only', 'camera_jump'], 'move_seq_camera_jump'],
      ['verify.mjs', ['--mission', 'M01', 'M20'], 'use --mission M01,M20'],
      ['flakecheck.mjs', ['camera_jump', '--runs', '5'], 'move_seq_camera_jump'],
    ]) {
      const r = run(tool, a);
      expect(r.status, `${tool} ${a.join(' ')}`).toBe(2);
      expect(r.stdout).toContain(want);
      expect(r.stdout).toContain('nothing run');
      expect(r.stdout).not.toContain('built in');
    }
  });
});
