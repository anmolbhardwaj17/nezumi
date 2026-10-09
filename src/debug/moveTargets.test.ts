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
  'Ledge grab', 'Pull up', 'Wall kick', 'Chimney', 'Balance line', 'Pole climb', 'Towel and wall climb', 'Cord swing', 'Slide', 'Spring launcher',
  // Camera
  'Lookahead', 'Auto follow', 'Vertical deadzone', 'Framing', 'Fast run pull back', 'Collision',
  // Stealth balance
  'Landing noise radius on tile (loud 1.0)', 'Footsteps scale with speed', 'Other move noises (times surface where it touches one)', 'Human gaze band', 'Guards look up', 'Look up check',
];

interface Row {
  id: string;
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

/** First cells of the tables under TECH.md "## Movement feel" (up to the next level 2 heading), headers skipped. */
function techTableLines(): string[] {
  const start = tech.indexOf('## Movement feel');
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
    expect(TECH_LINES).toHaveLength(49);
    const lines = new Set(targets.rows.map((r) => r.line));
    for (const l of TECH_LINES) expect(lines.has(l), l).toBe(true);
    for (const r of targets.rows) expect(TECH_LINES, `${r.id} line "${r.line}"`).toContain(r.line);
    expect(targets.rows).toHaveLength(101); // P2-057 gap_100_cleared, P2-058 knockout_restart, P2-059 twelve cam_follow_* rows and two jump horizon rows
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
