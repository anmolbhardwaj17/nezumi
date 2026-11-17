#!/usr/bin/env node
// ElevenLabs client for the voice casting pilot (P7-307). Text to speech only for now; JOBS is the place to add sound effects
// and music later (same guard, same credit log, same checks).
//
//   node harness/bin/elevenlabs.mjs status                 balance (reads the subscription, no credits)
//   node harness/bin/elevenlabs.mjs voices --gender female --age old [--search x] [--accent x]   search the Voice Library (no credits)
//   node harness/bin/elevenlabs.mjs tts --dry              list every call with characters and the credit estimate
//   node harness/bin/elevenlabs.mjs tts --approved         generate (skips files that already exist; --force redoes them)
//   node harness/bin/elevenlabs.mjs batch --dry [--chapter 1|--missions M01,M02]   P7-350: every voice.json line from the final cast (also `tts --all`); real run needs --approved; see docs/VOICE_RUN.md
//   node harness/bin/elevenlabs.mjs check                  rerun the auto checks on existing files (no credits)
//   node harness/bin/elevenlabs.mjs design --dry           Voice Design (P7-345): list every design call with its credit estimate
//   node harness/bin/elevenlabs.mjs design --approved      make previews per character from harness/data/voice_design.json (--only haru, --force redoes, --max-credits N default 1500)
//   node harness/bin/elevenlabs.mjs library --dry|--approved   Round 3 (P7-349): previews from Voice Library voices for the characters with libraryVoices (Kobu, pups), same flags
//   node harness/bin/elevenlabs.mjs toon --in a.mp3 --out b.mp3 --level light|strong   (or --semitones 3 --tempo 1.15) ffmpeg toon post process
//   node harness/bin/elevenlabs.mjs voice-delete <voice_id>  remove a voice from the account (frees a slot)
//   tts --toon   after each clip, also write a toon copy in <character>/toon/ using that character's toon settings in voice_cast.json
//   options: --plan <file> (default harness/data/voice_pilot.json), --only haru,ginko, --max-credits N (default 6000)
//
// Safety: the key is read from .env only (ELEVENLABS_API_KEY) and every printed or logged string is redacted. Before EVERY call the
// subscription is read and the run stops if fewer than 1000 credits would remain. A quota or limit error ends the run cleanly.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, R, H, readJSON, writeJSON, appendJSONL, nowISO } from './lib.mjs';
import { analyzeFile, haveFfmpeg } from './audiocheck.mjs';
import { designCharacter, libraryCharacter, makeClient, deleteVoice, applyToon, ledgerTotal as ledgerAll, DESIGN_FILE, CAST_FILE } from './elevenlabsDesign.mjs';
import { buildSpeakerMap, buildVoiceJobs, selectJobs, speakerTable, estimateByChapter, fmtDuration, runBatch, MAX_CONCURRENCY, RATE_MEASURED } from './voiceBatch.mjs';
import { makeRealDeps, REPORT_DIR, STATE_FILE, LOG_FILE } from './voiceBatchIo.mjs';
import { parseEnv, redact, buildCalls, buildDesignCall, resolveToon, DEFAULT_TOON, totalCredits, creditsRemaining, guardCall, isQuotaError, isBusyError, CREDIT_FLOOR, settings, parseKeyCap, setKeyCap } from './elevenlabsLib.mjs';

const API = 'https://api.elevenlabs.io';
const PILOT_DIR = R('assets_inbox', 'audio_pilot', 'voices');
const CREDIT_LOG = H('reports', 'elevenlabs', 'credits.jsonl');
const DEFAULT_PLAN = H('data', 'voice_pilot.json');

let KEY = '';
function loadKey() {
  const env = parseEnv(fs.existsSync(R('.env')) ? fs.readFileSync(R('.env'), 'utf8') : '');
  KEY = env.ELEVENLABS_API_KEY || '';
  setKeyCap(parseKeyCap(env));
  if (!KEY) { console.error('No ELEVENLABS_API_KEY in .env.'); process.exit(2); }
}
const say = (s) => console.log(redact(s, KEY));
const fail = (s) => { console.error(redact(s, KEY)); process.exit(1); };

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t.startsWith('--')) {
      const k = t.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) a[k] = true; else { a[k] = next; i++; }
    } else a._.push(t);
  }
  return a;
}

async function api(method, p, { body, headers = {}, raw = false } = {}) {
  const res = await fetch(API + p, { method, headers: { 'xi-api-key': KEY, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return res;
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, ok: res.ok, json, headers: res.headers };
}

const subscription = async () => {
  const r = await api('GET', '/v1/user/subscription');
  if (!r.ok) fail(`Cannot read the subscription (HTTP ${r.status}).`);
  return r.json;
};

// ---------------------------------------------------------------- jobs (add sound effects and music here later)
const JOBS = {
  tts: {
    plan: (plan, args) => buildCalls(plan, args.only ? String(args.only).split(',') : null),
    // one request; returns { audio:Buffer, credits } or { error }
    async run(call, plan) {
      const q = new URLSearchParams({ output_format: plan.outputFormat || 'mp3_44100_128' });
      const body = { text: call.text, model_id: plan.model || 'eleven_v3', voice_settings: plan.voiceSettings };
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await api('POST', `/v1/text-to-speech/${call.voiceId}?${q}`, { body, raw: true });
        if (res.ok) return { audio: Buffer.from(await res.arrayBuffer()), credits: Number(res.headers.get('character-cost')) || call.credits };
        const text = await res.text();
        let json; try { json = JSON.parse(text); } catch { json = text; }
        if (isBusyError(res.status, json) && attempt < 2) { await new Promise((r) => setTimeout(r, 4000)); continue; }
        return { error: { status: res.status, body: json } };
      }
      return { error: { status: 429, body: 'busy' } };
    },
  },
};

// Backstop for the guard: the subscription count can lag behind real use, so the credits this tool logged count too (the larger wins).
const ledgerTotal = ledgerAll;
const withLedger = (sub) => ({ ...sub, character_count: Math.max(Number(sub.character_count) || 0, ledgerTotal()) });

function logCredit(row) { appendJSONL(CREDIT_LOG, { ts: nowISO(), ...row }); }

function mp3Looks(buf) { return buf.length > 1000 && (buf.slice(0, 3).toString() === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)); }

// A library voice that is not yet in the account has to be added once (no credits). Voice slots are limited (3), so a voice added
// by this run is removed again when its character is done.
async function addLibraryVoice(call) {
  if (!call.publicOwnerId) return { ok: false, why: 'no publicOwnerId in the plan' };
  const r = await api('POST', `/v1/voices/add/${call.publicOwnerId}/${call.voiceId}`, { body: { new_name: `nezumi_pilot_${call.voice}`.slice(0, 40) } });
  return { ok: r.ok, why: r.ok ? '' : `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}` };
}

async function cmdTts(args) {
  const plan = readJSON(args.plan ? path.resolve(String(args.plan)) : DEFAULT_PLAN);
  const calls = JOBS.tts.plan(plan, args);
  const maxCredits = args['max-credits'] ? Number(args['max-credits']) : 6000;
  const todo = calls.filter((c) => args.force || !fs.existsSync(R(c.file)));
  const est = totalCredits(todo);

  if (args.dry || !args.approved) {
    say(`DRY RUN (${todo.length} of ${calls.length} calls would run; ${calls.length - todo.length} files already exist)`);
    for (const c of calls) say(`  ${fs.existsSync(R(c.file)) && !args.force ? 'have' : 'call'}  ${c.character.padEnd(6)} ${c.voice.padEnd(14)} ${c.lineKind.padEnd(9)} ${String(c.chars).padStart(3)} chars x${c.rate} = ${String(c.credits).padStart(3)} credits  ${c.file}`);
    say(`Total characters: ${todo.reduce((a, c) => a + c.chars, 0)}. Credit estimate: ${est} (run budget ${maxCredits}, floor ${CREDIT_FLOOR}, key cap ${settings.keyCap}).`);
    try { const s = await subscription(); say(`Balance now: ${creditsRemaining(s)} credits usable of ${s.character_limit} (tier ${s.tier}).`); } catch { /* optional */ }
    if (!args.dry) say('Nothing was generated. A real run needs --approved.');
    return;
  }
  if (est > maxCredits) fail(`The estimate (${est}) is over the run budget (${maxCredits}). Cut candidates or raise --max-credits.`);

  const start = await subscription();
  say(`Balance before: ${creditsRemaining(start)} credits usable (count ${start.character_count} of ${start.character_limit}).`);
  let used = 0; let made = 0; let stopped = '';
  const added = new Map(); // voiceId -> true when this run added it to the account
  const checksFile = path.join(PILOT_DIR, 'checks.json');
  const checks = readJSON(checksFile, {});

  for (let i = 0; i < todo.length; i++) {
    const c = todo[i];
    const sub = await subscription(); // before EVERY call
    const g = guardCall(withLedger(sub), c.credits, { usedThisRun: used, maxCredits });
    if (!g.ok) { stopped = `guard: ${g.reason}`; break; }
    let r = await JOBS.tts.run(c, plan);
    // a library voice not yet in the account: add it once and retry
    if (r.error && c.source === 'library' && !added.has(c.voiceId) && [400, 404].includes(r.error.status) && !isQuotaError(r.error.status, r.error.body)) {
      const add = await addLibraryVoice(c);
      if (add.ok) { added.set(c.voiceId, true); r = await JOBS.tts.run(c, plan); }
      else say(`  could not add ${c.voice} to the account: ${add.why}`);
    }
    if (r.error) {
      logCredit({ kind: 'tts', character: c.character, voice: c.voice, lineKind: c.lineKind, chars: c.chars, credits: 0, ok: false, status: r.error.status, error: redact(JSON.stringify(r.error.body).slice(0, 300), KEY) });
      if (isQuotaError(r.error.status, r.error.body)) { stopped = `quota or limit error (HTTP ${r.error.status})`; break; }
      say(`  FAILED ${c.character} ${c.voice} ${c.lineKind}: HTTP ${r.error.status} ${redact(JSON.stringify(r.error.body).slice(0, 200), KEY)}`);
      continue;
    }
    if (!mp3Looks(r.audio)) { say(`  FAILED ${c.file}: the reply is not an mp3`); continue; }
    fs.mkdirSync(path.dirname(R(c.file)), { recursive: true });
    fs.writeFileSync(R(c.file), r.audio);
    used += r.credits; made++;
    logCredit({ kind: 'tts', character: c.character, voice: c.voice, voiceId: c.voiceId, lineKind: c.lineKind, lineId: c.lineId, model: plan.model, chars: c.chars, credits: r.credits, balanceBefore: g.remaining, ok: true, file: c.file });
    if (args.toon) {
      const t = (readJSON(CAST_FILE, { cast: {} }).cast || {})[c.character];
      const settings = t && t.toon && t.toon.level !== 'none' ? resolveToon(t.toon) : null;
      if (settings) { const out = path.join(path.dirname(R(c.file)), 'toon', path.basename(c.file)); applyToon(R(c.file), out, settings); say(`  toon ${settings.level} -> ${path.relative(ROOT, out)}`); }
    }
    const rel = path.relative(PILOT_DIR, R(c.file));
    checks[rel] = analyzeFile(R(c.file));
    writeJSON(checksFile, checks);
    say(`  ok ${i + 1}/${todo.length} ${c.character} ${c.voice} ${c.lineKind}: ${r.credits} credits, ${checks[rel].verdict}${checks[rel].flags && checks[rel].flags.length ? ` (${checks[rel].flags.join('; ')})` : ''}`);
    // free the voice slot once the last call for this voice is done
    const lastForVoice = !todo.slice(i + 1).some((n) => n.voiceId === c.voiceId);
    if (lastForVoice && added.get(c.voiceId)) { await api('DELETE', `/v1/voices/${c.voiceId}`); added.delete(c.voiceId); }
  }
  for (const id of added.keys()) await api('DELETE', `/v1/voices/${id}`);
  const end = await subscription();
  say(`${stopped ? `STOPPED: ${stopped}. ` : ''}Made ${made} of ${todo.length} files. Credits used by this run (reported): ${used}.`);
  say(`Balance after: ${creditsRemaining(withLedger(end))} credits usable (subscription count ${end.character_count} of ${end.character_limit}, logged by this tool ${ledgerTotal()}). Account change: ${end.character_count - start.character_count} credits.`);
  logCredit({ kind: 'run', made, planned: todo.length, credits: used, countBefore: start.character_count, countAfter: end.character_count, stopped });
  if (stopped) process.exitCode = 3;
}

function cmdCheck() {
  if (!haveFfmpeg()) fail('ffmpeg is not installed: no checks possible.');
  const checks = {};
  const walk = (d) => { for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith('.mp3')) checks[path.relative(PILOT_DIR, p)] = analyzeFile(p); } };
  walk(PILOT_DIR);
  writeJSON(path.join(PILOT_DIR, 'checks.json'), checks);
  const by = { pass: 0, warn: 0, fail: 0, unchecked: 0 };
  for (const [f, v] of Object.entries(checks)) { by[v.verdict]++; if (v.verdict !== 'pass') say(`  ${v.verdict} ${f}: ${(v.flags || []).join('; ')}`); }
  say(`Checked ${Object.keys(checks).length} files: ${by.pass} pass, ${by.warn} warn, ${by.fail} fail.`);
}

// ---------------------------------------------------------------- batch (P7-350): every line in voice.json, from the final cast
async function cmdBatch(args) {
  const plan = readJSON(DEFAULT_PLAN);
  const castFile = readJSON(CAST_FILE);
  const voice = readJSON(R('harness', 'requests', 'voice.json'));
  const skipFile = readJSON(H('data', 'voice_skip.json'), { skip: {} });
  const missionsFile = readJSON(H('data', 'missions.json'), { missions: [] });
  const map = buildSpeakerMap(castFile, { model: plan.model });
  const all = buildVoiceJobs(voice.lines, map, { skip: skipFile.skip, missionsFile });
  if (all.unmapped.length) {
    for (const u of all.unmapped) console.error(`UNMAPPED speaker "${u.speaker}": ${u.lines} lines (${u.ids.slice(0, 3).join(', ')}...) have no voice in voice_cast.json and no entry in voice_skip.json.`);
    fail(`${all.unmapped.length} unmapped speaker(s). Fix voice_cast.json (covers) or voice_skip.json first. Nothing was generated.`);
  }
  const split = (v) => (v && v !== true ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : null);
  const jobs = selectJobs(all.jobs, { chapters: split(args.chapter), missions: split(args.missions), limit: args.limit ? Number(args.limit) : null });
  if (!jobs.length) fail('No lines match --chapter / --missions.');
  const concurrency = Math.min(MAX_CONCURRENCY, Math.max(1, Number(args.concurrency) || MAX_CONCURRENCY));
  const est = estimateByChapter(jobs, { concurrency });
  const state = readJSON(STATE_FILE, { lines: {} });
  const haveFinal = (j) => fs.existsSync(R(j.final)) && ((state.lines || {})[j.id] ? ['pass', 'warn'].includes(state.lines[j.id].verdict) : true);
  const done = jobs.filter(haveFinal).length;
  const maxCredits = args['max-credits'] ? Number(args['max-credits']) : Math.ceil(est.total.chars * (RATE_MEASURED + 0.13)); // measured rate plus about 60 percent
  const label = args.chapter ? `chapter ${args.chapter}` : args.missions ? `missions ${args.missions}` : 'ALL lines';

  if (args.dry || !args.approved) {
    say(`DRY RUN batch, ${label}: ${jobs.length} lines, 0 unmapped, ${all.skipped.length} skipped by policy (voice_skip.json). ${done} already have a clip.`);
    say('Speaker -> cast voice (toon) | lines | characters');
    for (const r of speakerTable(all.jobs, all.skipped)) say(`  ${r.speaker.padEnd(19)} -> ${r.castKey.padEnd(15)} ${r.voiceName.padEnd(24)} ${r.toon.padEnd(18)} | ${String(r.lines).padStart(4)} | ${String(r.chars).padStart(5)}`);
    say(`Chapter table (low = ${RATE_MEASURED} credits per char measured for v3, high = 1 per char; time at concurrency ${concurrency}, a rough ${'4 s per call + 1.2 s ffmpeg'}):`);
    say('  chapter  lines   chars  credits low  credits high  time');
    for (const r of est.rows) say(`  ${r.chapter.padEnd(7)} ${String(r.lines).padStart(6)} ${String(r.chars).padStart(7)} ${String(r.creditsLow).padStart(12)} ${String(r.creditsHigh).padStart(13)}  ${fmtDuration(r.seconds)}`);
    say(`  TOTAL   ${String(est.total.lines).padStart(6)} ${String(est.total.chars).padStart(7)} ${String(est.total.creditsLow).padStart(12)} ${String(est.total.creditsHigh).padStart(13)}  ${fmtDuration(est.total.seconds)}`);
    say(`Run budget (--max-credits) would be ${maxCredits}; floor ${CREDIT_FLOOR}; key cap ${settings.keyCap}; concurrency ${concurrency}. Output: public/assets/audio/voice/<id>.mp3, registered in the manifest; raw downloads in assets_inbox/voice_raw/.`);
    try { const s = await subscription(); say(`Balance now: ${creditsRemaining(withLedger(s))} credits usable (count ${s.character_count} of ${s.character_limit}, tier ${s.tier}).`); } catch { /* optional */ }
    if (!args.dry) say('Nothing was generated. A real run needs --approved.');
    return;
  }

  const deps = makeRealDeps();
  let stopNow = false;
  deps.shouldStop = () => stopNow;
  process.on('SIGINT', () => { if (stopNow) process.exit(130); stopNow = true; console.log('Stop requested: finishing the lines in flight, then saving. Press Ctrl-C again to quit at once.'); });
  const start = await subscription();
  deps.log(`BATCH START ${label}: ${jobs.length} lines (${done} already done), budget ${maxCredits}, concurrency ${concurrency}, key cap ${settings.keyCap}, balance ${creditsRemaining(withLedger(start))} usable.`);
  const report = await runBatch({ jobs, deps, opts: { concurrency, maxCredits, keyCap: settings.keyCap, force: !!args.force, progressEvery: 50 } });
  const end = await subscription();
  const out = { at: nowISO(), label, args: { chapter: args.chapter || null, missions: args.missions || null, maxCredits, concurrency, force: !!args.force }, ...report, accountChange: end.character_count - start.character_count, balanceAfter: creditsRemaining(withLedger(end)) };
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const reportFile = path.join(REPORT_DIR, `batch_${nowISO().replace(/[:.]/g, '-')}.json`);
  writeJSON(reportFile, out);
  writeJSON(path.join(REPORT_DIR, 'batch_latest.json'), out);
  logCredit({ kind: 'run', job: 'voice-batch', label, made: report.made, postOnly: report.postOnly, credits: report.creditsUsed, countBefore: start.character_count, countAfter: end.character_count, stopped: report.stopped });
  deps.log(`BATCH DONE ${label}: made ${report.made}, re-processed ${report.postOnly}, skipped ${report.skipped}, failed ${report.failed.length}, warnings ${report.warned.length}, left ${report.remaining}. Credits ${report.creditsUsed} (account change ${out.accountChange}). ${report.stopped ? `STOPPED: ${report.stopped}. ` : ''}Balance after ${out.balanceAfter}.`);
  for (const f of report.failed.slice(0, 20)) deps.log(`  FAILED ${f.id} (${f.speaker}): ${f.reason}`);
  deps.log(`Report: ${path.relative(ROOT, reportFile)}; log: ${path.relative(ROOT, LOG_FILE)}`);
  if (report.stopped || report.failed.length) process.exitCode = 3;
}

async function cmdVoices(args) {
  const q = new URLSearchParams({ page_size: String(args.limit || 20), language: 'en' });
  for (const k of ['gender', 'age', 'accent', 'search', 'descriptive', 'use_cases', 'category']) if (args[k]) q.set(k, String(args[k]));
  const r = await api('GET', `/v1/shared-voices?${q}`);
  if (!r.ok) fail(`Voice search failed (HTTP ${r.status}).`);
  for (const v of r.json.voices || []) {
    if (v.category === 'generated' || v.category === 'cloned') continue; // designed or cloned voices are never used
    say(`${v.voice_id} | ${v.name.slice(0, 48)} | ${v.category} ${v.gender} ${v.age} ${v.accent} ${v.descriptive} ${v.use_case} rate ${v.rate} | ${(v.description || '').slice(0, 80)}`);
  }
}

async function cmdDesign(args) {
  const design = readJSON(DESIGN_FILE);
  const designable = (ch) => !design.characters[ch].blocked && !design.characters[ch].library; // blocked or library characters are never sent to Voice Design
  const only = (args.only ? String(args.only).split(',') : Object.keys(design.characters)).filter(designable);
  const maxCredits = args['max-credits'] ? Number(args['max-credits']) : 1500;
  const wanted = design.defaults.previewsWanted || 3;
  const calls = only.map((ch) => buildDesignCall(design, ch));
  const have = (ch) => ((design.outputs || {})[ch] || []).length;
  const todo = calls.filter((c) => args.force || have(c.character) < wanted);
  const est = totalCredits(todo);
  if (args.dry || !args.approved) {
    say(`DRY RUN design (${todo.length} of ${calls.length} calls would run; model ${design.model}, ${wanted} previews wanted per character)`);
    for (const c of calls) say(`  ${todo.includes(c) ? 'call' : 'have'}  ${c.character.padEnd(6)} ${String(c.chars).padStart(3)} text chars, estimate ${String(c.credits).padStart(3)} credits, ${have(c.character)} previews saved\n         prompt: ${c.body.voice_description}`);
    say(`Credit estimate (text length, a high guess): ${est} (run budget ${maxCredits}, floor ${CREDIT_FLOOR}, key cap ${settings.keyCap}).`);
    try { const s = await subscription(); say(`Balance now: ${creditsRemaining(withLedger(s))} credits usable of ${s.character_limit}; voice slots used ${s.voice_slots_used} of ${s.voice_limit}.`); } catch { /* optional */ }
    if (!args.dry) say('Nothing was generated. A real run needs --approved.');
    return;
  }
  if (est > maxCredits) fail(`The estimate (${est}) is over the run budget (${maxCredits}).`);
  const client = makeClient(KEY);
  const start = await client.subscription();
  say(`Balance before: ${creditsRemaining(withLedger(start))} credits usable (count ${start.character_count} of ${start.character_limit}).`);
  let used = 0; let made = 0; let stopped = '';
  for (const c of todo) {
    try {
      // --force replaces the previews of that character; otherwise a call tops up to the wanted count
      const r = await designCharacter(client, design, c.character, { maxCredits, usedThisRun: used, say, replace: !!args.force || have(c.character) === 0 });
      used += r.credits; made += r.previews.length;
    } catch (e) { stopped = e.message; if (e.guard || e.quota || e.permission) break; say(`  FAILED ${c.character}: ${redact(e.message, KEY)}`); }
  }
  const end = await subscription();
  say(`${stopped ? `STOPPED: ${stopped}. ` : ''}Made ${made} previews. Credits used by this run (reported): ${used}. Account change: ${end.character_count - start.character_count}.`);
  say(`Balance after: ${creditsRemaining(withLedger(end))} credits usable (subscription count ${end.character_count} of ${end.character_limit}).`);
  logCredit({ kind: 'run', job: 'design', made, credits: used, countBefore: start.character_count, countAfter: end.character_count, stopped });
  if (stopped) process.exitCode = 3;
}

async function cmdLibrary(args) {
  const design = readJSON(DESIGN_FILE);
  const only = (args.only ? String(args.only).split(',') : Object.keys(design.characters)).filter((ch) => (design.characters[ch] || {}).libraryVoices);
  const maxCredits = args['max-credits'] ? Number(args['max-credits']) : 300;
  const have = (ch) => ((design.outputs || {})[ch] || []).length;
  const todo = only.filter((ch) => args.force || have(ch) < design.characters[ch].libraryVoices.length);
  const cost = (ch) => design.characters[ch].libraryText.length * design.characters[ch].libraryVoices.length;
  const est = todo.reduce((a, ch) => a + cost(ch), 0);
  if (args.dry || !args.approved) {
    say(`DRY RUN library (${todo.length} of ${only.length} characters would run)`);
    for (const ch of only) say(`  ${todo.includes(ch) ? 'call' : 'have'}  ${ch.padEnd(6)} ${design.characters[ch].libraryVoices.map((v) => v.name).join(', ')}; ${cost(ch)} credits at most (v3 bills about a fifth of the characters)`);
    say(`Credit estimate (a high guess): ${est} (run budget ${maxCredits}).`);
    try { const s = await subscription(); say(`Balance now: ${creditsRemaining(withLedger(s))} credits usable of ${s.character_limit}.`); } catch { /* optional */ }
    if (!args.dry) say('Nothing was generated. A real run needs --approved.');
    return;
  }
  const client = makeClient(KEY);
  const start = await client.subscription();
  say(`Balance before: ${creditsRemaining(withLedger(start))} credits usable (count ${start.character_count} of ${start.character_limit}).`);
  let used = 0; let stopped = '';
  for (const ch of todo) {
    try { const r = await libraryCharacter(client, design, ch, { maxCredits, usedThisRun: used, say }); used += r.credits; }
    catch (e) { stopped = e.message; if (e.guard || e.quota) break; say(`  FAILED ${ch}: ${redact(e.message, KEY)}`); }
  }
  const end = await subscription();
  say(`${stopped ? `STOPPED: ${stopped}. ` : ''}Credits used by this run (reported): ${used}. Account change: ${end.character_count - start.character_count}.`);
  say(`Balance after: ${creditsRemaining(withLedger(end))} credits usable (subscription count ${end.character_count} of ${end.character_limit}).`);
  logCredit({ kind: 'run', job: 'library', credits: used, countBefore: start.character_count, countAfter: end.character_count, stopped });
  if (stopped) process.exitCode = 3;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || 'tts';
  loadKey();
  if (cmd === 'status') { const s = await subscription(); say(`tier ${s.tier}, count ${s.character_count} of ${s.character_limit}, usable ${creditsRemaining(s)} (key cap ${settings.keyCap}, floor ${CREDIT_FLOOR}), voice slots used ${s.voice_slots_used} of ${s.voice_limit}`); }
  else if (cmd === 'batch' || (cmd === 'tts' && args.all)) await cmdBatch(args);
  else if (cmd === 'tts') await cmdTts(args);
  else if (cmd === 'check') cmdCheck();
  else if (cmd === 'design') await cmdDesign(args);
  else if (cmd === 'library') await cmdLibrary(args);
  else if (cmd === 'toon') {
    if (!args.in || !args.out) fail('toon needs --in and --out.');
    const t = args.level ? resolveToon(String(args.level), readJSON(DESIGN_FILE, { toon: DEFAULT_TOON }).toon) : { semitones: Number(args.semitones || 0), tempo: Number(args.tempo || 1) };
    applyToon(path.resolve(String(args.in)), path.resolve(String(args.out)), t); say(`wrote ${args.out}`);
  } else if (cmd === 'voice-delete') { if (!args._[1]) fail('voice-delete needs a voice id.'); await deleteVoice(makeClient(KEY), String(args._[1])); say('deleted'); }
  else if (cmd === 'voices') await cmdVoices(args);
  else fail(`Unknown command ${cmd}. Use status, voices, tts, batch, check, design, toon or voice-delete.`);
}

main().catch((e) => fail(`elevenlabs.mjs failed: ${e && e.message ? e.message : e}`));
