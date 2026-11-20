/**
 * P7-380: a delivered sfx or ambience file played through WebAudio buffers into its own mix bus. Howler has one master gain
 * for every Howl, so its files can only share one bus (the voice bus); a file that is not a voice line plays here instead,
 * into `input` (its channel's bus) with a small send into the reverb. It has the slice of Howler's Howl that the bus uses
 * (`SoundLike`): `play` starts an overlapping instance, `volume` and `rate` apply to the ones playing and the next, `stop`
 * ends them all, `loop` is read when a play starts and by the ones playing.
 */
import type { SoundLike } from './audioBus';

export interface FileSoundRoute {
  /** The mix bus node the file plays into. */
  input: AudioNode;
  /** The reverb input, fed through `sendGain`; null: no send. */
  send?: AudioNode | null;
  /** The send level (Howler's shared send was 0.25). */
  sendGain?: number;
  /** Fetches and decodes the file (null on any failure). */
  decode: (ctx: AudioContext, url: string) => Promise<AudioBuffer | null>;
}

interface Playing {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/** The decoded file as a sound; null when it does not decode (the caller then plays the placeholder). */
export async function createFileSound(ctx: AudioContext, url: string, opts: { loop: boolean; volume: number }, route: FileSoundRoute): Promise<SoundLike | null> {
  const buf = await route.decode(ctx, url);
  if (!buf) return null;
  let vol = opts.volume;
  let looping = opts.loop;
  let rate = 1;
  const live = new Set<Playing>();
  const sendLevel = route.sendGain ?? 0.25;
  const duration = Number.isFinite(buf.duration) ? buf.duration : buf.length / (buf.sampleRate || 48000);
  const snd: SoundLike = {
    play: () => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = looping;
      src.playbackRate.value = rate;
      const gain = ctx.createGain();
      gain.gain.value = vol;
      src.connect(gain).connect(route.input);
      let sg: GainNode | null = null;
      if (route.send) {
        sg = ctx.createGain();
        sg.gain.value = sendLevel;
        gain.connect(sg).connect(route.send);
      }
      const p: Playing = { src, gain };
      live.add(p);
      src.onended = () => {
        live.delete(p);
        try {
          src.disconnect();
          gain.disconnect();
          sg?.disconnect();
        } catch {
          // already disconnected
        }
      };
      src.start();
    },
    stop: () => {
      for (const p of [...live]) {
        live.delete(p);
        try {
          p.src.stop();
        } catch {
          // never started
        }
      }
    },
    volume: (v?: number) => {
      if (v === undefined) return vol;
      vol = v;
      for (const p of live) p.gain.gain.value = v;
      return snd;
    },
    duration: () => duration,
    loop: (v?: boolean) => {
      if (v === undefined) return looping;
      looping = v;
      for (const p of live) p.src.loop = v;
      return snd;
    },
    rate: (v: number) => {
      rate = v;
      for (const p of live) p.src.playbackRate.value = v;
      return snd;
    },
    once: (event: string, fn: () => void) => {
      if (event === 'end') {
        const first = [...live][0];
        if (first) first.src.addEventListener('ended', fn, { once: true });
      }
      return snd;
    },
    unload: () => snd.stop(),
  };
  return snd;
}
