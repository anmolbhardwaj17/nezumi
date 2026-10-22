import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STATIONS, STATION_GROUPS } from '../world/regions/move_course/layout';

/**
 * harness/verify/move_targets.json must have a row for every target line of TECH.md "Movement feel" (the first cell of
 * every table row, plus the soft landing rule written under the landings table). The list below is the contract; the
 * test also parses TECH.md so a new or renamed target line fails here until the targets file has it.
 */
const TECH_LINES = [
  // Run and momentum
  'Sneak speed', 'Walk (trot) top speed', 'Sprint (gallop) top speed', 'Time to 90% of top speed from standstill', 'Stop from sprint on release',
  '180 degree reverse at sprint', 'Carry', 'Speed effect', 'Stamina',
  // Jump
  'Tap jump (button held 0.08 s or less) apex', 'Full jump (held 0.25 s or more) apex', 'Partial hold', 'Double jump', 'Highest reach from flat floor',
  'Double jump restored by', 'Coyote time', 'Jump buffer', 'Air control', 'Air top speed', 'Long jump', 'Terminal fall speed',
  // Landings and falls
  'under 0.6 m', '0.6 to 2.5 m, horizontal speed 0.6 m/s or more', '0.6 to 2.5 m, slower', '2.5 to 6.0 m', 'over 6.0 m, or a kill volume', 'Sneak held on landing',
  // Traversal
  'Ledge grab', 'Pull up', 'Wall kick', 'Chimney', 'Balance line', 'Pole climb', 'Towel and wall climb', 'Cord swing', 'Slide', 'Spring launcher', 'Thread-Line',
  // P4-004 (Chapter 3 surfaces), P4-012 swimming
  'Wet tiles', 'Swimming',
  // Combat (P3-013)
  'Dodge roll', 'Bite', 'Lunge',
  // Camera
  'Lookahead', 'Auto follow', 'Vertical deadzone', 'Framing', 'Fast run pull back', 'Collision',
  // Stealth balance
  'Landing noise radius on tile (loud 1.0)', 'Footsteps scale with speed', 'Other move noises (times surface where it touches one)', 'Human gaze band', 'Guards look up', 'Look up check',
];

/**
 * The target lines of TECH.md "Movement presets" (P2-101): the first cells of its tables (Momentum and stopping, Turning,
 * Body weight, Air, Camera weight). Every one has preset rows (w_ Weighty, b_ Balanced, s_ Snappy) in move_targets.json.
 */
const PRESET_LINES = [
  // Momentum and stopping
  'Time to 90% of walk speed from standstill', 'Time to 90% of sprint speed from standstill', 'Time to 90% of sprint speed from a walk',
  'Speed 0.10 s after a walk start', 'Stop from walk on release', 'Stop from sprint on release (skid)', 'Stop from sneak on release',
  // Turning
  'Turn rate standing (in place)', 'Steps in a standing 180 degree turn', 'Turn rate at walk', 'Turn rate at sprint', 'Sprint turn radius',
  '180 degree reversal at sprint (skid-turn)', '180 degree reversal at walk (pivot)', 'No instant flip',
  // Body weight
  'Bank into turns', 'Bank lag through the spine', 'Lean on speed changes', 'Run gather', 'Jump gather', 'Landing recovery (normal landings)',
  'Tail and ear follow-through', 'Next-frame response',
  // Air
  'Air control by preset',
  // Camera weight
  'Camera lag', 'FOV at speed', 'Camera shake',
];
const PRESETS = ['all', 'weighty', 'balanced', 'snappy'] as const;
const PREFIX: Record<string, string> = { w_: 'weighty', b_: 'balanced', s_: 'snappy' };

interface Row {
  id: string;
  preset: (typeof PRESETS)[number];
  replaced_by?: string[];
  enforce_by?: string | null;
  section: string;
  line: string;
  target: string;
  station: string;
  measure: string | null;
  unit?: string;
  range?: [number, number] | null;
  expect?: unknown;
  enforced: boolean;
}

const ROOT = join(__dirname, '..', '..');
const targets = JSON.parse(readFileSync(join(ROOT, 'harness', 'verify', 'move_targets.json'), 'utf8')) as { rows: Row[] };
const tech = readFileSync(join(ROOT, 'harness', 'design', 'TECH.md'), 'utf8');

/** First cells of the tables under a TECH.md level 2 heading (up to the next level 2 heading), headers skipped. */
function techTableLines(heading = '## Movement feel'): string[] {
  const start = tech.indexOf(heading);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const end = tech.indexOf('\n## ', start + 5);
  const out: string[] = [];
  for (const raw of tech.slice(start, end).split('\n')) {
    const m = /^\|\s*([^|]+?)\s*\|/.exec(raw);
    if (!m) continue;
    const cell = (m[1] as string).trim();
    if (/^-+$/.test(cell) || ['Item', 'Fall height', 'Move'].includes(cell)) continue;
    out.push(cell);
  }
  return out;
}

describe('move_targets.json', () => {
  it('has one or more rows for every TECH.md target line, and nothing else', () => {
    expect(TECH_LINES).toHaveLength(55);
    const feel = targets.rows.filter((r) => !/^[wbs]_/.test(r.id));
    const lines = new Set(feel.map((r) => r.line));
    for (const l of TECH_LINES) expect(lines.has(l), l).toBe(true);
    for (const r of feel) expect(TECH_LINES, `${r.id} line "${r.line}"`).toContain(r.line);
    expect(feel).toHaveLength(200); // P4-012 eleven swim rows (speed, sprint, drain, sprint drain, climb out at 0.12, not at 0.2, no jump, stroke noise, current, tired speed, pip time), P4-004 ten wet tile rows (walk, sprint and sneak stop, the slip time and splash, no slip walking and sneaking, the turn slip, the landing slide, the step noise), P2-064 eighteen slide and launcher rows in place of its two pending ones (slide time to 2.5, cap, brake, lean, rail lean, rail, jump keep, double jump, run out, run out safe; launcher apex, throw, landing fires, counter, double jump; slide and launcher noise, slide noise pace), P3-013 twelve combat rows (dodge distance, time, invulnerable, stamina; bite hit; lunge window, reach, stamina, hit, gallop, miss recovery; dodge noise), P3-017 nine Thread-Line rows (locked, prompt, fire time, line length, swing land, zip speed and hang, hook creak and zip whirr noise), P2-063 five cord rows (decay, climb speed, grab, double jump, creak noise), P3-002 wall_kick_single and noise_wall_kick, P2-057 gap_100_cleared, P2-058 knockout_restart, P2-059 twelve cam_follow_* rows and two jump horizon rows, P2-127 tail_fall_angle, P2-109 shimmy_speed, P2-061 ten balance rows (attempt 2: balance_sprint_tail_pitch), P2-062 twelve climb rows, P2-065 ten stealth rows (roll and hard landing noise, skid stop and turn, climb radius and pace, squeak, look up meter, time and head pitch)
    // P2-101 merged the 151 preset rows (TECH.md "Movement presets") into rows.
    expect(targets.rows).toHaveLength(351);
  });

  it('has preset rows for every TECH.md "Movement presets" line, for every preset, and nothing else', () => {
    expect(PRESET_LINES).toHaveLength(27);
    const fromDoc = techTableLines('## Movement presets');
    expect(fromDoc).toEqual(PRESET_LINES);
    const preset = targets.rows.filter((r) => /^[wbs]_/.test(r.id));
    for (const r of preset) expect(PRESET_LINES, `${r.id} line "${r.line}"`).toContain(r.line);
    for (const l of PRESET_LINES) {
      const at = preset.filter((r) => r.line === l);
      for (const p of ['weighty', 'balanced']) expect(at.some((r) => r.preset === p), `${l}: no ${p} row`).toBe(true);
      // Snappy keeps the old 2026-10-08 row where one exists (replaced_by names its preset rows), else it has an s_ row.
      const old = targets.rows.some((r) => !/^[wbs]_/.test(r.id) && r.preset === 'snappy' && (r.replaced_by ?? []).some((id) => at.some((x) => x.id === id)));
      expect(old || at.some((r) => r.preset === 'snappy'), `${l}: no snappy row`).toBe(true);
    }
  });

  it('every row has a preset field that matches its id', () => {
    for (const r of targets.rows) {
      expect(PRESETS, `${r.id} preset ${String(r.preset)}`).toContain(r.preset);
      const want = PREFIX[r.id.slice(0, 2)];
      if (want) expect(r.preset, r.id).toBe(want);
      // A row of one preset that is not a w_, b_ or s_ row is an old snappy row kept under its replacement.
      else if (r.preset !== 'all') expect(r.preset === 'snappy' && Array.isArray(r.replaced_by), `${r.id} preset ${r.preset}`).toBe(true);
      // Balanced and Snappy rows are reported, never enforced (TECH.md "Movement presets").
      if (r.preset === 'balanced' || r.id.startsWith('s_')) expect(r.enforced, r.id).toBe(false);
    }
    for (const r of targets.rows) for (const id of r.replaced_by ?? []) expect(targets.rows.some((x) => x.id === id), `${r.id} replaced_by ${id}`).toBe(true);
  });

  it('matches the target tables in TECH.md', () => {
    const fromDoc = techTableLines();
    for (const l of fromDoc) expect(TECH_LINES, `TECH.md line "${l}" missing from the test list`).toContain(l);
    expect(tech).toContain('Sneak held on landing');
    expect(fromDoc.length + 1).toBe(TECH_LINES.length);
  });

  it('rows are well formed; an enforced row must be measurable', () => {
    const ids = targets.rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const stations = new Set([...STATIONS.map((s) => s.id), ...Object.keys(STATION_GROUPS)]);
    for (const r of targets.rows) {
      // P2-049 ships every row with enforced false; the movement tasks switch on the rows they deliver.
      expect(typeof r.enforced, r.id).toBe('boolean');
      if (r.enforced) expect(r.measure, `${r.id} is enforced but has no measure key`).not.toBeNull();
      expect(stations.has(r.station), `${r.id} station ${r.station}`).toBe(true);
      expect(r.range !== undefined || r.expect !== undefined || r.measure === null, `${r.id} has no range or expect`).toBe(true);
      if (r.range) {
        expect(r.range).toHaveLength(2);
        expect(r.range[0] <= r.range[1], r.id).toBe(true);
      }
    }
  });
});
