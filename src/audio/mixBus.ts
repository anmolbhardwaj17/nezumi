/**
 * P7-195: the mix buses. Every source plays into its channel's bus (a GainNode with the bus trim), and each bus goes into
 * the master bus (limiter, meter). On debug pages each bus also has an analyser, so the probe reads every bus's level
 * (`audio('state').buses`, `audio('buses', {window})`). The trims and the ducks are the mix Anmol retunes (decisions.md P7-195).
 *
 * The sliders stay on the sources (a slider at 0 skips the source): the trims sit on top of them, at the bus.
 */

/** The buses: the five channel sliders plus the shared reverb return. Delivered files that play through Howler (voice lines) go to `voice`. */
export type MixBus = 'music' | 'sfx' | 'voice' | 'chatter' | 'ambience' | 'reverb';
export const MIX_BUSES: readonly MixBus[] = ['music', 'sfx', 'voice', 'chatter', 'ambience', 'reverb'];

/**
 * Each bus's trim into the master (linear, before the limiter). With the default sliders (master 0.8, music 0.6, sfx 0.9,
 * voice 1, chatter 0.7, ambience 0.7) the six mix views read -24 to -14 dBFS RMS on the master (scenario `audio_mix`).
 */
export const BUS_TRIM: Readonly<Record<MixBus, number>> = { music: 5, sfx: 6, voice: 1.8, chatter: 1.8, ambience: 3.5, reverb: 4 };

/** dB of a linear gain (floor -120). */
export const gainDb = (g: number): number => (g > 0 ? Math.max(-120, 20 * Math.log10(g)) : -120);
