import type { ArticulationId } from '../engine/types';

export interface PhysicalVoiceTarget {
  ctx: AudioContext;
  dryBus: GainNode;
  reverbSend: GainNode | null;
  stereoWidth: number;
  breathNoiseBuffer?: AudioBuffer | null;
}

export interface PhysicalToneOptions {
  freq: number;
  type: OscillatorType;
  gain: number;
  attackSec: number;
  decaySec: number;
  cutoffHz: number;
  q?: number;
  pan?: number;
  startOffsetSec?: number;
  pitchStartRatio?: number;
  pitchDropSec?: number;
  cutoffEndHz?: number;
  filterType?: BiquadFilterType;
}

export interface PhysicalPianoOptions {
  freq: number;
  gain: number;
  decaySec: number;
  cutoffMult?: number;
  pan?: number;
  startOffsetSec?: number;
}

export interface PhysicalBowedStringOptions {
  instrument: 'cello' | 'violin';
  freq: number;
  gain: number;
  attackSec: number;
  decaySec: number;
  cutoffHz: number;
  pan: number;
  articulation: ArticulationId;
}

export interface PhysicalFluteOptions {
  freq: number;
  gain: number;
  attackSec: number;
  decaySec: number;
  cutoffHz: number;
  cutoffEndHz?: number;
  pan: number;
  articulation: ArticulationId;
}

export interface PhysicalFrenchHornOptions {
  freq: number;
  gain: number;
  attackSec: number;
  decaySec: number;
  cutoffHz: number;
  cutoffEndHz?: number;
  q?: number;
  pan: number;
  articulation: ArticulationId;
}

export interface PhysicalHarpOptions {
  freq: number;
  gain: number;
  decaySec: number;
  cutoffMult: number;
  pan: number;
  articulation: ArticulationId;
}

function clampFinite(
  val: number | undefined,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function safeOffset(val: number | undefined): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
}

function safeNow(ctx: AudioContext): number {
  return typeof ctx.currentTime === 'number' && Number.isFinite(ctx.currentTime) && ctx.currentTime >= 0
    ? ctx.currentTime
    : 0;
}

function clampPan(pan: number): number {
  return clampFinite(pan, -1, 1, 0);
}

function clampFreq(freq: number): number {
  return clampFinite(freq, 24, 16000, 440);
}

function clampCutoff(hz: number, minHz = 80, maxHz = 12000): number {
  const defaultHz = Math.max(minHz, Math.min(maxHz, 1000));
  return clampFinite(hz, minHz, maxHz, defaultHz);
}

function safeExpRamp(param: AudioParam | undefined, target: number, endTime: number): void {
  if (!param || !Number.isFinite(endTime)) return;
  const safeTarget = Math.max(0.0001, Number.isFinite(target) ? target : 0.0001);
  if (typeof param.exponentialRampToValueAtTime === 'function') {
    param.exponentialRampToValueAtTime(safeTarget, endTime);
  } else if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(safeTarget, endTime);
  }
}

function safeLinearRamp(param: AudioParam | undefined, target: number, endTime: number): void {
  if (!param || !Number.isFinite(endTime)) return;
  const safeTarget = Number.isFinite(target) ? target : 0;
  if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(safeTarget, endTime);
  } else if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(safeTarget, endTime);
  }
}

function routeToHall(
  target: PhysicalVoiceTarget,
  sourceNode: AudioNode,
  pan: number,
  atTime: number
): StereoPannerNode | null {
  const { ctx, dryBus, reverbSend, stereoWidth } = target;
  const width = Number.isFinite(stereoWidth) ? stereoWidth : 1;
  const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
  if (panner) {
    panner.pan.setValueAtTime(clampPan(pan * width), atTime);
    sourceNode.connect(panner);
    panner.connect(dryBus);
    if (reverbSend) {
      panner.connect(reverbSend);
    }
    return panner;
  }
  sourceNode.connect(dryBus);
  if (reverbSend) {
    sourceNode.connect(reverbSend);
  }
  return null;
}

/**
 * Pre-generates a deterministic 0.15s white-noise buffer for Concert Flute breath chiff.
 */
export function createBreathNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function') return null;
  try {
    const sr =
      typeof ctx.sampleRate === 'number' && Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0
        ? ctx.sampleRate
        : 44100;
    const length = Math.max(128, Math.floor(sr * 0.15));
    const noiseBuf = ctx.createBuffer(1, length, sr);
    if (noiseBuf && typeof noiseBuf.getChannelData === 'function') {
      const ch = noiseBuf.getChannelData(0);
      let seed = 0x51a7f319;
      for (let i = 0; i < ch.length; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        ch[i] = (seed / 0xffffffff) * 2 - 1;
      }
    }
    return noiseBuf;
  } catch {
    return null;
  }
}

export function playPhysicalTone(target: PhysicalVoiceTarget, opts: PhysicalToneOptions): void {
  const { ctx } = target;
  if (ctx.state !== 'running') return;
  if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

  const now = safeNow(ctx) + safeOffset(opts.startOffsetSec);
  const attack = clampFinite(opts.attackSec, 0.003, 5.0, 0.01);
  const decay = clampFinite(opts.decaySec, 0.03, 12.0, 0.25);
  const peakGain = clampFinite(opts.gain, 0.002, 0.45, 0.08);
  const targetFreq = clampFreq(opts.freq);

  const osc = ctx.createOscillator();
  osc.type = opts.type;
  const hasPitchDrop =
    typeof opts.pitchStartRatio === 'number' &&
    Number.isFinite(opts.pitchStartRatio) &&
    opts.pitchStartRatio > 0 &&
    opts.pitchStartRatio !== 1 &&
    typeof opts.pitchDropSec === 'number' &&
    Number.isFinite(opts.pitchDropSec) &&
    opts.pitchDropSec > 0;
  const startFreq = hasPitchDrop ? targetFreq * opts.pitchStartRatio! : targetFreq;
  if (hasPitchDrop && Number.isFinite(startFreq) && startFreq > 20) {
    osc.frequency.setValueAtTime(clampFreq(startFreq), now);
    const pitchEndAt = now + clampFinite(opts.pitchDropSec, 0.008, 2.0, 0.025);
    safeExpRamp(osc.frequency, targetFreq, pitchEndAt);
  } else {
    osc.frequency.setValueAtTime(targetFreq, now);
  }

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType ?? 'lowpass';
  const startCutoff = clampCutoff(opts.cutoffHz, 120, 12000);
  filter.frequency.setValueAtTime(startCutoff, now);
  if (
    typeof opts.cutoffEndHz === 'number' &&
    Number.isFinite(opts.cutoffEndHz) &&
    opts.cutoffEndHz > 0
  ) {
    const endCutoff = clampCutoff(opts.cutoffEndHz, 80, 12000);
    safeExpRamp(filter.frequency, endCutoff, now + Math.max(0.01, attack + decay));
  }
  const qVal = clampFinite(opts.q, 0.5, 6.0, 0.7);
  filter.Q.setValueAtTime(qVal, now);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(env.gain, peakGain, now + attack);
  safeExpRamp(env.gain, 0.0001, now + attack + decay);

  osc.connect(filter);
  filter.connect(env);
  const panner = routeToHall(target, env, opts.pan ?? 0, now);

  const stopAt = now + attack + decay + 0.02;
  let cleaned = false;
  osc.onended = () => {
    if (cleaned) return;
    cleaned = true;
    osc.disconnect();
    filter.disconnect();
    env.disconnect();
    panner?.disconnect();
  };
  osc.start(now);
  osc.stop(stopAt);
}

/**
 * Physical-Modeling Instrument 1: Chamber Piano
 * Dual detuned triangle unison strings + 2nd/3rd harmonic sine with crisp 4ms hammer
 * attack and velocity/register-sensitive lowpass decay sweep (3200 -> 650 Hz).
 */
export function playPhysicalPiano(target: PhysicalVoiceTarget, opts: PhysicalPianoOptions): void {
  const { ctx } = target;
  if (ctx.state !== 'running') return;
  if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

  const now = safeNow(ctx) + safeOffset(opts.startOffsetSec);
  const baseFreq = clampFreq(opts.freq);
  const attack = 0.004;
  const decay = clampFinite(opts.decaySec, 0.18, 12.0, 0.8);
  const peakGain = clampFinite(opts.gain, 0.002, 0.28, 0.08);
  const cutoffMult = clampFinite(opts.cutoffMult, 0.25, 2.5, 1.0);
  const stopAt = now + attack + decay + 0.03;

  // Dual detuned triangle unison strings (±2.6 cents)
  const oscA = ctx.createOscillator();
  oscA.type = 'triangle';
  oscA.frequency.setValueAtTime(clampFreq(baseFreq * 0.9985), now);

  const oscB = ctx.createOscillator();
  oscB.type = 'triangle';
  oscB.frequency.setValueAtTime(clampFreq(baseFreq * 1.0015), now);

  // 2nd & 3rd harmonic hammer shimmer (decays faster than fundamental)
  const harm2 = ctx.createOscillator();
  harm2.type = 'sine';
  harm2.frequency.setValueAtTime(clampFreq(baseFreq * 2), now);

  const harm3 = ctx.createOscillator();
  harm3.type = 'sine';
  harm3.frequency.setValueAtTime(clampFreq(baseFreq * 3), now);

  const harm2Gain = ctx.createGain();
  harm2Gain.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(harm2Gain.gain, peakGain * 0.28, now + attack);
  safeExpRamp(harm2Gain.gain, 0.0001, now + attack + Math.max(0.08, decay * 0.48));

  const harm3Gain = ctx.createGain();
  harm3Gain.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(harm3Gain.gain, peakGain * 0.11, now + attack);
  safeExpRamp(harm3Gain.gain, 0.0001, now + attack + Math.max(0.05, decay * 0.24));

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(bodyGain.gain, peakGain, now + attack);
  safeExpRamp(bodyGain.gain, 0.0001, now + attack + decay);

  // Velocity- & register-sensitive lowpass decay sweep (3200 -> 650 Hz)
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const startCut = clampCutoff(3200 * cutoffMult, 900, 4800);
  const endCut = clampCutoff(650 * cutoffMult, 280, 1400);
  filter.frequency.setValueAtTime(startCut, now);
  safeExpRamp(filter.frequency, endCut, now + attack + decay * 0.85);
  filter.Q.setValueAtTime(0.65, now);

  oscA.connect(bodyGain);
  oscB.connect(bodyGain);
  bodyGain.connect(filter);

  harm2.connect(harm2Gain);
  harm2Gain.connect(filter);

  harm3.connect(harm3Gain);
  harm3Gain.connect(filter);

  const panner = routeToHall(target, filter, opts.pan ?? -0.12, now);

  let cleaned = false;
  oscA.onended = () => {
    if (cleaned) return;
    cleaned = true;
    oscA.disconnect();
    oscB.disconnect();
    harm2.disconnect();
    harm3.disconnect();
    bodyGain.disconnect();
    harm2Gain.disconnect();
    harm3Gain.disconnect();
    filter.disconnect();
    panner?.disconnect();
  };

  oscB.start(now);
  harm2.start(now);
  harm3.start(now);
  oscA.start(now);

  oscB.stop(stopAt);
  harm2.stop(stopAt);
  harm3.stop(stopAt);
  oscA.stop(stopAt);
}

/**
 * Physical-Modeling Instrument 2: Bowed Ensemble Strings (Violin & Cello)
 * 3 slightly detuned sawtooth/triangle/sine ensemble oscillators + delayed 5.4 Hz
 * vibrato LFO + wooden body resonant peaking filter (440/950 Hz), plus
 * Pizzicato pitch-drop plucks & Con Sordino bandpass wooden bridge-mute formants.
 */
export function playPhysicalBowedString(
  target: PhysicalVoiceTarget,
  opts: PhysicalBowedStringOptions
): void {
  const { ctx } = target;
  if (ctx.state !== 'running') return;
  if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

  const baseFreq = clampFreq(opts.freq);
  const now = safeNow(ctx);
  const isCello = opts.instrument === 'cello';

  // Pizzicato: bright wooden pluck with pitch-drop & lowpass sweep (no vibrato LFO)
  if (opts.articulation === 'pizzicato') {
    const pizzDecay = clampFinite(opts.decaySec, 0.09, 4.0, 0.28);
    const pizzGain = clampFinite(opts.gain, 0.002, 0.32, 0.12);
    const pizzCutoff = clampCutoff(opts.cutoffHz, isCello ? 1200 : 2400, 12000);
    playPhysicalTone(target, {
      freq: baseFreq,
      type: 'triangle',
      gain: pizzGain,
      attackSec: 0.004,
      decaySec: pizzDecay,
      cutoffHz: pizzCutoff,
      cutoffEndHz: isCello ? 260 : 520,
      q: 1.15,
      pitchStartRatio: isCello ? 1.045 : 1.05,
      pitchDropSec: isCello ? 0.032 : 0.024,
      pan: opts.pan,
    });
    if (isCello) {
      playPhysicalTone(target, {
        freq: baseFreq,
        type: 'sine',
        gain: pizzGain * 0.72,
        attackSec: 0.004,
        decaySec: pizzDecay * 1.15,
        cutoffHz: 520,
        cutoffEndHz: 220,
        pitchStartRatio: 1.03,
        pitchDropSec: 0.025,
        pan: opts.pan,
      });
    }
    return;
  }

  const attack = clampFinite(opts.attackSec, 0.015, 3.0, 0.045);
  const decay = clampFinite(opts.decaySec, 0.08, 12.0, 0.6);
  const peakGain = clampFinite(opts.gain, 0.002, 0.32, 0.12);
  const stopAt = now + attack + decay + 0.03;

  // 3 detuned ensemble oscillators (silky triangle+sine lead + soft sawtooth bow shimmer on violin)
  const osc1 = ctx.createOscillator();
  osc1.type = isCello ? 'sawtooth' : 'triangle';
  osc1.frequency.setValueAtTime(clampFreq(baseFreq * (isCello ? 1.0 : 1.0)), now);

  const osc2 = ctx.createOscillator();
  osc2.type = isCello ? 'triangle' : 'sawtooth';
  osc2.frequency.setValueAtTime(clampFreq(baseFreq * (isCello ? 1.003 : 1.0022)), now);

  const osc3 = ctx.createOscillator();
  osc3.type = 'sine';
  osc3.frequency.setValueAtTime(clampFreq(baseFreq * (isCello ? 0.997 : 0.9982)), now);

  // Subtle delayed vibrato LFO (gentle ±3.5 cents on violin, ±5.5 cents on cello)
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(isCello ? 5.2 : 5.0, now);

  const lfoGain = ctx.createGain();
  const vibratoDepthHz = baseFreq * (isCello ? 0.0032 : 0.0021);
  const vibDelaySec = Math.min(0.32, attack + decay * 0.38);
  lfoGain.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(lfoGain.gain, vibratoDepthHz, now + vibDelaySec);
  lfo.connect(lfoGain);
  lfoGain.connect(osc1.frequency);
  lfoGain.connect(osc2.frequency);
  lfoGain.connect(osc3.frequency);

  // Sub-mix gains so bowed strings stay warm and silky without sawtooth buzz
  const mix1 = ctx.createGain();
  mix1.gain.setValueAtTime(isCello ? 0.28 : 0.48, now);
  const mix2 = ctx.createGain();
  mix2.gain.setValueAtTime(isCello ? 0.44 : 0.16, now);
  const mix3 = ctx.createGain();
  mix3.gain.setValueAtTime(isCello ? 0.42 : 0.38, now);

  // Wooden body resonant peaking filter (440 Hz cello / warm 680 Hz violin)
  const bodyFilter = ctx.createBiquadFilter();
  bodyFilter.type = 'peaking';
  bodyFilter.frequency.setValueAtTime(isCello ? 440 : 680, now);
  bodyFilter.Q.setValueAtTime(isCello ? 1.4 : 1.1, now);
  if (bodyFilter.gain && typeof bodyFilter.gain.setValueAtTime === 'function') {
    bodyFilter.gain.setValueAtTime(
      opts.articulation === 'con_sordino' ? 1.4 : isCello ? 3.8 : 1.8,
      now
    );
  }

  // Warm lowpass tone shaping
  const lpFilter = ctx.createBiquadFilter();
  lpFilter.type = 'lowpass';
  lpFilter.frequency.setValueAtTime(clampCutoff(opts.cutoffHz, 220, 4200), now);
  lpFilter.Q.setValueAtTime(0.7, now);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(env.gain, peakGain, now + attack);
  safeExpRamp(env.gain, 0.0001, now + attack + decay);

  osc1.connect(mix1);
  osc2.connect(mix2);
  osc3.connect(mix3);
  mix1.connect(bodyFilter);
  mix2.connect(bodyFilter);
  mix3.connect(bodyFilter);
  bodyFilter.connect(lpFilter);
  lpFilter.connect(env);

  const panner = routeToHall(target, env, opts.pan, now);

  let cleaned = false;
  osc1.onended = () => {
    if (cleaned) return;
    cleaned = true;
    osc1.disconnect();
    osc2.disconnect();
    osc3.disconnect();
    lfo.disconnect();
    lfoGain.disconnect();
    mix1.disconnect();
    mix2.disconnect();
    mix3.disconnect();
    bodyFilter.disconnect();
    lpFilter.disconnect();
    env.disconnect();
    panner?.disconnect();
  };

  osc2.start(now);
  osc3.start(now);
  lfo.start(now);
  osc1.start(now);

  osc2.stop(stopAt);
  osc3.stop(stopAt);
  lfo.stop(stopAt);
  osc1.stop(stopAt);

  // Con Sordino adds authentic wooden bridge-mute bandpass formant layer
  if (opts.articulation === 'con_sordino') {
    playPhysicalTone(target, {
      freq: baseFreq,
      type: 'sawtooth',
      gain: peakGain * (isCello ? 0.45 : 0.52),
      attackSec: attack + 0.005,
      decaySec: decay,
      cutoffHz: isCello ? 440 : 1050,
      filterType: 'bandpass',
      q: isCello ? 2.4 : 2.6,
      pan: opts.pan,
    });
  }
}

/**
 * Physical-Modeling Instrument 3: Concert Flute
 * Pure sine + quiet 2nd harmonic + subtle filtered white-noise breath chiff
 * (0.15s deterministic buffer through bandpass at note freq) + 5.0 Hz vibrato.
 */
export function playPhysicalFlute(target: PhysicalVoiceTarget, opts: PhysicalFluteOptions): void {
  const { ctx, breathNoiseBuffer } = target;
  if (ctx.state !== 'running') return;
  if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

  const baseFreq = clampFreq(opts.freq);
  const now = safeNow(ctx);
  const attack = clampFinite(opts.attackSec, 0.006, 3.0, 0.036);
  const decay = clampFinite(opts.decaySec, 0.06, 12.0, 0.5);
  const peakGain = clampFinite(opts.gain, 0.002, 0.25, 0.08);
  const stopAt = now + attack + decay + 0.025;
  const isStaccato = opts.articulation === 'pizzicato';

  const osc1 = ctx.createOscillator();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(baseFreq, now);

  const osc2 = ctx.createOscillator();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(clampFreq(baseFreq * 2), now);

  const harmGain = ctx.createGain();
  harmGain.gain.setValueAtTime(opts.articulation === 'con_sordino' ? 0.1 : 0.18, now);

  // Gentle 5.0 Hz vibrato LFO on sustained flute tones
  let lfo: OscillatorNode | null = null;
  let lfoGain: GainNode | null = null;
  if (!isStaccato) {
    lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.0, now);
    lfoGain = ctx.createGain();
    const vibHz = baseFreq * 0.003; // ~5.2 cents
    lfoGain.gain.setValueAtTime(0.0001, now);
    safeLinearRamp(lfoGain.gain, vibHz, now + Math.min(0.24, attack + decay * 0.35));
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
  }

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(clampCutoff(opts.cutoffHz, 400, 5200), now);
  if (typeof opts.cutoffEndHz === 'number' && Number.isFinite(opts.cutoffEndHz) && opts.cutoffEndHz > 0) {
    safeExpRamp(filter.frequency, clampCutoff(opts.cutoffEndHz, 300, 4800), now + attack + decay);
  }
  filter.Q.setValueAtTime(0.6, now);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(env.gain, peakGain, now + attack);
  safeExpRamp(env.gain, 0.0001, now + attack + decay);

  osc1.connect(filter);
  osc2.connect(harmGain);
  harmGain.connect(filter);
  filter.connect(env);

  const panner = routeToHall(target, env, opts.pan, now);

  let cleaned = false;
  osc1.onended = () => {
    if (cleaned) return;
    cleaned = true;
    osc1.disconnect();
    osc2.disconnect();
    harmGain.disconnect();
    lfo?.disconnect();
    lfoGain?.disconnect();
    filter.disconnect();
    env.disconnect();
    panner?.disconnect();
  };

  osc2.start(now);
  lfo?.start(now);
  osc1.start(now);

  osc2.stop(stopAt);
  lfo?.stop(stopAt);
  osc1.stop(stopAt);

  // Subtle filtered white-noise breath chiff at note onset
  if (breathNoiseBuffer && typeof ctx.createBufferSource === 'function') {
    const noise = ctx.createBufferSource();
    noise.buffer = breathNoiseBuffer;

    const chiffFilter = ctx.createBiquadFilter();
    chiffFilter.type = 'bandpass';
    chiffFilter.frequency.setValueAtTime(clampCutoff(baseFreq, 300, 4800), now);
    chiffFilter.Q.setValueAtTime(4.2, now);

    const chiffEnv = ctx.createGain();
    const chiffPeak = Math.min(0.032, peakGain * (isStaccato ? 0.34 : 0.24));
    const chiffDur = Math.min(0.11, Math.max(0.045, attack + 0.065));
    chiffEnv.gain.setValueAtTime(0.0001, now);
    safeLinearRamp(chiffEnv.gain, chiffPeak, now + 0.008);
    safeExpRamp(chiffEnv.gain, 0.0001, now + chiffDur);

    noise.connect(chiffFilter);
    chiffFilter.connect(chiffEnv);
    const chiffPanner = routeToHall(target, chiffEnv, opts.pan, now);

    let noiseCleaned = false;
    noise.onended = () => {
      if (noiseCleaned) return;
      noiseCleaned = true;
      noise.disconnect();
      chiffFilter.disconnect();
      chiffEnv.disconnect();
      chiffPanner?.disconnect();
    };

    noise.start(now);
    noise.stop(now + chiffDur + 0.015);
  }
}

/**
 * Physical-Modeling Instrument 4: French Horn
 * Warm 1:1 FM brass swell (carrier + 1:1 modulator whose modulation depth blooms
 * dynamically with the swell envelope, creating warm brass harmonics).
 */
export function playPhysicalFrenchHorn(
  target: PhysicalVoiceTarget,
  opts: PhysicalFrenchHornOptions
): void {
  const { ctx } = target;
  if (ctx.state !== 'running') return;
  if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

  const baseFreq = clampFreq(opts.freq);
  const now = safeNow(ctx);
  const attack = clampFinite(opts.attackSec, 0.015, 3.0, 0.07);
  const decay = clampFinite(opts.decaySec, 0.08, 12.0, 0.8);
  const peakGain = clampFinite(opts.gain, 0.002, 0.28, 0.12);
  const stopAt = now + attack + decay + 0.03;

  const carrier = ctx.createOscillator();
  carrier.type = 'sine';
  carrier.frequency.setValueAtTime(baseFreq, now);

  // 1:1 FM modulator whose depth blooms dynamically with the brass swell
  const mod = ctx.createOscillator();
  mod.type = 'sine';
  mod.frequency.setValueAtTime(baseFreq, now);

  const modGain = ctx.createGain();
  const bloomIndex =
    opts.articulation === 'con_sordino' ? 0.34 : opts.articulation === 'pizzicato' ? 0.48 : 0.68;
  const modStart = baseFreq * 0.08;
  const modPeak = baseFreq * bloomIndex;
  const modTail = baseFreq * 0.16;
  const bloomAt = Math.min(now + attack * 1.15, now + attack + decay * 0.5);
  modGain.gain.setValueAtTime(modStart, now);
  safeLinearRamp(modGain.gain, modPeak, bloomAt);
  safeExpRamp(modGain.gain, Math.max(1, modTail), now + attack + decay);

  mod.connect(modGain);
  modGain.connect(carrier.frequency);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(clampCutoff(opts.cutoffHz, 220, 2200), now);
  if (typeof opts.cutoffEndHz === 'number' && Number.isFinite(opts.cutoffEndHz) && opts.cutoffEndHz > 0) {
    safeExpRamp(filter.frequency, clampCutoff(opts.cutoffEndHz, 180, 1800), now + attack + decay);
  }
  filter.Q.setValueAtTime(clampFinite(opts.q, 0.5, 6.0, 0.85), now);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(env.gain, peakGain, now + attack);
  safeExpRamp(env.gain, 0.0001, now + attack + decay);

  carrier.connect(filter);
  filter.connect(env);
  const panner = routeToHall(target, env, opts.pan, now);

  let cleaned = false;
  carrier.onended = () => {
    if (cleaned) return;
    cleaned = true;
    carrier.disconnect();
    mod.disconnect();
    modGain.disconnect();
    filter.disconnect();
    env.disconnect();
    panner?.disconnect();
  };

  mod.start(now);
  carrier.start(now);

  mod.stop(stopAt);
  carrier.stop(stopAt);
}

/**
 * Physical-Modeling Instrument 5: Orchestral Harp
 * Bright 3ms pluck envelope, rapid lowpass filter sweep (3600 -> 500 Hz),
 * and sparkling 2nd-harmonic overtone pluck shimmer.
 */
export function playPhysicalHarp(target: PhysicalVoiceTarget, opts: PhysicalHarpOptions): void {
  const { ctx } = target;
  if (ctx.state !== 'running') return;
  if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

  const baseFreq = clampFreq(opts.freq);
  const now = safeNow(ctx);
  const attack = opts.articulation === 'con_sordino' ? 0.014 : 0.003;
  const decay = clampFinite(opts.decaySec, 0.12, 12.0, 0.6);
  const peakGain = clampFinite(opts.gain, 0.002, 0.24, 0.09);
  const cutoffMult = clampFinite(opts.cutoffMult, 0.25, 2.5, 1.0);
  const stopAt = now + attack + decay + 0.025;

  const fund = ctx.createOscillator();
  fund.type = 'triangle';
  fund.frequency.setValueAtTime(baseFreq, now);

  const overtone = ctx.createOscillator();
  overtone.type = 'sine';
  overtone.frequency.setValueAtTime(clampFreq(baseFreq * 2), now);

  const overtoneEnv = ctx.createGain();
  overtoneEnv.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(
    overtoneEnv.gain,
    peakGain * (opts.articulation === 'con_sordino' ? 0.16 : 0.3),
    now + attack
  );
  safeExpRamp(overtoneEnv.gain, 0.0001, now + attack + Math.max(0.06, decay * 0.42));

  const fundEnv = ctx.createGain();
  fundEnv.gain.setValueAtTime(0.0001, now);
  safeLinearRamp(fundEnv.gain, peakGain, now + attack);
  safeExpRamp(fundEnv.gain, 0.0001, now + attack + decay);

  const startHz =
    opts.articulation === 'con_sordino'
      ? 1500 * cutoffMult
      : opts.articulation === 'pizzicato'
        ? 2900 * cutoffMult
        : 3600 * cutoffMult;
  const endHz = opts.articulation === 'pizzicato' ? 680 : 500;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(clampCutoff(startHz, 400, 5200), now);
  safeExpRamp(filter.frequency, clampCutoff(endHz, 260, 1400), now + attack + decay * 0.85);
  filter.Q.setValueAtTime(0.85, now);

  fund.connect(fundEnv);
  fundEnv.connect(filter);
  overtone.connect(overtoneEnv);
  overtoneEnv.connect(filter);

  const panner = routeToHall(target, filter, opts.pan, now);

  let cleaned = false;
  fund.onended = () => {
    if (cleaned) return;
    cleaned = true;
    fund.disconnect();
    overtone.disconnect();
    fundEnv.disconnect();
    overtoneEnv.disconnect();
    filter.disconnect();
    panner?.disconnect();
  };

  overtone.start(now);
  fund.start(now);

  overtone.stop(stopAt);
  fund.stop(stopAt);
}
