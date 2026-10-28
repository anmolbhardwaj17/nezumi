#!/usr/bin/env node
// P4-074 speaker audit report: for every playable mission (M01 to M30 built so far), who speaks in its dialogue file, how
// many lines are said in person and how many are off screen by design (and why), how each in-person speaker is there (the
// file's `cast` note), and the runtime evidence from `verify --mission` reports (every played line's speaker check:
// near with the farthest distance, or absent).
//
//   node harness/bin/speakeraudit.mjs [report.json ...] [--out docs/speaker_audit.md]
//
// With no report given it reads harness/reports/latest.json. Pass reports oldest first: a mission's last run is the evidence. Exit code 1 when a line in person has no cast note or a report
// shows an absent speaker.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const out = outAt >= 0 ? args[outAt + 1] : path.join(ROOT, 'docs/speaker_audit.md');
const reports = args.filter((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1));
if (reports.length === 0) reports.push(path.join(ROOT, 'harness/reports/latest.json'));

const DEFS = path.join(ROOT, 'src/missions/defs');
const playable = fs.readdirSync(DEFS).map((f) => /^(M\d\d)\.ts$/.exec(f)?.[1]).filter(Boolean).sort();
const playAs = (m) => {
  const src = fs.readFileSync(path.join(DEFS, `${m}.ts`), 'utf8');
  const hit = /playAs:\s*'([a-z_]+)'/.exec(src);
  return ['haru', ...(hit ? [hit[1]] : [])];
};
const key = (s) => (/^pup\d*$/.test(s) ? 'pup' : s);

// Runtime evidence: mission -> speaker -> {near, maxDist, absent: [line ids]}.
const evidence = {};
const ran = new Set();
for (const r of reports) {
  let j;
  try {
    j = JSON.parse(fs.readFileSync(r, 'utf8'));
  } catch {
    console.error(`skip ${r}: not a report`);
    continue;
  }
  for (const [m, res] of Object.entries(j.missions ?? {})) {
    if (!Array.isArray(res.speakers)) continue;
    // A later report of the same mission replaces an earlier one (pass reports oldest first).
    evidence[m] = {};
    ran.add(m);
    for (const c of res.speakers) {
      if (c.verdict !== 'near' && c.verdict !== 'absent') continue;
      const e = ((evidence[m] ??= {})[key(c.speaker)] ??= { near: 0, maxDist: 0, absent: [] });
      if (c.verdict === 'near') {
        e.near++;
        e.maxDist = Math.max(e.maxDist, c.dist ?? 0);
      } else e.absent.push(c.line ?? c.dialogue);
    }
  }
}

const rows = [];
const problems = [];
for (const m of playable) {
  const file = JSON.parse(fs.readFileSync(path.join(ROOT, `src/data/dialogue/${m}.json`), 'utf8'));
  const players = playAs(m);
  const cast = file.cast ?? {};
  const per = new Map();
  const lines = [...Object.values(file.dialogues ?? {}).flatMap((d) => d.lines ?? []), ...(file.barks ?? [])];
  for (const l of lines) {
    const who = key(l.speaker);
    if (players.includes(who)) continue;
    const row = per.get(who) ?? { inPerson: 0, off: {} };
    per.set(who, row);
    if (l.offscreen) row.off[l.offscreen] = (row.off[l.offscreen] ?? 0) + 1;
    else row.inPerson++;
  }
  for (const [who, r] of [...per.entries()].sort()) {
    const ev = evidence[m]?.[who];
    const how = cast[who] ?? null;
    let present;
    if (r.inPerson === 0) present = 'n/a (off screen only)';
    else if (!how) present = 'NO: no cast note';
    else if (ev?.absent.length) present = `NO: absent for ${ev.absent.join(', ')}`;
    else present = 'yes';
    if (present.startsWith('NO')) problems.push(`${m} ${who}: ${present}`);
    const run = !ran.has(m) ? 'not run' : ev ? `${ev.near} near (farthest ${ev.maxDist.toFixed(1)} m)${ev.absent.length ? `, ${ev.absent.length} absent` : ''}` : 'no in-person line played';
    const off = Object.entries(r.off).map(([k, n]) => `${k} ${n}`).join(', ') || '-';
    rows.push(`| ${m} | ${who} | ${r.inPerson} | ${off} | ${how ?? '-'} | ${run} | ${present} |`);
  }
}

const md = `# Speaker audit (P4-074)

Every line said in the world needs its speaker there when it plays. A line is either the player's, said in person (the speaker
stands near: \`MissionRuntime.onSpeaker\` checks every played line in \`verify --mission\`; 8 m for a rat, 12 m for a human, cat
or crow), or off screen by design (\`offscreen\` on the line: \`handler\` Ginko guiding on the job, \`radio\` Denki's radio,
\`narrator\` old Tetsu telling a flashback, \`unseen\` heard behind a wall, door or grate; STORY.md "Who is there when a line
is said"). An in-person line of a brief the rat may walk out of carries \`away\` (P4-086, M02, M04, M07): checked in person while
the speaker is near, the handler's voice once the rat has left.

Made by \`node harness/bin/speakeraudit.mjs\` from the dialogue files and the runs: ${reports.map((r) => path.relative(ROOT, r)).join(', ')}.
The static half is enforced by \`src/missions/audit/speakerAudit.test.ts\`.

## Gaps found and how they were fixed (2026-10-28)

| Mission | Gap | Fix |
|---|---|---|
| M07 | Ginko's brief in the den, and the end talk (Miso, Ginko, Kobu) at the nest with Miso and Ginko absent | Ginko by the kitchen pipe for the brief; Miso and Ginko wait at Haru's nest (\`MissionDef.cast\`); the end is now the homecoming scene \`M07_home\` (Miso hugs Kobu, Ginko has the last word) |
| M01 | Ginko's end talk ("Finally. You are slow, but you are quiet.") with no Ginko | Ginko waits by the hatch for the last beat and the end talk (cast) |
| M02 | Ginko's brief in the den, Obaa Miso's end talk at the pantry with no Miso | Ginko by the pipe for the brief, Miso by her pantry for the end (cast) |
| M04 | Ginko's "Sit. Listen." brief, and Ginko and Tetsu's end talk at the noren, with neither there | Ginko by the hatch for the brief; Ginko and Tetsu wait at the ramen noren (cast) |
| M16 | Kobu's "Are they safe?" and Ginko's "Otsukare" at the nest with neither there | Kobu and Ginko wait at Haru's nest (cast) |
| M18 | Denki's hand over at his vent and his calls on the alley course with no Denki in the alley | Denki on the vent's sill for the alley part (cast); his fall, retry and idle lines are skipped on the roof before he is at the hatch |
| M27 | Denki's firecracker hand over at the vent with no Denki | Denki at the vent behind the window unit (cast); Ginko's lines there are on his radio |
| M23 | Denki's lines with no Denki | Marked \`radio\` (M23 is the radio check) |
| M24, M28 | Old Tetsu speaking over the flashback with no Tetsu | Marked \`narrator\` (the broth scene still casts him) |
| M17, M28, M01, M22 | The izakaya cook and the drinker, the kitten under the grate, Miso's sleep talk, Karasu's caw over the roofs | Marked \`unseen\` |
| All | Ginko's guiding lines on the job | Marked \`handler\` |

## Every speaker, every mission

| Mission | Speaker | In person | Off screen by design | How they are there | Runtime evidence | Present |
|---|---|---|---|---|---|---|
${rows.join('\n')}
${problems.length ? `\n## Problems\n\n${problems.map((p) => `- ${p}`).join('\n')}\n` : ''}`;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, md);
console.log(`speaker audit: ${rows.length} rows, ${problems.length} problems, ${ran.size} missions with runtime evidence -> ${path.relative(ROOT, out)}`);
for (const p of problems) console.log(`  ${p}`);
process.exit(problems.length ? 1 : 0);
