/**
 * P6-001: the procedural chatter. Every speaker and emotion in the data has its voice, every line ends inside its
 * subtitle, the characters are measurably different (pitch by autocorrelation, syllable rate from the envelope, brightness
 * by spectral centroid), nothing clicks or clips, and a delivered voice file silences it.
 *
 * Offline render for listening: `CHATTER_OUT=harness/reports/p6001 npx vitest run src/audio/chatter.test.ts` writes a WAV per
 * main character and prints the measured table.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { estimateSpeechSeconds } from './blip';
import { AudioBus, type SoundLike } from './audioBus';
import { CHATTER_MARGIN_SEC, CHATTER_PEAK, CHATTER_RATE, chatterLength, chatterNudge, chatterVoice, hasChatterNudge, hasChatterVoice, planChatter, renderChatter, type ChatterLine } from './chatter';
import { wavBytes } from './sfxSynth';
import { judgeBudget } from '../testing/cpuBudget';

interface Said {
  speaker: string;
  text: string;
  emotion?: string;
  duration?: number;
  id?: string;
}

function allLines(): Said[] {
  const out: Said[] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') {
      const r = o as Record<string, unknown>;
      if (typeof r['speaker'] === 'string' && typeof r['text'] === 'string') out.push(r as unknown as Said);
      Object.values(r).forEach(walk);
    }
  };
  for (const dir of ['src/data/dialogue', 'src/data/cutscenes']) {
    for (const f of readdirSync(dir)) if (f.endsWith('.json')) walk(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  }
  return out;
}

const render = (l: ChatterLine): Float32Array => {
  const plan = planChatter(l);
  const out = new Float32Array(chatterLength(plan));
  renderChatter(plan, out);
  return out;
};

/** The first strong autocorrelation lag of one piece of a line, in Hz. */
function pieceHz(seg: Float32Array): number {
  const lo = Math.floor(CHATTER_RATE / 2000);
  const hi = Math.min(Math.floor(CHATTER_RATE / 70), Math.floor(seg.length / 2));
  const c: number[] = [];
  for (let lag = lo; lag <= hi; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < seg.length; i++) sum += (seg[i] as number) * (seg[i + lag] as number);
    c.push(sum / (seg.length - lag));
  }
  const top = Math.max(...c);
  for (let i = 1; i < c.length - 1; i++) if ((c[i] as number) >= 0.88 * top && (c[i] as number) >= (c[i - 1] as number) && (c[i] as number) >= (c[i + 1] as number)) return CHATTER_RATE / (i + lo);
  return 0;
}

/** A line's pitch as heard: the median of each syllable's measured pitch (the middle of the syllable). */
function pitchOf(l: ChatterLine): number {
  const plan = planChatter(l);
  const x = render(l);
  const hz = plan.syllables
    .map((y) => pieceHz(x.subarray(Math.round((y.t + y.dur * 0.25) * CHATTER_RATE), Math.round((y.t + y.dur * 0.8) * CHATTER_RATE))))
    .filter((v) => v > 0)
    .sort((p, q) => p - q);
  return hz[Math.floor(hz.length / 2)] as number;
}

/** Spectral centroid in Hz by a short DFT over a few bands. */
function centroidOf(x: Float32Array): number {
  let num = 0;
  let den = 0;
  for (let f = 100; f < 5000; f += 100) {
    let re = 0;
    let im = 0;
    const w = (2 * Math.PI * f) / CHATTER_RATE;
    for (let i = 0; i < x.length; i += 2) {
      re += (x[i] as number) * Math.cos(w * i);
      im += (x[i] as number) * Math.sin(w * i);
    }
    const m = Math.sqrt(re * re + im * im);
    num += f * m;
    den += m;
  }
  return num / den;
}

/** Syllables a second, from the plan. */
const rate = (l: ChatterLine): number => {
  const p = planChatter(l);
  return p.syllables.length / p.end;
};

/** The cost of a 9 s line (calibration units, `cpuBudget.ts`): about 1.5 ms of a thread on the dev machine. */
const CHATTER_BUDGET_CU = 1;

const LINE = 'I told you twice, the pipe by the fridge is clean. Are you listening to me now?';
const said = (speaker: string, emotion?: string): ChatterLine => ({ speaker, text: LINE, emotion, seconds: estimateSpeechSeconds(LINE), key: 'test' });

describe('chatter data (P6-001)', () => {
  const lines = allLines();

  it('every speaker and emotion in the dialogue files has an entry', () => {
    expect(lines.length).toBeGreaterThan(2000);
    expect([...new Set(lines.map((l) => l.speaker))].filter((s) => !hasChatterVoice(s) && !/^pup\d$/.test(s))).toEqual([]);
    expect([...new Set(lines.flatMap((l) => (l.emotion ? [l.emotion] : [])))].filter((e) => !hasChatterNudge(e))).toEqual([]);
  });

  it('every line of the game ends inside its subtitle, and fills most of it', () => {
    let tooShort = 0;
    for (const l of lines) {
      const seconds = l.duration ?? estimateSpeechSeconds(l.text);
      const p = planChatter({ ...l, seconds });
      expect(p.end, l.text).toBeLessThanOrEqual(seconds - CHATTER_MARGIN_SEC + 1e-9);
      if (/\p{L}/u.test(l.text)) expect(p.syllables.length, l.text).toBeGreaterThan(0);
      if (p.end < seconds * 0.3) tooShort++;
    }
    // A line is talked over: only very short lines (a 1.6 s floor under "Hm.") and fast talkers end far ahead of the text.
    expect(tooShort / lines.length).toBeLessThan(0.2);
  });

  it('the small variations are stable: one line always sounds the same, and two lines differ', () => {
    expect(render(said('ginko'))).toEqual(render(said('ginko')));
    const other = render({ ...said('ginko'), key: 'other' });
    expect(other).not.toEqual(render(said('ginko')));
  });
});

describe('the plan follows the text (P6-001)', () => {
  it('one syllable per 2 or 3 letters', () => {
    const text = 'Stay low and keep to the shadow under the counter until the cook has gone';
    const letters = text.replace(/\s/g, '').length;
    for (const s of ['tetsu', 'ginko', 'haru', 'denki', 'miso', 'kobu', 'gonzo', 'mori']) {
      const p = planChatter({ speaker: s, text, seconds: 30 });
      expect(letters / p.syllables.length, s).toBeGreaterThanOrEqual(1.9);
      expect(letters / p.syllables.length, s).toBeLessThanOrEqual(3.2);
    }
  });

  it('a question lifts at the end, a statement falls', () => {
    const last = (text: string) => planChatter({ speaker: 'haru', text, seconds: 9, key: 'k' }).syllables.at(-1);
    expect(last('You saw the cat?')?.glide).toBeGreaterThan(0);
    expect(last('You saw the cat.')?.glide).toBeLessThan(0);
  });

  it('a comma and a full stop leave a gap, Japanese text gets syllables too', () => {
    const plain = planChatter({ speaker: 'haru', text: 'one two three four', seconds: 9, key: 'k' });
    const stops = planChatter({ speaker: 'haru', text: 'one, two. three, four', seconds: 9, key: 'k' });
    expect(stops.end).toBeGreaterThan(plain.end + 0.3);
    expect(planChatter({ speaker: 'clerk', text: 'いらっしゃいませ', seconds: 3 }).syllables.length).toBeGreaterThanOrEqual(5);
  });

  it('a subtitle too short for the words cuts the end, never runs past it', () => {
    const p = planChatter({ speaker: 'tetsu', text: LINE, seconds: 1.6 });
    expect(p.end).toBeLessThanOrEqual(1.5);
    expect(p.syllables.length).toBeGreaterThan(3);
  });

  it('a line with nothing to say is silent', () => {
    expect(planChatter({ speaker: 'haru', text: '...', seconds: 2 }).syllables).toEqual([]);
  });
});

describe('each character sounds like themselves (P6-001)', () => {
  const sw = Object.fromEntries(['gonzo', 'tetsu', 'miso', 'haru', 'ginko', 'denki', 'kobu', 'mori'].map((s) => [s, render(said(s))])) as Record<string, Float32Array>;
  const hz = (s: string): number => pitchOf(said(s));

  it('pitch: Gonzo, Tetsu, Haru, Ginko, Denki, Kobu in that order, measured in the audio', () => {
    const order = ['gonzo', 'tetsu', 'haru', 'ginko', 'denki', 'kobu'].map(hz);
    if (process.env['CHATTER_OUT']) {
      const dir = process.env['CHATTER_OUT'];
      mkdirSync(dir, { recursive: true });
      const rows = Object.entries(sw).map(([s, x]) => {
        writeFileSync(join(dir, `${s}.wav`), wavBytes(x, CHATTER_RATE));
        return { speaker: s, hz: Math.round(hz(s)), centroid: Math.round(centroidOf(x)), sylPerSec: Number(rate(said(s)).toFixed(2)), seconds: Number(planChatter(said(s)).end.toFixed(2)) };
      });
      writeFileSync(join(dir, 'stats.json'), JSON.stringify(rows, null, 1));
    }
    for (let i = 1; i < order.length; i++) expect(order[i] as number, `${order.map(Math.round)}`).toBeGreaterThan((order[i - 1] as number) * 1.15);
  });

  it('pace: Denki is fastest, Tetsu and Gonzo slowest', () => {
    expect(rate(said('denki'))).toBeGreaterThan(rate(said('ginko')) * 1.3);
    expect(rate(said('tetsu'))).toBeLessThan(rate(said('haru')));
    expect(rate(said('gonzo'))).toBeLessThan(rate(said('haru')));
  });

  it('Ginko is clipped: more air between her syllables than Haru', () => {
    const fill = (s: string): number => {
      const p = planChatter(said(s));
      return p.syllables.reduce((a, y) => a + y.dur, 0) / p.end;
    };
    expect(fill('ginko')).toBeLessThan(fill('haru') * 0.75);
  });

  it('Miso is raspy, and humans are a muffled murmur under every rat', () => {
    expect(chatterVoice('miso').timbre).toBe('rasp');
    expect(chatterVoice('mori').timbre).toBe('murmur');
    const m = centroidOf(sw['mori'] as Float32Array);
    for (const s of ['tetsu', 'haru', 'ginko', 'denki']) expect(m, s).toBeLessThan(centroidOf(sw[s] as Float32Array) * 0.75);
    // Muffled, but not so low that a laptop speaker loses it.
    expect(m).toBeGreaterThan(230);
  });

  it('the emotion nudges pitch, pace and level', () => {
    const peak = (x: Float32Array): number => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    expect(pitchOf(said('ginko', 'shouting'))).toBeGreaterThan(pitchOf(said('ginko')) * 1.06);
    expect(rate(said('haru', 'somber'))).toBeLessThan(rate(said('haru')));
    expect(rate(said('haru', 'panicked'))).toBeGreaterThan(rate(said('haru')));
    expect(peak(render(said('ginko', 'whisper')))).toBeLessThan(peak(render(said('ginko'))) * 0.7);
    expect(chatterNudge('whisper').breath).toBeGreaterThan(0.5);
    expect(chatterNudge('a word nobody wrote')).toEqual(chatterNudge(undefined));
  });
});

describe('the render is clean (P6-001)', () => {
  it('no clipping, no NaN, no click at the edges, for every kind of voice', () => {
    for (const s of ['haru', 'miso', 'gonzo', 'karasu', 'shiro', 'mori', 'crowd', 'kobu']) {
      for (const e of [undefined, 'shouting', 'whisper']) {
        const x = render(said(s, e));
        let peak = 0;
        for (const v of x) {
          expect(Number.isFinite(v)).toBe(true);
          peak = Math.max(peak, Math.abs(v));
        }
        expect(peak, `${s} ${e}`).toBeLessThanOrEqual(CHATTER_PEAK * 1.26);
        expect(peak, `${s} ${e}`).toBeGreaterThan(0.2);
        expect(Math.abs(x[0] as number)).toBeLessThan(0.01);
        expect(Math.abs(x[x.length - 1] as number)).toBeLessThan(0.01);
      }
    }
  });

  it('the longest line renders inside a frame budget', async () => {
    const long = 'word '.repeat(40);
    const plan = planChatter({ speaker: 'haru', text: long, seconds: 9 });
    const out = new Float32Array(chatterLength(plan));
    const r = await judgeBudget(() => {
      out.fill(0);
      renderChatter(plan, out);
    }, CHATTER_BUDGET_CU);
    expect(r.ok, r.detail).toBe(true);
  });
});

describe('speak: a voice file wins (P6-001)', () => {
  function fake(): { ctx: AudioContext; started: Array<{ len: number; stopped: boolean; offset: number }>; at: (t: number) => void } {
    const st = { t: 0, started: [] as Array<{ len: number; stopped: boolean; offset: number }> };
    const noop = (): void => undefined;
    const param = (): Record<string, unknown> => ({ value: 1, setValueAtTime: noop, setTargetAtTime: noop, linearRampToValueAtTime: noop, exponentialRampToValueAtTime: noop, cancelScheduledValues: noop });
    const node = (): Record<string, unknown> => ({ connect: (n: unknown) => n, disconnect: noop, start: noop, stop: noop, gain: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), reduction: 0, fftSize: 2048, buffer: null, getFloatTimeDomainData: noop });
    const ctx = {
      get currentTime() {
        return st.t;
      },
      sampleRate: 48000,
      state: 'running',
      destination: {},
      createGain: node,
      createBiquadFilter: node,
      createDynamicsCompressor: node,
      createAnalyser: node,
      createConvolver: node,
      createBuffer: (_c: number, len: number, rate: number) => ({ length: len, duration: len / rate, copyToChannel: noop, getChannelData: () => new Float32Array(len) }),
      createBufferSource: () => {
        const rec = { len: 0, stopped: false, offset: 0 };
        const s: Record<string, unknown> & { buffer: { length: number } | null } = { ...node(), buffer: null };
        s.start = (_when?: number, offset?: number): void => {
          rec.len = s.buffer?.length ?? 0;
          rec.offset = offset ?? 0;
          st.started.push(rec);
        };
        s.stop = (): void => void (rec.stopped = true);
        return s;
      },
    } as unknown as AudioContext;
    return { ctx, started: st.started, at: (t: number) => void (st.t = t) };
  }
  const line = { voice: 'vo_T_010', speaker: 'ginko', text: 'Under the fridge. Now.', seconds: 3, key: 'T_010' };

  it('no file: the chatter plays at the Chatter and master volumes, logged by speaker', () => {
    const f = fake();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx, now: () => 1 });
    bus.setVolume('chatter', 0.5);
    bus.setVolume('master', 0.5);
    const v = bus.speak(line);
    expect(v.real).toBe(false);
    expect(bus.stats.voiceMissing).toBe(1);
    expect(f.started).toHaveLength(1);
    const e = bus.drainLog().events.find((x) => x.type === 'chatter:start') as { speaker: string; gain: number; line: string; seconds: number; limit: number } | undefined;
    expect(e?.speaker).toBe('ginko');
    expect(e?.line).toBe('T_010');
    expect(e?.gain).toBeCloseTo(0.25, 3);
    expect(e?.seconds).toBeLessThan(e?.limit ?? 0);
    expect(bus.probeState().chatter.lines).toBe(1);
    expect(bus.probeState().chatter.playing?.speaker).toBe('ginko');
  });

  it('P7-305: chatter prepared ahead is played from its buffer (nothing rendered on the line), once, for the same line only', () => {
    const f = fake();
    let made = 0;
    const make = f.ctx.createBuffer.bind(f.ctx);
    (f.ctx as unknown as { createBuffer: typeof make }).createBuffer = (c, len, rate) => {
      made++;
      return make(c, len, rate);
    };
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx, now: () => 1 });
    expect(bus.prepareChatter([line, { ...line, key: 'T_020', text: 'Go.' }])).toBe(2);
    expect(bus.prepareChatter([line])).toBe(0); // already there
    expect(made).toBe(2);
    bus.speak(line);
    expect(made).toBe(2); // from the prepared buffer
    expect(bus.probeState().chatter.preparedHits).toBe(1);
    bus.speak(line); // used up: rendered again
    expect(made).toBe(3);
    bus.speak({ ...line, seconds: 4 }); // another length is another sound
    expect(made).toBe(4);
    expect(bus.probeState().chatter.preparedHits).toBe(1);
  });

  it('a delivered voice file plays instead and nothing chatters', async () => {
    const f = fake();
    const play = vi.fn();
    const snd = { play, stop: vi.fn(), volume: vi.fn(), duration: () => 2, loop: vi.fn(), once: vi.fn(), unload: vi.fn() } as unknown as SoundLike;
    const bus = new AudioBus({ urlFor: (id) => (id === 'vo_T_010' ? '/vo.mp3' : null), createSound: async () => snd, context: () => f.ctx });
    const v = bus.speak(line);
    expect(v.real).toBe(true);
    expect(await v.duration).toBe(2);
    expect(play).toHaveBeenCalledOnce();
    expect(f.started).toHaveLength(0);
    expect(bus.probeState().chatter.lines).toBe(0);
    expect(bus.stats.voiceMissing).toBe(0);
  });

  it('a file on the next line stops the chatter of the one before', () => {
    const f = fake();
    const bus = new AudioBus({ urlFor: (id) => (id === 'vo_T_020' ? '/vo.mp3' : null), createSound: async () => null, context: () => f.ctx });
    bus.speak(line);
    bus.speak({ ...line, voice: 'vo_T_020' });
    expect(f.started).toHaveLength(1);
    expect(f.started[0]?.stopped).toBe(true);
    expect(bus.probeState().chatter.cut).toBe(1);
  });

  it('a line with no voice id chatters too; at Chatter 0 nothing plays or renders', () => {
    const f = fake();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx });
    bus.speak({ speaker: 'haru', text: 'Easy.', seconds: 2 });
    expect(f.started).toHaveLength(1);
    expect(bus.stats.voiceMissing).toBe(0);
    bus.setVolume('chatter', 0);
    bus.speak({ speaker: 'haru', text: 'Easy.', seconds: 2 });
    expect(f.started).toHaveLength(1);
    expect(bus.probeState().chatter.skipped).toBe(1);
  });

  it('hushChatter stops the line at once; past its end it counts as finished, not cut', () => {
    const f = fake();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx });
    bus.speak(line);
    f.at(0.2);
    bus.hushChatter();
    expect(f.started[0]?.stopped).toBe(true);
    expect(bus.probeState().chatter.playing).toBeNull();
    bus.speak(line);
    f.at(20);
    bus.hushChatter();
    expect(f.started[1]?.stopped).toBe(false);
    expect(bus.probeState().chatter.cut).toBe(1);
  });
  it('P7-154: a voice file that fails to load falls back to the chatter (a rejected load and a null one)', async () => {
    for (const createSound of [async () => null, async () => Promise.reject(new Error('404'))] as Array<() => Promise<SoundLike | null>>) {
      const f = fake();
      const bus = new AudioBus({ urlFor: (id) => (id === 'vo_T_010' ? '/vo.mp3' : null), createSound, context: () => f.ctx });
      const v = bus.speak(line);
      expect(v.real).toBe(true);
      expect(f.started).toHaveLength(0);
      expect(await v.duration).toBeNull();
      expect(bus.stats.voiceFailed).toBe(1);
      expect(f.started).toHaveLength(1);
      expect(bus.probeState().chatter.playing?.speaker).toBe('ginko');
    }
  });

  it('P7-154: a failed load does not chatter over a line that started after it', async () => {
    const f = fake();
    const failer: { run: () => void } = { run: () => undefined };
    const slow = new Promise<SoundLike | null>((r) => void (failer.run = () => r(null)));
    const bus = new AudioBus({ urlFor: (id) => (id === 'vo_T_010' ? '/vo.mp3' : null), createSound: () => slow, context: () => f.ctx });
    const v = bus.speak(line);
    bus.speak({ speaker: 'haru', text: 'Easy.', seconds: 2 }); // the next line: chatters on its own
    expect(f.started).toHaveLength(1);
    failer.run();
    await v.duration;
    expect(f.started).toHaveLength(1);
  });

  it('P7-154: a pause mid-line stops the chatter and the resume plays the rest from where it stopped', () => {
    const f = fake();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx });
    bus.speak(line);
    f.at(0.3);
    bus.pauseChatter();
    expect(f.started[0]?.stopped).toBe(true);
    expect(bus.probeState().chatter.playing).toBeNull();
    f.at(30); // a long pause
    expect(bus.resumeChatter()).toBe(true);
    expect(f.started).toHaveLength(2);
    expect(f.started[1]?.offset).toBeCloseTo(0.3, 3);
    expect(f.started[1]?.len).toBe(f.started[0]?.len);
    expect(bus.probeState().chatter.playing?.speaker).toBe('ginko');
    expect(bus.probeState().chatter.resumed).toBe(1);
    expect(bus.resumeChatter()).toBe(false); // nothing more held
  });

  it('P7-154: no resume after the line ended, was hushed or was replaced; none at Chatter 0', () => {
    const f = fake();
    const bus = new AudioBus({ urlFor: () => null, context: () => f.ctx });
    bus.speak(line);
    f.at(20); // past its end: the pause has nothing to hold
    bus.pauseChatter();
    expect(bus.resumeChatter()).toBe(false);
    f.at(21);
    bus.speak(line);
    f.at(21.2);
    bus.pauseChatter();
    bus.hushChatter(); // the dialogue ended during the pause
    expect(bus.resumeChatter()).toBe(false);
    f.at(22);
    bus.speak(line);
    f.at(22.2);
    bus.pauseChatter();
    bus.setVolume('chatter', 0);
    expect(bus.resumeChatter()).toBe(false);
    expect(f.started).toHaveLength(3); // no resume played anything
  });
});
