/**
 * P5-052: the gameplay sound kit. Every registered sfx id resolves to a placeholder that is not the blip; the classes
 * are distinct (duration, peak, RMS, spectral centroid); repeats vary; rapid repeats never pile up or clip; the mix sits
 * under music and dialogue.
 *
 * Offline render for listening: `SFXKIT_OUT=harness/reports/p5052 npx vitest run src/audio/sfxSynth.test.ts` writes one
 * WAV per class (plus the fight ids) and `stats.json` there.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Sfx_IDS } from '../assets/ids.generated';
import { renderStem, MUSIC_RATE } from './placeholderMusic';
import { oneShotClass } from './oneShotSynth';
import {
  PLAY_JITTER,
  SFX_CLASSES,
  SFX_RATE,
  SFX_SYNTH_MIX,
  SfxVoiceCap,
  VOICE_CAP,
  placeholderRoute,
  playJitter,
  sfxClassOf,
  sfxClassTake,
  synthSfxClass,
  takeStats,
  wavBytes,
  type SfxClass,
} from './sfxSynth';

const requested = (JSON.parse(readFileSync(join(process.cwd(), 'harness/requests/sfx.json'), 'utf8')) as { requests: Array<{ id: string }> }).requests.map((r) => r.id);
const ALL = [...new Set([...Sfx_IDS, ...requested])].sort();

/** The default volumes (AudioBus): sfx 0.9, music 0.6, voice 1, master 0.8. */
const VOL = { sfx: 0.9, music: 0.6, voice: 1, master: 0.8 };
const dB = (v: number): number => 20 * Math.log10(v);

/** A representative id per class (the stats and the WAVs). */
const REP: Record<SfxClass, string> = {
  thud: 'sfx_rat_knockout',
  chomp: 'sfx_combat_bite',
  crack: 'sfx_combat_finisher',
  squeak: 'sfx_rat_squeak_short',
  whoosh: 'sfx_combat_whoosh',
  clink: 'sfx_coin_pickup',
  chime: 'sfx_rat_pickup',
  splash: 'sfx_swim_stroke',
  rattle: 'sfx_drawer_slide',
  buzz: 'sfx_keypad_wrong',
  hiss: 'sfx_gas_spray_hiss',
  growl: 'sfx_gonzo_roar',
  creak: 'sfx_cord_creak',
  click: 'sfx_ui_click',
};

describe('gameplay sound kit: every id has a placeholder (P5-052)', () => {
  it('every registered sfx id resolves to a class, never the blip (counts per class)', () => {
    const counts: Record<string, number> = {};
    const blips: string[] = [];
    for (const id of ALL) {
      const r = placeholderRoute(id);
      if (r.kind === 'blip') blips.push(id);
      const key = 'cls' in r ? `${r.kind}:${r.cls}` : r.kind;
      counts[key] = (counts[key] ?? 0) + 1;
    }
    expect(blips, 'ids that fall back to the blip').toEqual([]);
    const gameplay = SFX_CLASSES.map((c) => [c, counts[`gameplay:${c}`] ?? 0] as const);
    // Every class is used by real ids (the kit is not padding).
    for (const [c, n] of gameplay) expect(n, c).toBeGreaterThan(0);
    expect(ALL.length).toBeGreaterThanOrEqual(364);
    // The table the task quotes: printed when SFXKIT_OUT is set.
    if (process.env.SFXKIT_OUT) {
      mkdirSync(process.env.SFXKIT_OUT, { recursive: true });
      const byClass: Record<string, string[]> = {};
      for (const id of ALL) {
        const r = placeholderRoute(id);
        const key = 'cls' in r ? `${r.kind}:${r.cls}` : r.kind;
        (byClass[key] ??= []).push(id);
      }
      writeFileSync(join(process.env.SFXKIT_OUT, 'routes.json'), JSON.stringify({ total: ALL.length, counts, byClass }, null, 1));
    }
  });

  it('every ambience one-shot in the region data has a take (the mixer never blips)', () => {
    const data = JSON.parse(readFileSync(join(process.cwd(), 'src/data/ambience.json'), 'utf8')) as unknown;
    const ids = new Set<string>();
    JSON.stringify(data, (k, v: unknown) => {
      if (k === 'oneShots' && Array.isArray(v)) for (const o of v as Array<{ id: string }>) ids.add(o.id);
      return v;
    });
    expect(ids.size).toBeGreaterThan(10);
    for (const id of ids) expect(oneShotClass(id), id).not.toBeNull();
  });

  it('the fight ids: bites chomp, the finisher and a heavy hit crack, dodges whoosh', () => {
    expect(sfxClassOf('sfx_combat_bite')).toBe('chomp');
    expect(sfxClassOf('sfx_combat_block')).toBe('chomp');
    expect(sfxClassOf('sfx_takedown_bite')).toBe('chomp');
    expect(sfxClassOf('sfx_combat_finisher')).toBe('crack');
    expect(sfxClassOf('sfx_combat_hit_heavy')).toBe('crack');
    expect(sfxClassOf('sfx_combat_whoosh')).toBe('whoosh');
    expect(sfxClassOf('sfx_rat_dodge_roll')).toBe('whoosh');
    expect(sfxClassOf('sfx_combat_perfect_dodge')).toBe('whoosh');
    expect(sfxClassOf('sfx_rat_lunge')).toBe('whoosh');
    expect(sfxClassOf('sfx_rat_squeal_windup')).toBe('squeak');
    expect(sfxClassOf('sfx_rat_hurt')).toBe('squeak');
    expect(sfxClassOf('sfx_keypad_beep')).toBe('clink');
    expect(sfxClassOf('sfx_keypad_wrong')).toBe('buzz');
    expect(sfxClassOf('sfx_keypad_right')).toBe('chime');
    expect(sfxClassOf('sfx_rat_pickup')).toBe('chime');
    expect(sfxClassOf('sfx_coin_pickup')).toBe('clink');
    expect(sfxClassOf('sfx_drawer_slide')).toBe('rattle');
    expect(sfxClassOf('sfx_throw_toss')).toBe('whoosh');
    expect(sfxClassOf('sfx_swim_stroke')).toBe('splash');
    expect(sfxClassOf('sfx_gust_whistle')).toBe('whoosh');
    // Other systems keep theirs.
    expect(placeholderRoute('sfx_stinger_win').kind).toBe('stinger');
    expect(placeholderRoute('sfx_rat_step_tile_a').kind).toBe('foley');
    expect(placeholderRoute('sfx_amb_fridge_hum').kind).toBe('ambience');
    expect(placeholderRoute('sfx_water_trickle_loop').kind).toBe('loop');
    expect(sfxClassOf('sfx_train_shake_rattle')).toBe('rattle');
    expect(placeholderRoute('sfx_train_shake_rattle').kind).toBe('gameplay');
    expect(placeholderRoute('sfx_drip_pipe').kind).toBe('take');
    expect(placeholderRoute('sfx_train_overhead').kind).toBe('take');
  });
});

describe('gameplay sound kit: the classes are distinct (P5-052)', () => {
  const stats = new Map(SFX_CLASSES.map((c) => [c, takeStats(synthSfxClass(c, REP[c]), SFX_RATE)]));

  it('takes are deterministic per id, finite, never clip, start and end quiet', () => {
    for (const c of SFX_CLASSES) {
      const a = synthSfxClass(c, REP[c]);
      expect(synthSfxClass(c, REP[c])).toEqual(a);
      let peak = 0;
      let finite = true;
      for (const v of a) {
        if (!Number.isFinite(v)) finite = false;
        peak = Math.max(peak, Math.abs(v));
      }
      expect(finite, c).toBe(true);
      expect(peak, c).toBeLessThanOrEqual(0.71);
      expect(Math.abs(a[0] as number), c).toBeLessThan(1e-3);
      expect(Math.abs(a[a.length - 1] as number), c).toBeLessThan(1e-3);
    }
    // Two ids of one class differ (seeded by the id).
    expect(synthSfxClass('chomp', 'sfx_combat_bite')).not.toEqual(synthSfxClass('chomp', 'sfx_takedown_bite'));
  });

  it('every pair of classes differs in duration, spectral centroid, attack or crest', () => {
    const feat = (s: ReturnType<typeof takeStats>): number[] => [Math.log2(s.duration), Math.log2(s.centroid), Math.log2(0.002 + s.attack) / 3, (s.peakDb - s.rmsDb) / 6];
    const near: string[] = [];
    for (let i = 0; i < SFX_CLASSES.length; i++)
      for (let j = i + 1; j < SFX_CLASSES.length; j++) {
        const a = feat(stats.get(SFX_CLASSES[i] as SfxClass) as ReturnType<typeof takeStats>);
        const b = feat(stats.get(SFX_CLASSES[j] as SfxClass) as ReturnType<typeof takeStats>);
        const d = Math.hypot(...a.map((v, k) => v - (b[k] as number)));
        if (d < 0.5) near.push(`${SFX_CLASSES[i]}~${SFX_CLASSES[j]} ${d.toFixed(2)}`);
      }
    expect(near).toEqual([]);
  });

  it('the kit carries weight: the crack and the thud are low and heavy, the squeak and the click bright', () => {
    const s = (c: SfxClass): ReturnType<typeof takeStats> => stats.get(c) as ReturnType<typeof takeStats>;
    expect(s('thud').centroid).toBeLessThan(500);
    expect(s('growl').centroid).toBeLessThan(600);
    expect(s('squeak').centroid).toBeGreaterThan(2000);
    expect(s('click').centroid).toBeGreaterThan(2000);
    expect(s('hiss').centroid).toBeGreaterThan(4000);
    expect(s('crack').duration).toBeGreaterThan(s('chomp').duration);
    expect(s('crack').loudDb).toBeGreaterThan(s('chomp').loudDb);
    expect(s('click').duration).toBeLessThan(0.08);
  });

  it('offline render: per class stats and WAVs (written when SFXKIT_OUT is set)', () => {
    const out = process.env.SFXKIT_OUT;
    const rows: Record<string, unknown> = {};
    for (const c of SFX_CLASSES) rows[c] = { id: REP[c], ...stats.get(c) };
    if (!out) return;
    mkdirSync(out, { recursive: true });
    for (const c of SFX_CLASSES) writeFileSync(join(out, `${c}__${REP[c]}.wav`), wavBytes(synthSfxClass(c, REP[c]), SFX_RATE));
    // The fight and pickup ids as they play, three repeats each with the per play jitter (pitch by resampling).
    for (const id of ['sfx_combat_bite', 'sfx_combat_block', 'sfx_combat_hit_heavy', 'sfx_combat_finisher', 'sfx_rat_pickup', 'sfx_rat_squeak_short']) {
      const take = sfxClassTake(id) as Float32Array;
      const parts: Float32Array[] = [];
      for (let n = 0; n < 3; n++) {
        const j = playJitter(id, n);
        const len = Math.floor(take.length / j.rate);
        const y = new Float32Array(len + Math.round(0.25 * SFX_RATE));
        for (let i = 0; i < len; i++) {
          const p = i * j.rate;
          const k = Math.floor(p);
          const f = p - k;
          y[i] = (((take[k] ?? 0) * (1 - f) + (take[k + 1] ?? 0) * f) * j.gain);
        }
        parts.push(y);
      }
      const all = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
      let o = 0;
      for (const p of parts) {
        all.set(p, o);
        o += p.length;
      }
      writeFileSync(join(out, `repeat3__${id}.wav`), wavBytes(all, SFX_RATE));
    }
    writeFileSync(join(out, 'stats.json'), JSON.stringify({ rate: SFX_RATE, mix: SFX_SYNTH_MIX, classes: rows, mixLevels: mixLevels() }, null, 1));
  });
});

/** Played levels at the default volumes (dBFS at the speakers, before the master limiter). */
function mixLevels(): Record<string, unknown> {
  const sfxK = SFX_SYNTH_MIX * VOL.sfx * VOL.master;
  const classes: Record<string, { peakDb: number; loudDb: number }> = {};
  for (const c of SFX_CLASSES) {
    const s = takeStats(synthSfxClass(c, REP[c]), SFX_RATE);
    classes[c] = { peakDb: Math.round((s.peakDb + dB(sfxK)) * 10) / 10, loudDb: Math.round((s.loudDb + dB(sfxK)) * 10) / 10 };
  }
  const bed = renderStem('mus_stealth_ch1');
  const b = takeStats(bed, MUSIC_RATE);
  const musK = VOL.music * VOL.master;
  return {
    gains: { sfxVolume: VOL.sfx, musicVolume: VOL.music, voiceVolume: VOL.voice, master: VOL.master, synthMix: SFX_SYNTH_MIX, blipPeak: 0.045 },
    blipPeakDb: Math.round(dB(0.045 * VOL.sfx * VOL.master) * 10) / 10,
    musicBed: { id: 'mus_stealth_ch1', peakDb: Math.round((b.peakDb + dB(musK)) * 10) / 10, loudDb: Math.round((b.loudDb + dB(musK)) * 10) / 10 },
    voiceRefPeakDb: Math.round(dB(0.89 * VOL.voice * VOL.master) * 10) / 10,
    classes,
  };
}

describe('gameplay sound kit: the mix (P5-052)', () => {
  it('every class sits under dialogue and the music bed peak, and over the old blip', () => {
    const m = mixLevels() as { musicBed: { peakDb: number; loudDb: number }; voiceRefPeakDb: number; blipPeakDb: number; classes: Record<string, { peakDb: number; loudDb: number }> };
    for (const [c, l] of Object.entries(m.classes)) {
      // A voice file is normalized near -1 dBFS: every class peaks at least 12 dB under it.
      expect(l.peakDb, c).toBeLessThan(m.voiceRefPeakDb - 12);
      // Its loudness (50 ms RMS) stays under the music bed's peak: a hit is heard over the bed, never a blast.
      expect(l.loudDb, c).toBeLessThan(m.musicBed.peakDb);
      // And it is no longer the faint blip.
      expect(l.peakDb, c).toBeGreaterThan(m.blipPeakDb);
    }
  });

  it('per play jitter: pitch within 5 percent, level within 1 dB, 12 repeats never identical, mean level 1', () => {
    const seen = new Set<string>();
    let sum = 0;
    for (let n = 0; n < 12; n++) {
      const j = playJitter('sfx_combat_bite', n);
      expect(Math.abs(j.rate - 1)).toBeLessThanOrEqual(PLAY_JITTER.rate);
      expect(Math.abs(j.gain - 1)).toBeLessThanOrEqual(PLAY_JITTER.gain);
      seen.add(`${j.rate.toFixed(4)}|${j.gain.toFixed(4)}`);
      sum += j.gain;
    }
    expect(seen.size).toBe(12);
    expect(Math.abs(sum / 12 - 1)).toBeLessThan(0.03);
  });

  it('voice cap: a repeat inside the min gap is dropped, a class never has more than its cap, the total never more than its cap', () => {
    const cap = new SfxVoiceCap();
    expect(cap.admit('chomp', 'sfx_a', 0, 0.2)).not.toBeNull();
    expect(cap.admit('chomp', 'sfx_a', 0.01, 0.2)).toBeNull();
    expect(cap.admit('chomp', 'sfx_a', 0.04, 0.2)).not.toBeNull();
    for (let k = 0; k < 10; k++) cap.admit('chomp', `sfx_b${k}`, 0.05 + k * 0.001, 0.2);
    expect(cap.active(0.06, 'chomp')).toBe(VOICE_CAP.perClass);
    for (let k = 0; k < 30; k++) cap.admit(SFX_CLASSES[k % SFX_CLASSES.length] as SfxClass, `sfx_c${k}`, 0.07, 0.5);
    expect(cap.active(0.08)).toBeLessThanOrEqual(VOICE_CAP.total);
    expect(cap.stats.stolen).toBeGreaterThan(0);
  });

  it('rapid repeats (a gnaw pulse, a human running, a bite spam) through the cap never clip and stay under the limiter', () => {
    const sfxK = SFX_SYNTH_MIX * VOL.sfx * VOL.master;
    const runs: Array<{ ids: string[]; every: number; n: number }> = [
      { ids: ['sfx_paper_gnaw_tear'], every: 0.016, n: 120 },
      { ids: ['sfx_human_step_shoes', 'sfx_human_step_sandals', 'sfx_sneaker_step_jog'], every: 0.05, n: 60 },
      { ids: ['sfx_combat_bite', 'sfx_combat_hit_heavy', 'sfx_combat_finisher', 'sfx_combat_whoosh'], every: 0.02, n: 100 },
    ];
    for (const run of runs) {
      const cap = new SfxVoiceCap();
      const len = Math.ceil((run.every * run.n + 1) * SFX_RATE);
      const mix = new Float32Array(len);
      let n = 0;
      let maxClass = 0;
      for (let k = 0; k < run.n; k++) {
        const id = run.ids[k % run.ids.length] as string;
        const take = sfxClassTake(id) as Float32Array;
        const t = k * run.every;
        const j = playJitter(id, n++);
        const ok = cap.admit(sfxClassOf(id) as SfxClass, id, t, take.length / SFX_RATE / j.rate);
        maxClass = Math.max(maxClass, ...SFX_CLASSES.map((c) => cap.active(t + 1e-6, c)));
        if (!ok) continue;
        // A stolen voice fades in 15 ms: counted at full level here (worst case).
        const at = Math.round(t * SFX_RATE);
        for (let i = 0; i < take.length && at + i < len; i++) mix[at + i] = (mix[at + i] as number) + (take[i] as number) * j.gain * sfxK;
      }
      let peak = 0;
      for (const v of mix) peak = Math.max(peak, Math.abs(v));
      expect(maxClass, run.ids[0]).toBeLessThanOrEqual(VOICE_CAP.perClass);
      // Under the master limiter's threshold (-3 dBFS) with room: a wall of repeats never pumps the bus.
      expect(dB(peak), run.ids[0]).toBeLessThan(-6);
    }
  });
});
