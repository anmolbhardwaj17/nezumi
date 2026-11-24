import type { AudioFormat } from './variants';

/**
 * P7-198: which compressed twin of a delivered audio file this browser plays. Opus in WebM is the small one; the test is a
 * real decode of a 60 ms Opus WebM clip in an OfflineAudioContext (canPlayType alone is not enough: Safari has said yes to
 * WebM in a media element while decodeAudioData refused it). AAC in m4a is the fallback (Safari), then the delivered file.
 * An OfflineAudioContext needs no user gesture and plays nothing.
 */

/** 60 ms of a 440 Hz tone, Opus 16 kbps mono in WebM (made with ffmpeg; 715 bytes). */
const PROBE_WEBM = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAKbEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEwTbuMU6uEHFO7a1OsggKF7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiEBRAAAAAAAAFlSua+WuAQAAAAAAAFzXgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhkFfT1BVU1aqg2MuoFa7hATEtACDgQLhkZ+BAbWIQOdwAAAAAABiZIEQY6KTT3B1c0hlYWQBATgBgLsAAAAAABJUw2fSc3PPY8CLY8WIAAAAAAAAAAFnyJlFo4dFTkNPREVSRIeMTGF2YyBsaWJvcHVzZ8iiRaOIRFVSQVRJT05Eh5QwMDowMDowMC4wNjgwMDAwMDAAAB9DtnVA+OeBAKPJgQAAgHiCAbdsRyTqAkZv+rYDjIE01uheAesbsV7vyXgY8gqzIUHM0aaf4Yqbhp1rgeoEnutAiitHUCgJ0EZTAHRNtp96w/QA+aO7gQAVgHijP/esmIUDXCYKq/9BWhBGlWLEshfZmQ/4kInyFUKAYtc3lraT73uxS0/LieSYdxWX7w6U6eWjuoEAKYB4m6MSUUUArOPVrMzh3HmcJQPHk4bTYOKcpp4I3eQRvjOjXdyfxKljm1KVrk3Xss/l/T6UKYugr6GmgQA9AHiDyN8Fr/jX5TpkibkT664gnsRy1TUD4SXd97K4fQWQYmd1ooQAzf5gHFO7a5G7j7OBALeK94EB8YIBh/CBAw==';

export interface FormatProbeEnv {
  decode?: (bytes: ArrayBuffer) => Promise<unknown>;
  canPlay?: (type: string) => string;
}

function defaultEnv(): FormatProbeEnv {
  const Offline = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext ?? (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const audio = typeof document !== 'undefined' ? document.createElement('audio') : null;
  return {
    ...(Offline ? { decode: (b: ArrayBuffer) => new Offline(1, 1, 48000).decodeAudioData(b) } : {}),
    ...(audio ? { canPlay: (t: string) => audio.canPlayType(t) } : {}),
  };
}

/** Resolves the format to fetch: 'webm' when the probe clip decodes, else 'm4a' when AAC is playable, else null. Never throws. */
export async function probeAudioFormat(env: FormatProbeEnv = defaultEnv(), timeoutMs = 2000): Promise<AudioFormat> {
  if (env.decode) {
    try {
      const bin = atob(PROBE_WEBM);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const ok = await Promise.race([
        env.decode(bytes.buffer).then(
          () => true,
          () => false,
        ),
        new Promise<boolean>((r) => setTimeout(() => r(false), timeoutMs)),
      ]);
      if (ok) return 'webm';
    } catch {
      /* no decoder for it */
    }
  }
  try {
    if (env.canPlay && /^(maybe|probably)$/.test(env.canPlay('audio/mp4; codecs="mp4a.40.2"'))) return 'm4a';
  } catch {
    /* no media element */
  }
  return null;
}
