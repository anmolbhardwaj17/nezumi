// Auto checks for one audio file (P7-307): duration, loudness (LUFS), peak and clipping, leading and trailing silence.
// Uses ffprobe and ffmpeg when installed. Without them every file is reported as "unchecked" (never a pass).
import { spawnSync } from 'node:child_process';
import { parseFfmpegChecks, judgeAudio } from './elevenlabsLib.mjs';

let ffAvailable = null;
export function haveFfmpeg() {
  if (ffAvailable === null) ffAvailable = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0 && spawnSync('ffprobe', ['-version'], { encoding: 'utf8' }).status === 0;
  return ffAvailable;
}

/** Returns { durationSec, lufs, truePeakDb, leadingSilenceSec, trailingSilenceSec, verdict, flags }. */
export function analyzeFile(file) {
  if (!haveFfmpeg()) return { verdict: 'unchecked', flags: ['ffmpeg is not installed'] };
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { encoding: 'utf8' });
  const dur = Number(String(probe.stdout).trim());
  if (probe.status !== 0 || !Number.isFinite(dur)) return { verdict: 'fail', flags: ['unreadable file'] };
  const ff = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true,silencedetect=n=-45dB:d=0.1', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const m = { durationSec: Math.round(dur * 100) / 100, ...parseFfmpegChecks(ff.stderr, dur) };
  return { ...m, ...judgeAudio(m) };
}
