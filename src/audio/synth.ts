import {
  ARTICULATIONS,
  CHAIRS,
  ERAS,
  ETUDES,
  ETUDE_ORDER,
  FORMS,
  HALLS,
  MODES,
  MOTIFS,
  PIECES,
  VOICE_ORDER,
  getFormVoiceSteps,
} from '../engine/data';
import { getEraDef } from '../engine/sim';
import type {
  ArticulationId,
  ChairId,
  FormId,
  GameState,
  HallId,
  ModeDef,
  ModeId,
  MotifId,
  PieceId,
  VoiceId,
} from '../engine/types';
import {
  type PieceNoteEvent,
  getPieceChordRoot,
  getPiecePhraseGain,
  getPiecePianoEvent,
  getPieceScaleSemitones,
  getPieceStepCount,
  getPieceTonicMidi,
  getPieceVoiceEvent,
  getPieceVoiceSteps,
} from './repertoire';

export interface OrchestraSynth {
  setEnabled(on: boolean): Promise<void>;
  isEnabled(): boolean;
  setHall(hallId: HallId): void;
  triggerStep(step: number, measure: number, state: GameState): void;
  playPremiereChord(mode: ModeId, hallId?: HallId): void;
  playEtudeCadence(mode: ModeId, hallId?: HallId): void;
  suspend(): Promise<void>;
  resume(): Promise<void>;
}

interface ToneOptions {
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

const VOICE_PAN: Record<VoiceId | 'piano', number> = {
  violin: -0.52,
  flute: -0.22,
  harp: -0.35,
  piano: -0.08,
  metronome: 0.0,
  horn: 0.32,
  cello: 0.5,
};

const PREMIERE_PANS = [-0.4, -0.2, 0, 0.2, 0.4] as const;
const TAP_GAINS = [0.32, 0.27, 0.23, 0.19] as const;
const TAP_PANS = [-0.65, 0.65, -0.38, 0.38] as const;

function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-1, Math.min(1, pan));
}

function clampFreq(freq: number): number {
  if (!Number.isFinite(freq)) return 440;
  return Math.max(24, Math.min(16000, freq));
}

function clampCutoff(hz: number, minHz = 80, maxHz = 12000): number {
  if (!Number.isFinite(hz)) return 1000;
  return Math.max(minHz, Math.min(maxHz, hz));
}

function safeExpRamp(param: AudioParam | undefined, target: number, endTime: number): void {
  if (!param) return;
  const safeTarget = Math.max(0.0001, Number.isFinite(target) ? target : 0.0001);
  if (typeof param.exponentialRampToValueAtTime === 'function') {
    param.exponentialRampToValueAtTime(safeTarget, endTime);
  } else if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(safeTarget, endTime);
  }
}

function safeLinearRamp(param: AudioParam | undefined, target: number, endTime: number): void {
  if (!param) return;
  const safeTarget = Number.isFinite(target) ? target : 0;
  if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(safeTarget, endTime);
  } else if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(safeTarget, endTime);
  }
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function scaleMidi(
  tonicMidi: number,
  scale: readonly number[],
  degree: number,
  octaveOffset = 0
): number {
  const baseLength = Math.max(1, scale.length - 1);
  const normalized = ((degree % baseLength) + baseLength) % baseLength;
  const octaveShift = Math.floor(degree / baseLength) + octaveOffset;
  return tonicMidi + (scale[normalized] ?? 0) + octaveShift * 12;
}

function modeScaleMidi(mode: ModeDef, degree: number, octaveOffset = 0): number {
  return scaleMidi(mode.tonicMidi, mode.scaleSemitones, degree, octaveOffset);
}

const CANON_SUBJECT = [0, 2, 4, 5, 4, 2, 3, 1] as const;
const CANON_HARP = [7, 5, 4, 2] as const;

const PASSACAGLIA_BASS = [0, -1, -2, -3] as const;
const PASSACAGLIA_VIOLIN: readonly (readonly number[])[] = [
  [0, 2],
  [2, 4, 5, 4],
  [2, 4, 6, 4, 5, 3, 4, 2],
  [4, 5, 6, 4, 2, 3, 4, 1],
];
const PASSACAGLIA_FLUTE_ODD = [7, 6, 5, 4] as const;
const PASSACAGLIA_HARP = [0, 4, 7] as const;

const PHASE_CELLO = [0, 4, 2, 0, 4, 2] as const;
const PHASE_VIOLIN = [0, 2, 4, 2, 0, 2, 4, 5] as const;
const PHASE_FLUTE = [4, 6, 7, 6, 4] as const;
const PHASE_HARP = [2, 4, 7, 9] as const;

const INVERSION_PATTERN = [7, 5, 4, 2] as const;
const CADENCE_DEGREES = [0, 4, 7] as const;
const CADENCE_OCTAVES = [0, 0, 1] as const;
const CADENCE_PANS = [-0.25, 0, 0.25] as const;

export function getActiveArticulation(state: GameState): ArticulationId {
  return state?.articulation && ARTICULATIONS[state.articulation] ? state.articulation : 'arco';
}

export function isChairEngaged(state: GameState, chairId: ChairId): boolean {
  const def = CHAIRS[chairId];
  if (!def) return false;
  const unlocked = Array.isArray(state.unlockedChairs) && state.unlockedChairs.includes(chairId);
  const active = Array.isArray(state.activeChairs) && state.activeChairs.includes(chairId);
  const parentLevel = state.voices?.[def.voiceId] ?? 0;
  return unlocked && active && Number.isFinite(parentLevel) && parentLevel >= 1;
}

export function isMotifEngaged(state: GameState, motifId: MotifId): boolean {
  if (!MOTIFS[motifId] || state.activeMotif !== motifId) return false;
  if (!Array.isArray(state.completedEtudes)) return false;
  return ETUDE_ORDER.some(
    (etudeId) => state.completedEtudes.includes(etudeId) && ETUDES[etudeId]?.motifId === motifId
  );
}

export function createOrchestraSynth(): OrchestraSynth {
  let enabled = false;
  let currentHallId: HallId = 'cedar_salon';
  let ctx: AudioContext | null = null;
  let dryBus: GainNode | null = null;
  let masterGain: GainNode | null = null;
  let masterFilter: BiquadFilterNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let reverbSend: GainNode | null = null;
  let reverbDamping: BiquadFilterNode | null = null;
  let tapDelays: DelayNode[] = [];
  let tapFeedbackGains: GainNode[] = [];
  let breathNoiseBuffer: AudioBuffer | null = null;

  function applyHall(hallId: HallId): void {
    const hall = HALLS[hallId] ?? HALLS.cedar_salon;
    if (!ctx || !reverbSend || !reverbDamping) return;
    const now = ctx.currentTime;
    reverbSend.gain.setTargetAtTime(hall.reverbWet, now, 0.08);
    reverbDamping.frequency.setTargetAtTime(hall.reverbDampingHz, now, 0.08);
    const fbPerTap = Math.min(0.62, Math.max(0, hall.reverbFeedback)) / 4;
    for (let i = 0; i < tapDelays.length; i++) {
      tapDelays[i].delayTime.setTargetAtTime(hall.tapDelaysSec[i], now, 0.1);
      tapFeedbackGains[i].gain.setTargetAtTime(fbPerTap, now, 0.08);
    }
  }

  function ensureContext(): AudioContext | null {
    if (ctx) return ctx;
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) return null;

    try {
      const created = new AudioCtx();
      const dry = created.createGain();
      dry.gain.value = 1.0;

      const gain = created.createGain();
      gain.gain.value = 0.34;

      const comp = created.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.008;
      comp.release.value = 0.2;

      const filter = created.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 4200;
      filter.Q.value = 0.55;

      dry.connect(gain);
      gain.connect(comp);
      comp.connect(filter);
      filter.connect(created.destination);

      const delays: DelayNode[] = [];
      const feedbacks: GainNode[] = [];
      let sendNode: GainNode | null = null;
      let dampingNode: BiquadFilterNode | null = null;

      if (typeof created.createDelay === 'function') {
        const hall = HALLS[currentHallId] ?? HALLS.cedar_salon;
        sendNode = created.createGain();
        sendNode.gain.value = hall.reverbWet;

        dampingNode = created.createBiquadFilter();
        dampingNode.type = 'lowpass';
        dampingNode.frequency.value = hall.reverbDampingHz;
        dampingNode.Q.value = 0.5;

        sendNode.connect(dampingNode);

        const fbPerTap = Math.min(0.62, Math.max(0, hall.reverbFeedback)) / 4;
        const canPan = typeof created.createStereoPanner === 'function';

        for (let i = 0; i < 4; i++) {
          const delay = created.createDelay(0.5);
          delay.delayTime.value = hall.tapDelaysSec[i];

          const tapGain = created.createGain();
          tapGain.gain.value = TAP_GAINS[i];

          const fbGain = created.createGain();
          fbGain.gain.value = fbPerTap;

          dampingNode.connect(delay);
          delay.connect(tapGain);
          if (canPan) {
            const tapPan = created.createStereoPanner();
            tapPan.pan.value = TAP_PANS[i];
            tapGain.connect(tapPan);
            tapPan.connect(gain);
          } else {
            tapGain.connect(gain);
          }
          delay.connect(fbGain);
          fbGain.connect(dampingNode);

          delays.push(delay);
          feedbacks.push(fbGain);
        }
      }

      // Pre-generate 0.15s deterministic white noise buffer for Concert Flute breath chiff
      let noiseBuf: AudioBuffer | null = null;
      if (typeof created.createBuffer === 'function') {
        try {
          const sr =
            typeof created.sampleRate === 'number' &&
            Number.isFinite(created.sampleRate) &&
            created.sampleRate > 0
              ? created.sampleRate
              : 44100;
          const length = Math.max(128, Math.floor(sr * 0.15));
          noiseBuf = created.createBuffer(1, length, sr);
          if (noiseBuf && typeof noiseBuf.getChannelData === 'function') {
            const ch = noiseBuf.getChannelData(0);
            let seed = 0x51a7f319;
            for (let i = 0; i < ch.length; i++) {
              seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
              ch[i] = (seed / 0xffffffff) * 2 - 1;
            }
          }
        } catch {
          noiseBuf = null;
        }
      }

      ctx = created;
      dryBus = dry;
      masterGain = gain;
      compressor = comp;
      masterFilter = filter;
      reverbSend = sendNode;
      reverbDamping = dampingNode;
      tapDelays = delays;
      tapFeedbackGains = feedbacks;
      breathNoiseBuffer = noiseBuf;
      return created;
    } catch {
      return null;
    }
  }

  function routeToHall(
    activeCtx: AudioContext,
    sourceNode: AudioNode,
    pan: number,
    atTime: number
  ): StereoPannerNode | null {
    if (!dryBus) return null;
    const hall = HALLS[currentHallId] ?? HALLS.cedar_salon;
    const panner =
      typeof activeCtx.createStereoPanner === 'function' ? activeCtx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(clampPan(pan * hall.stereoWidth), atTime);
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

  function playTone(opts: ToneOptions): void {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return;
    if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

    const now = ctx.currentTime + (opts.startOffsetSec ?? 0);
    const attack = Math.max(0.003, opts.attackSec);
    const decay = Math.max(0.03, opts.decaySec);
    const peakGain = Math.max(0.002, Math.min(0.45, opts.gain));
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
      const pitchEndAt = now + Math.max(0.008, opts.pitchDropSec!);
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
    const qVal =
      typeof opts.q === 'number' && Number.isFinite(opts.q)
        ? Math.max(0.5, Math.min(6.0, opts.q))
        : 0.7;
    filter.Q.setValueAtTime(qVal, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    safeLinearRamp(env.gain, peakGain, now + attack);
    safeExpRamp(env.gain, 0.0001, now + attack + decay);

    osc.connect(filter);
    filter.connect(env);
    const panner = routeToHall(ctx, env, opts.pan ?? 0, now);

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

  // ---------------------------------------------------------------------------
  // Physical-Modeling Instrument 1: Chamber Piano
  // Dual detuned triangle + 2nd/3rd harmonic sine with crisp 4ms hammer attack,
  // velocity-sensitive lowpass decay sweep (3200 -> 650 Hz), natural sustain tail.
  // ---------------------------------------------------------------------------
  function playPianoNote(
    freq: number,
    gain: number,
    decaySec: number,
    cutoffMult = 1.0,
    pan = VOICE_PAN.piano,
    startOffsetSec = 0
  ): void {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return;
    if (!Number.isFinite(freq) || freq <= 20) return;

    const now = ctx.currentTime + startOffsetSec;
    const baseFreq = clampFreq(freq);
    const attack = 0.004;
    const decay = Math.max(0.18, decaySec);
    const peakGain = Math.max(0.002, Math.min(0.28, gain));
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

    const panner = routeToHall(ctx, filter, pan, now);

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

  // ---------------------------------------------------------------------------
  // Physical-Modeling Instrument 2: Bowed Strings (Violin & Cello)
  // 3 slightly detuned sawtooth+triangle ensemble oscillators + delayed 5.4 Hz
  // vibrato LFO (±4-8 cents) + wooden body resonant peaking filter (440/950 Hz).
  // ---------------------------------------------------------------------------
  function playBowedString(opts: {
    instrument: 'cello' | 'violin';
    freq: number;
    gain: number;
    attackSec: number;
    decaySec: number;
    cutoffHz: number;
    pan: number;
    articulation: ArticulationId;
  }): void {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return;
    if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

    const baseFreq = clampFreq(opts.freq);
    const now = ctx.currentTime;
    const isCello = opts.instrument === 'cello';

    // Pizzicato: bright wooden pluck with pitch-drop & lowpass sweep (no vibrato LFO)
    if (opts.articulation === 'pizzicato') {
      const pizzDecay = Math.max(0.09, opts.decaySec);
      playTone({
        freq: baseFreq,
        type: 'triangle',
        gain: opts.gain,
        attackSec: 0.004,
        decaySec: pizzDecay,
        cutoffHz: isCello ? Math.max(1200, opts.cutoffHz) : Math.max(2400, opts.cutoffHz),
        cutoffEndHz: isCello ? 260 : 520,
        q: 1.15,
        pitchStartRatio: isCello ? 1.045 : 1.05,
        pitchDropSec: isCello ? 0.032 : 0.024,
        pan: opts.pan,
      });
      if (isCello) {
        playTone({
          freq: baseFreq,
          type: 'sine',
          gain: opts.gain * 0.72,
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

    const attack = Math.max(0.015, opts.attackSec);
    const decay = Math.max(0.08, opts.decaySec);
    const peakGain = Math.max(0.002, Math.min(0.32, opts.gain));
    const stopAt = now + attack + decay + 0.03;

    // 3 detuned ensemble oscillators
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(clampFreq(baseFreq * (isCello ? 1.0 : 0.9975)), now);

    const osc2 = ctx.createOscillator();
    osc2.type = isCello ? 'triangle' : 'sawtooth';
    osc2.frequency.setValueAtTime(clampFreq(baseFreq * (isCello ? 1.003 : 1.0025)), now);

    const osc3 = ctx.createOscillator();
    osc3.type = isCello ? 'sine' : 'triangle';
    osc3.frequency.setValueAtTime(clampFreq(baseFreq * (isCello ? 0.997 : 1.0)), now);

    // Subtle delayed 5.4 Hz vibrato LFO (±5-7 cents)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.4, now);

    const lfoGain = ctx.createGain();
    const vibratoDepthHz = baseFreq * (isCello ? 0.0032 : 0.0042); // ~5.5 - 7.2 cents
    const vibDelaySec = Math.min(0.28, attack + decay * 0.35);
    lfoGain.gain.setValueAtTime(0.0001, now);
    safeLinearRamp(lfoGain.gain, vibratoDepthHz, now + vibDelaySec);
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfoGain.connect(osc2.frequency);
    lfoGain.connect(osc3.frequency);

    // Sub-mix gains so sawtooth bows stay warm and silky
    const mix1 = ctx.createGain();
    mix1.gain.setValueAtTime(isCello ? 0.28 : 0.34, now);
    const mix2 = ctx.createGain();
    mix2.gain.setValueAtTime(isCello ? 0.44 : 0.32, now);
    const mix3 = ctx.createGain();
    mix3.gain.setValueAtTime(isCello ? 0.42 : 0.44, now);

    // Wooden body resonant peaking filter (440 Hz cello / 950 Hz violin)
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'peaking';
    bodyFilter.frequency.setValueAtTime(isCello ? 440 : 950, now);
    bodyFilter.Q.setValueAtTime(1.4, now);
    if (bodyFilter.gain && typeof bodyFilter.gain.setValueAtTime === 'function') {
      bodyFilter.gain.setValueAtTime(opts.articulation === 'con_sordino' ? 2.0 : 4.2, now);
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

    const panner = routeToHall(ctx, env, opts.pan, now);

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
      playTone({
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

  // ---------------------------------------------------------------------------
  // Physical-Modeling Instrument 3: Concert Flute
  // Pure sine + quiet 2nd harmonic + subtle filtered white-noise breath chiff
  // (0.15s pre-generated buffer through bandpass at note freq) + 5 Hz vibrato.
  // ---------------------------------------------------------------------------
  function playConcertFlute(opts: {
    freq: number;
    gain: number;
    attackSec: number;
    decaySec: number;
    cutoffHz: number;
    cutoffEndHz?: number;
    pan: number;
    articulation: ArticulationId;
  }): void {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return;
    if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

    const baseFreq = clampFreq(opts.freq);
    const now = ctx.currentTime;
    const attack = Math.max(0.006, opts.attackSec);
    const decay = Math.max(0.06, opts.decaySec);
    const peakGain = Math.max(0.002, Math.min(0.25, opts.gain));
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
    if (typeof opts.cutoffEndHz === 'number' && Number.isFinite(opts.cutoffEndHz)) {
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

    const panner = routeToHall(ctx, env, opts.pan, now);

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
      const chiffPanner = routeToHall(ctx, chiffEnv, opts.pan, now);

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

  // ---------------------------------------------------------------------------
  // Physical-Modeling Instrument 4: French Horn
  // Warm FM brass swell (1:1 carrier + modulator whose modulation depth blooms
  // with the swell envelope, creating authentic warm brass harmonics).
  // ---------------------------------------------------------------------------
  function playFrenchHorn(opts: {
    freq: number;
    gain: number;
    attackSec: number;
    decaySec: number;
    cutoffHz: number;
    cutoffEndHz?: number;
    q?: number;
    pan: number;
    articulation: ArticulationId;
  }): void {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return;
    if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

    const baseFreq = clampFreq(opts.freq);
    const now = ctx.currentTime;
    const attack = Math.max(0.015, opts.attackSec);
    const decay = Math.max(0.08, opts.decaySec);
    const peakGain = Math.max(0.002, Math.min(0.28, opts.gain));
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
    modGain.gain.setValueAtTime(modStart, now);
    safeLinearRamp(modGain.gain, modPeak, now + attack * 1.15);
    safeExpRamp(modGain.gain, Math.max(1, modTail), now + attack + decay);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(clampCutoff(opts.cutoffHz, 220, 2200), now);
    if (typeof opts.cutoffEndHz === 'number' && Number.isFinite(opts.cutoffEndHz)) {
      safeExpRamp(filter.frequency, clampCutoff(opts.cutoffEndHz, 180, 1800), now + attack + decay);
    }
    filter.Q.setValueAtTime(opts.q ?? 0.85, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    safeLinearRamp(env.gain, peakGain, now + attack);
    safeExpRamp(env.gain, 0.0001, now + attack + decay);

    carrier.connect(filter);
    filter.connect(env);
    const panner = routeToHall(ctx, env, opts.pan, now);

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

  // ---------------------------------------------------------------------------
  // Physical-Modeling Instrument 5: Orchestral Harp
  // Bright 3ms pluck envelope, rapid lowpass filter sweep (3600 -> 500 Hz),
  // and sparkling 2nd-harmonic overtone pluck shimmer.
  // ---------------------------------------------------------------------------
  function playHarpPluck(opts: {
    freq: number;
    gain: number;
    decaySec: number;
    cutoffMult: number;
    pan: number;
    articulation: ArticulationId;
  }): void {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return;
    if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

    const baseFreq = clampFreq(opts.freq);
    const now = ctx.currentTime;
    const attack = opts.articulation === 'con_sordino' ? 0.014 : 0.003;
    const decay = Math.max(0.12, opts.decaySec);
    const peakGain = Math.max(0.002, Math.min(0.24, opts.gain));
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
        ? 1500 * opts.cutoffMult
        : opts.articulation === 'pizzicato'
          ? 2900 * opts.cutoffMult
          : 3600 * opts.cutoffMult;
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

    const panner = routeToHall(ctx, filter, opts.pan, now);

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

  function getChordRoot(eraIndex: number, measure: number): number {
    const safeIdx = Number.isFinite(eraIndex) ? Math.max(0, Math.floor(eraIndex)) : 0;
    const progression =
      safeIdx < ERAS.length
        ? ERAS[safeIdx].chordProgression
        : getEraDef(safeIdx).era.chordProgression;
    if (!progression || progression.length === 0) return 0;
    const safeMeasure = Number.isFinite(measure) ? Math.max(0, Math.floor(measure)) : 0;
    return progression[safeMeasure % progression.length];
  }

  function runWithContext(hallId: HallId | undefined, trigger: () => void): void {
    if (!enabled) return;
    if (hallId && HALLS[hallId] && hallId !== currentHallId) {
      currentHallId = hallId;
      if (ctx) {
        applyHall(hallId);
      }
    }
    const activeCtx = ensureContext();
    if (!activeCtx) return;

    if (activeCtx.state === 'suspended') {
      void activeCtx
        .resume()
        .then(() => {
          if (!enabled) {
            if (activeCtx.state === 'running') {
              void activeCtx.suspend().catch(() => {});
            }
            return;
          }
          trigger();
        })
        .catch(() => {});
    } else {
      trigger();
    }
  }

  function playMutedHornEcho(
    freq: number,
    startOffsetSec: number,
    gainScale: number,
    decaySec: number
  ): void {
    playTone({
      freq,
      type: 'sawtooth',
      gain: 0.052 * gainScale,
      attackSec: 0.05,
      decaySec,
      cutoffHz: 960,
      q: 2.6,
      pan: -0.38,
      startOffsetSec,
    });
    playTone({
      freq,
      type: 'triangle',
      gain: 0.064 * gainScale,
      attackSec: 0.05,
      decaySec: decaySec * 1.1,
      cutoffHz: 780,
      q: 1.8,
      pan: -0.38,
      startOffsetSec,
    });
  }

  return {
    async setEnabled(on: boolean): Promise<void> {
      enabled = Boolean(on);
      if (!enabled) {
        if (masterGain && ctx) {
          masterGain.gain.setTargetAtTime(0.0, ctx.currentTime, 0.03);
        }
        if (ctx && ctx.state === 'running') {
          try {
            await ctx.suspend();
          } catch {
            // Ignore suspend errors
          }
        }
        return;
      }

      const activeCtx = ensureContext();
      if (!activeCtx) return;

      if (masterGain) {
        masterGain.gain.setTargetAtTime(0.34, activeCtx.currentTime, 0.04);
      }
      if (activeCtx.state === 'suspended') {
        try {
          await activeCtx.resume();
        } catch {
          // Will retry on next user gesture
        }
      }
      if (!enabled && activeCtx.state === 'running') {
        try {
          await activeCtx.suspend();
        } catch {
          // Ignore suspend failure
        }
      }
    },

    isEnabled(): boolean {
      return enabled;
    },

    setHall(hallId: HallId): void {
      if (!HALLS[hallId]) return;
      currentHallId = hallId;
      if (ctx) {
        applyHall(hallId);
      }
    },

    triggerStep(step: number, measure: number, state: GameState): void {
      if (!enabled) return;
      const activeCtx = ctx;
      if (!activeCtx || activeCtx.state !== 'running') return;

      if (state.hall && HALLS[state.hall] && state.hall !== currentHallId) {
        currentHallId = state.hall;
        applyHall(state.hall);
      }

      const m = Number.isFinite(measure) ? Math.max(0, Math.floor(measure)) : 0;
      const bar = m % 4;
      const mode = MODES[state.mode] ?? MODES.c_major;
      const formId: FormId = state.form && FORMS[state.form] ? state.form : 'strophic';
      const pieceId: PieceId =
        state.piece && PIECES[state.piece] ? state.piece : 'morning_prelude';
      const useLegacyFormMode = pieceId === 'morning_prelude' && formId !== 'strophic';
      const stepsPerBar = useLegacyFormMode ? 16 : getPieceStepCount(pieceId);
      const s = ((Math.floor(step) % stepsPerBar) + stepsPerBar) % stepsPerBar;
      const articulation = getActiveArticulation(state);
      const chordRoot = useLegacyFormMode
        ? getChordRoot(state.eraIndex, m)
        : getPieceChordRoot(pieceId, m);
      const phraseGain = useLegacyFormMode ? 1.0 : getPiecePhraseGain(pieceId, m);
      const bpm = Math.max(60, Math.min(140, state.bpm || 80));
      const stepSec = 60 / bpm / 4;
      const voices = state.voices;
      let activeVoiceCount = 0;
      for (const id of VOICE_ORDER) {
        if ((voices[id] ?? 0) >= 1) activeVoiceCount += 1;
      }

      const pieceTonicMidi = useLegacyFormMode ? mode.tonicMidi : getPieceTonicMidi(pieceId);
      const pieceScale = useLegacyFormMode ? mode.scaleSemitones : getPieceScaleSemitones(pieceId);

      const metroSteps = useLegacyFormMode
        ? getFormVoiceSteps(formId, 'metronome', m)
        : getPieceVoiceSteps(pieceId, formId, 'metronome', m);
      const celloSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'cello', m) : [];
      const violinSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'violin', m) : [];
      const fluteSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'flute', m) : [];
      const hornSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'horn', m) : [];
      const harpSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'harp', m) : [];

      const melodicEnsembleActive = (voices.cello ?? 0) >= 1 || (voices.violin ?? 0) >= 1;

      // 0. Chamber Piano accompaniment (always plays softly whenever Sound is On & ensemble active
      //    for classical pieces — making every masterpiece recognizable from minute 1!)
      if (!useLegacyFormMode && activeVoiceCount >= 1) {
        const pianoEvent = getPiecePianoEvent(pieceId, m, s);
        if (pianoEvent) {
          const pianoDuck = melodicEnsembleActive ? 0.72 : 0.96;
          const baseGain = 0.095 * (pianoEvent.gainMult ?? 1.0) * phraseGain * pianoDuck;
          const decaySec = stepSec * (pianoEvent.decayMult ?? 4.8);
          const cutMult =
            (pianoEvent.cutoffMult ?? 1.0) * (articulation === 'con_sordino' ? 0.75 : 1.0);
          playPianoNote(midiToFreq(pianoEvent.midi), baseGain, decaySec, cutMult, VOICE_PAN.piano);
          if (pianoEvent.extraMidi) {
            const chordCount = pianoEvent.extraMidi.length;
            const extraScale = chordCount > 2 ? 0.64 : 0.78;
            for (let i = 0; i < chordCount; i++) {
              const extraMidi = pianoEvent.extraMidi[i];
              // Subtle 6ms rolled-chord humanization on multi-note piano chords
              playPianoNote(
                midiToFreq(extraMidi),
                baseGain * extraScale,
                decaySec * 0.95,
                cutMult * 0.96,
                VOICE_PAN.piano + (i % 2 === 0 ? 0.05 : -0.04),
                i * 0.006
              );
            }
          }
        }
      }

      // 1. Pulse Metronome (soft woodblock pulse in piece's tonic; silenced when metronomeClickMuted)
      if ((voices.metronome ?? 0) >= 1 && !state.metronomeClickMuted && metroSteps.includes(s)) {
        const isDownbeat = s === 0;
        const metroSoftScale = melodicEnsembleActive ? 0.35 : 1.0;
        playTone({
          freq: isDownbeat ? midiToFreq(pieceTonicMidi + 12) : midiToFreq(pieceTonicMidi + 7),
          type: 'triangle',
          gain: (isDownbeat ? 0.065 : 0.036) * metroSoftScale * phraseGain,
          attackSec: 0.004,
          decaySec: Math.min(0.075, stepSec * 0.42),
          cutoffHz: isDownbeat ? 1400 : 1050,
          pan: VOICE_PAN.metronome,
        });
      }

      // 2. Chamber Cello (Bowed String Ensemble + Contrabass 16' Principal Chair)
      const celloEvent: PieceNoteEvent | null =
        (voices.cello ?? 0) >= 1
          ? useLegacyFormMode
            ? celloSteps.includes(s)
              ? (() => {
                  let degree = s === 0 ? chordRoot : chordRoot + 4;
                  let decayMult = 6.5;
                  if (formId === 'passacaglia') {
                    const idx = celloSteps.indexOf(s);
                    degree = PASSACAGLIA_BASS[idx] ?? 0;
                    decayMult = 3.6;
                  } else if (formId === 'minimalist_phase') {
                    const idx = celloSteps.indexOf(s);
                    degree = chordRoot + (PHASE_CELLO[idx] ?? 0);
                    decayMult = 2.4;
                  }
                  return { midi: modeScaleMidi(mode, degree, -1), decayMult };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'cello', m, s)
          : null;

      if (celloEvent) {
        const decayMult = celloEvent.decayMult ?? 6.5;
        const gainScale = (celloEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = celloEvent.cutoffMult ?? 1.0;
        const celloFreq = midiToFreq(celloEvent.midi);
        const subFreq = midiToFreq(celloEvent.midi - 12);
        const isPhase = useLegacyFormMode && formId === 'minimalist_phase';

        const celloDecay =
          articulation === 'pizzicato'
            ? Math.min(stepSec * 2.2, Math.max(0.14, stepSec * decayMult * 0.45))
            : stepSec * (articulation === 'con_sordino' ? decayMult + 0.4 : decayMult);

        playBowedString({
          instrument: 'cello',
          freq: celloFreq,
          gain:
            (articulation === 'pizzicato' ? 0.2 : articulation === 'con_sordino' ? 0.13 : 0.18) *
            gainScale,
          attackSec:
            articulation === 'con_sordino'
              ? isPhase
                ? 0.055
                : 0.085
              : isPhase
                ? 0.025
                : 0.045,
          decaySec: celloDecay,
          cutoffHz:
            (articulation === 'pizzicato'
              ? 1450
              : articulation === 'con_sordino'
                ? 390
                : 620) * cutoffMult,
          pan: VOICE_PAN.cello,
          articulation,
        });

        if (isChairEngaged(state, 'contrabass')) {
          if (articulation === 'pizzicato') {
            playTone({
              freq: subFreq,
              type: 'sawtooth',
              gain: 0.11 * gainScale,
              attackSec: 0.005,
              decaySec: celloDecay * 1.1,
              cutoffHz: 680 * cutoffMult,
              cutoffEndHz: 160,
              pitchStartRatio: 1.04,
              pitchDropSec: 0.035,
              pan: 0.58,
            });
            playTone({
              freq: subFreq,
              type: 'sine',
              gain: 0.13 * gainScale,
              attackSec: 0.005,
              decaySec: celloDecay * 1.25,
              cutoffHz: 280 * cutoffMult,
              cutoffEndHz: 140,
              pitchStartRatio: 1.025,
              pitchDropSec: 0.028,
              pan: 0.56,
            });
          } else {
            playTone({
              freq: subFreq,
              type: 'sawtooth',
              gain: (articulation === 'con_sordino' ? 0.07 : 0.1) * gainScale,
              attackSec: articulation === 'con_sordino' ? 0.09 : isPhase ? 0.035 : 0.06,
              decaySec: stepSec * (decayMult + 1.0),
              cutoffHz: (articulation === 'con_sordino' ? 230 : 320) * cutoffMult,
              pan: 0.58,
            });
            playTone({
              freq: subFreq,
              type: 'sine',
              gain: (articulation === 'con_sordino' ? 0.1 : 0.13) * gainScale,
              attackSec: articulation === 'con_sordino' ? 0.08 : 0.045,
              decaySec: stepSec * (decayMult + 1.2),
              cutoffHz: (articulation === 'con_sordino' ? 200 : 240) * cutoffMult,
              pan: 0.56,
            });
          }
        }

        if (celloEvent.extraMidi) {
          for (const extraMidi of celloEvent.extraMidi) {
            playTone({
              freq: midiToFreq(extraMidi),
              type: 'triangle',
              gain: (articulation === 'con_sordino' ? 0.075 : 0.1) * gainScale,
              attackSec: articulation === 'pizzicato' ? 0.005 : 0.05,
              decaySec:
                articulation === 'pizzicato'
                  ? Math.min(stepSec * 2.0, Math.max(0.12, stepSec * decayMult * 0.45))
                  : stepSec * decayMult,
              cutoffHz: (articulation === 'con_sordino' ? 420 : 620) * cutoffMult,
              ...(articulation === 'pizzicato' ? { cutoffEndHz: 240 } : {}),
              pan: VOICE_PAN.cello * 0.85,
            });
          }
        }
      }

      // 3. Solo Violin (Bowed String Ensemble with 950 Hz wooden resonance & 5.4 Hz vibrato)
      const violinEvent: PieceNoteEvent | null =
        (voices.violin ?? 0) >= 1
          ? useLegacyFormMode
            ? violinSteps.includes(s)
              ? (() => {
                  let degree: number;
                  let decayMult = 2.2;
                  if (formId === 'canon') {
                    const idx = Math.floor(s / 2) % CANON_SUBJECT.length;
                    degree = chordRoot + CANON_SUBJECT[idx];
                  } else if (formId === 'passacaglia') {
                    const idx = violinSteps.indexOf(s);
                    const barPattern = PASSACAGLIA_VIOLIN[bar] ?? PASSACAGLIA_VIOLIN[0];
                    degree = barPattern[idx] ?? 0;
                    decayMult = bar === 0 ? 5.5 : bar === 1 ? 3.2 : 2.0;
                  } else {
                    const idx = Math.floor(s / 2) % PHASE_VIOLIN.length;
                    degree = chordRoot + PHASE_VIOLIN[idx];
                    decayMult = 1.8;
                  }
                  return { midi: modeScaleMidi(mode, degree, 0), decayMult };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'violin', m, s)
          : null;

      if (violinEvent) {
        const decayMult = violinEvent.decayMult ?? 3.0;
        const gainScale = (violinEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = violinEvent.cutoffMult ?? 1.0;
        const violinFreq = midiToFreq(violinEvent.midi);

        playBowedString({
          instrument: 'violin',
          freq: violinFreq,
          gain:
            (articulation === 'pizzicato' ? 0.12 : articulation === 'con_sordino' ? 0.075 : 0.105) *
            gainScale,
          attackSec: articulation === 'con_sordino' ? 0.065 : 0.032,
          decaySec:
            articulation === 'pizzicato'
              ? Math.min(stepSec * 1.35, Math.max(0.09, stepSec * decayMult * 0.42))
              : stepSec * (articulation === 'con_sordino' ? decayMult + 0.3 : decayMult),
          cutoffHz:
            (articulation === 'pizzicato'
              ? 2800
              : articulation === 'con_sordino'
                ? 1150
                : 1950) * cutoffMult,
          pan: VOICE_PAN.violin,
          articulation,
        });
      }

      // 4. Concert Flute (Pure sine + 2nd harmonic + filtered white-noise breath chiff + 5 Hz vibrato)
      const fluteEvent: PieceNoteEvent | null =
        (voices.flute ?? 0) >= 1
          ? useLegacyFormMode
            ? fluteSteps.includes(s)
              ? (() => {
                  const polyrhythm = (voices.violin ?? 0) >= 1 || (voices.cello ?? 0) >= 1;
                  let degree: number;
                  let gainMult = 1.0;
                  let decayMult = 3.0;
                  if (formId === 'canon') {
                    const idx = fluteSteps.indexOf(s) % CANON_SUBJECT.length;
                    degree = chordRoot + CANON_SUBJECT[idx];
                    gainMult = (voices.violin ?? 0) >= 1 ? 1.33 : 1.05;
                    decayMult = 2.4;
                  } else if (formId === 'passacaglia') {
                    const idx = fluteSteps.indexOf(s);
                    degree =
                      bar % 2 === 0 ? (s === 4 ? 4 : 6) : (PASSACAGLIA_FLUTE_ODD[idx] ?? 4);
                    gainMult = 1.11;
                    decayMult = bar % 2 === 0 ? 4.2 : 2.6;
                  } else {
                    const idx = fluteSteps.indexOf(s);
                    degree = chordRoot + (PHASE_FLUTE[idx] ?? 4);
                    gainMult = polyrhythm ? 1.22 : 1.0;
                    decayMult = 2.5;
                  }
                  return { midi: modeScaleMidi(mode, degree, 1), gainMult, decayMult };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'flute', m, s)
          : null;

      if (fluteEvent) {
        const decayMult = fluteEvent.decayMult ?? 3.6;
        const fluteGain = 0.088 * (fluteEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = fluteEvent.cutoffMult ?? 1.0;
        const fluteFreq = midiToFreq(fluteEvent.midi);
        const reedFreq = midiToFreq(fluteEvent.midi - 12);

        playConcertFlute({
          freq: fluteFreq,
          gain:
            articulation === 'pizzicato'
              ? fluteGain * 1.05
              : articulation === 'con_sordino'
                ? fluteGain * 0.72
                : fluteGain,
          attackSec:
            articulation === 'pizzicato' ? 0.008 : articulation === 'con_sordino' ? 0.065 : 0.036,
          decaySec:
            articulation === 'pizzicato'
              ? Math.min(stepSec * 1.15, stepSec * decayMult * 0.35)
              : stepSec * (articulation === 'con_sordino' ? decayMult + 0.4 : decayMult),
          cutoffHz:
            (articulation === 'pizzicato'
              ? 2900
              : articulation === 'con_sordino'
                ? 1650
                : 2700) * cutoffMult,
          ...(articulation === 'pizzicato' ? { cutoffEndHz: 1200 } : {}),
          pan: VOICE_PAN.flute,
          articulation,
        });

        if (isChairEngaged(state, 'clarinet')) {
          if (articulation === 'pizzicato') {
            playTone({
              freq: reedFreq,
              type: 'square',
              gain: Math.min(0.075, fluteGain * 0.65),
              attackSec: 0.008,
              decaySec: Math.min(stepSec * 1.2, stepSec * decayMult * 0.38),
              cutoffHz: 1350 * cutoffMult,
              cutoffEndHz: 540,
              pan: -0.12,
            });
            playTone({
              freq: reedFreq,
              type: 'triangle',
              gain: 0.05 * phraseGain,
              attackSec: 0.008,
              decaySec: Math.min(stepSec * 1.1, stepSec * decayMult * 0.35),
              cutoffHz: 1100 * cutoffMult,
              cutoffEndHz: 480,
              pan: -0.12,
            });
          } else if (articulation === 'con_sordino') {
            playTone({
              freq: reedFreq,
              type: 'square',
              gain: Math.min(0.052, fluteGain * 0.5),
              attackSec: 0.07,
              decaySec: stepSec * (decayMult + 0.4),
              cutoffHz: 720 * cutoffMult,
              pan: -0.12,
            });
            playTone({
              freq: reedFreq,
              type: 'triangle',
              gain: 0.038 * phraseGain,
              attackSec: 0.075,
              decaySec: stepSec * decayMult,
              cutoffHz: 660 * cutoffMult,
              pan: -0.12,
            });
          } else {
            playTone({
              freq: reedFreq,
              type: 'square',
              gain: Math.min(0.08, fluteGain * 0.68),
              attackSec: 0.04,
              decaySec: stepSec * (decayMult + 0.4),
              cutoffHz: 1050 * cutoffMult,
              pan: -0.12,
            });
            playTone({
              freq: reedFreq,
              type: 'triangle',
              gain: 0.052 * phraseGain,
              attackSec: 0.045,
              decaySec: stepSec * decayMult,
              cutoffHz: 900 * cutoffMult,
              pan: -0.12,
            });
          }
        }
      }

      // 5. French Horn (Warm 1:1 FM Brass Swell)
      const hornEvent: PieceNoteEvent | null =
        (voices.horn ?? 0) >= 1
          ? useLegacyFormMode
            ? hornSteps.includes(s)
              ? (() => {
                  let midi: number;
                  let decayMult = 6.0;
                  if (formId === 'passacaglia') {
                    midi = modeScaleMidi(mode, 0, -1);
                    decayMult = 13.5;
                  } else if (formId === 'minimalist_phase') {
                    midi = modeScaleMidi(mode, chordRoot + (m % 2 === 0 ? 0 : 4), -1) + 7;
                    decayMult = 8.0;
                  } else {
                    midi = modeScaleMidi(mode, s === 0 ? chordRoot : chordRoot + 2, -1) + 7;
                  }
                  return { midi, decayMult };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'horn', m, s)
          : null;

      if (hornEvent) {
        const decayMult = hornEvent.decayMult ?? 6.5;
        const gainScale = (hornEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = hornEvent.cutoffMult ?? 1.0;
        const freq = midiToFreq(hornEvent.midi);
        let attackSec = 0.07;
        if (useLegacyFormMode && formId === 'passacaglia') attackSec = 0.085;
        else if (useLegacyFormMode && formId === 'minimalist_phase') attackSec = 0.12;

        const emitHorn = (hornFreq: number, layerGainScale: number): void => {
          playFrenchHorn({
            freq: hornFreq,
            gain:
              (articulation === 'pizzicato'
                ? 0.125
                : articulation === 'con_sordino'
                  ? 0.082
                  : 0.12) * layerGainScale,
            attackSec:
              articulation === 'pizzicato'
                ? 0.016
                : articulation === 'con_sordino'
                  ? attackSec + 0.04
                  : attackSec,
            decaySec:
              articulation === 'pizzicato'
                ? Math.min(stepSec * 2.2, stepSec * decayMult * 0.42)
                : stepSec * (articulation === 'con_sordino' ? decayMult + 0.5 : decayMult),
            cutoffHz:
              (articulation === 'pizzicato'
                ? 1050
                : articulation === 'con_sordino'
                  ? 520
                  : 880) * cutoffMult,
            ...(articulation === 'pizzicato' ? { cutoffEndHz: 380 } : {}),
            ...(articulation === 'con_sordino' ? { q: 1.3 } : {}),
            pan: VOICE_PAN.horn,
            articulation,
          });
        };

        emitHorn(freq, gainScale);
        if (hornEvent.extraMidi) {
          for (const extraMidi of hornEvent.extraMidi) {
            emitHorn(midiToFreq(extraMidi), gainScale * 0.65);
          }
        }
        if (isMotifEngaged(state, 'stopped_horn_echo')) {
          playMutedHornEcho(freq, stepSec * 2, gainScale, stepSec * 4.5);
        }
      } else if (
        isMotifEngaged(state, 'stopped_horn_echo') &&
        (voices.horn ?? 0) === 0 &&
        activeVoiceCount >= 2 &&
        s === stepsPerBar - 4 &&
        bar % 2 === 1
      ) {
        const distantFreq = midiToFreq(scaleMidi(pieceTonicMidi, pieceScale, chordRoot + 4, -1));
        playMutedHornEcho(distantFreq, 0, 0.78 * phraseGain, stepSec * 5.0);
      }

      // 6. Orchestral Harp (Bright Plucked Sweep + 2nd Harmonic Shimmer + Celesta Principal Chair)
      const harpEvent: PieceNoteEvent | null =
        (voices.harp ?? 0) >= 1
          ? useLegacyFormMode
            ? harpSteps.includes(s)
              ? (() => {
                  let degree: number;
                  if (formId === 'canon') {
                    const idx = harpSteps.indexOf(s) % CANON_HARP.length;
                    degree = chordRoot + CANON_HARP[idx];
                  } else if (formId === 'passacaglia') {
                    const idx = harpSteps.indexOf(s) % PASSACAGLIA_HARP.length;
                    degree = PASSACAGLIA_HARP[idx];
                  } else {
                    const idx = harpSteps.indexOf(s) % PHASE_HARP.length;
                    degree = chordRoot + PHASE_HARP[idx];
                  }
                  return { midi: modeScaleMidi(mode, degree, 1), decayMult: 3.2 };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'harp', m, s)
          : null;

      if (harpEvent) {
        const decayMult = harpEvent.decayMult ?? 3.6;
        const gainScale = (harpEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = harpEvent.cutoffMult ?? 1.0;
        const harpFreq = midiToFreq(harpEvent.midi);

        playHarpPluck({
          freq: harpFreq,
          gain:
            (articulation === 'pizzicato'
              ? 0.095
              : articulation === 'con_sordino'
                ? 0.072
                : 0.095) * gainScale,
          decaySec:
            articulation === 'pizzicato'
              ? Math.min(stepSec * 1.45, stepSec * decayMult * 0.55)
              : articulation === 'con_sordino'
                ? stepSec * Math.max(2.2, decayMult * 0.72)
                : stepSec * decayMult,
          cutoffMult,
          pan: VOICE_PAN.harp,
          articulation,
        });

        if (isChairEngaged(state, 'celesta')) {
          if (articulation === 'pizzicato') {
            playTone({
              freq: harpFreq,
              type: 'triangle',
              gain: 0.07 * gainScale,
              attackSec: 0.004,
              decaySec: stepSec * 1.8,
              cutoffHz: 2800 * cutoffMult,
              cutoffEndHz: 900,
              pan: -0.44,
              startOffsetSec: 0.01,
            });
            playTone({
              freq: harpFreq * 2.756,
              type: 'sine',
              gain: 0.035 * gainScale,
              attackSec: 0.004,
              decaySec: stepSec * 1.0,
              cutoffHz: 3100 * cutoffMult,
              cutoffEndHz: 1100,
              pan: -0.4,
              startOffsetSec: 0.01,
            });
          } else if (articulation === 'con_sordino') {
            playTone({
              freq: harpFreq,
              type: 'triangle',
              gain: 0.052 * gainScale,
              attackSec: 0.012,
              decaySec: stepSec * Math.max(2.8, decayMult * 0.9),
              cutoffHz: 1750 * cutoffMult,
              pan: -0.44,
              startOffsetSec: 0.01,
            });
            playTone({
              freq: harpFreq * 2.756,
              type: 'sine',
              gain: 0.024 * gainScale,
              attackSec: 0.01,
              decaySec: stepSec * 1.3,
              cutoffHz: 2000 * cutoffMult,
              pan: -0.4,
              startOffsetSec: 0.01,
            });
          } else {
            playTone({
              freq: harpFreq,
              type: 'triangle',
              gain: 0.072 * gainScale,
              attackSec: 0.005,
              decaySec: stepSec * Math.max(4.4, decayMult * 1.25),
              cutoffHz: 3200 * cutoffMult,
              pan: -0.44,
              startOffsetSec: 0.01,
            });
            playTone({
              freq: harpFreq * 2.756,
              type: 'sine',
              gain: 0.04 * gainScale,
              attackSec: 0.004,
              decaySec: stepSec * 2.1,
              cutoffHz: 3400 * cutoffMult,
              pan: -0.4,
              startOffsetSec: 0.01,
            });
          }
        }
      }

      // 7. Encore Motifs (anchored cleanly to the piece's authentic key & meter)
      if (activeVoiceCount >= 2) {
        if (
          isMotifEngaged(state, 'hemiola_spark') &&
          (s === 3 || s === 9 || (stepsPerBar === 16 && s === 15))
        ) {
          const degree = chordRoot + (s === 3 ? 4 : s === 9 ? 7 : 9);
          const hemiolaFreq = midiToFreq(scaleMidi(pieceTonicMidi, pieceScale, degree, 1));
          playTone({
            freq: hemiolaFreq,
            type: 'triangle',
            gain: 0.06 * phraseGain,
            attackSec: 0.006,
            decaySec: stepSec * 1.9,
            cutoffHz: 2400,
            pan: -0.28,
          });
          playTone({
            freq: hemiolaFreq * 2,
            type: 'sine',
            gain: 0.028 * phraseGain,
            attackSec: 0.005,
            decaySec: stepSec * 1.3,
            cutoffHz: 3000,
            pan: -0.24,
          });
        }

        if (
          isMotifEngaged(state, 'baroque_trill') &&
          ((s === stepsPerBar - 4 && (bar === 1 || bar === 3)) || (s === 6 && bar === 3))
        ) {
          const baseDeg = chordRoot + (s === 6 ? 4 : 6);
          const mordent = [baseDeg, baseDeg + 1, baseDeg] as const;
          const trillSpacing = Math.min(0.065, stepSec * 0.45);
          mordent.forEach((deg, idx) => {
            playTone({
              freq: midiToFreq(scaleMidi(pieceTonicMidi, pieceScale, deg, 1)),
              type: idx === 1 ? 'sine' : 'triangle',
              gain: (idx === 2 ? 0.06 : 0.05) * phraseGain,
              attackSec: 0.008,
              decaySec: idx === 2 ? stepSec * 2.4 : trillSpacing * 1.4,
              cutoffHz: 2500,
              pan: -0.32,
              startOffsetSec: idx * trillSpacing,
            });
          });
        }

        if (
          isMotifEngaged(state, 'contrapuntal_inversion') &&
          (s === 2 || s === 6 || s === 10 || (stepsPerBar === 16 && s === 14))
        ) {
          const idx = Math.floor((s - 2) / 4);
          const degree = chordRoot + INVERSION_PATTERN[idx];
          const mirrorFreq = midiToFreq(scaleMidi(pieceTonicMidi, pieceScale, degree, 0));
          playTone({
            freq: mirrorFreq,
            type: 'triangle',
            gain: 0.068 * phraseGain,
            attackSec: 0.02,
            decaySec: stepSec * 2.6,
            cutoffHz: 1550,
            pan: 0.22,
          });
          playTone({
            freq: mirrorFreq,
            type: 'sine',
            gain: 0.044 * phraseGain,
            attackSec: 0.025,
            decaySec: stepSec * 2.8,
            cutoffHz: 1200,
            pan: 0.22,
          });
        }
      }
    },

    playPremiereChord(modeId: ModeId, hallId?: HallId): void {
      runWithContext(hallId, () => {
        const mode = MODES[modeId] ?? MODES.c_major;
        const degrees = [0, 2, 4, 7, 9];
        degrees.forEach((deg, idx) => {
          playTone({
            freq: midiToFreq(modeScaleMidi(mode, deg, idx === 0 ? -1 : idx >= 3 ? 1 : 0)),
            type: idx % 2 === 0 ? 'triangle' : 'sine',
            gain: 0.12,
            attackSec: 0.04,
            decaySec: 1.6,
            cutoffHz: 2200,
            pan: PREMIERE_PANS[idx] ?? 0,
            startOffsetSec: idx * 0.075,
          });
        });
      });
    },

    playEtudeCadence(modeId: ModeId, hallId?: HallId): void {
      runWithContext(hallId, () => {
        const mode = MODES[modeId] ?? MODES.c_major;
        CADENCE_DEGREES.forEach((deg, idx) => {
          playTone({
            freq: midiToFreq(modeScaleMidi(mode, deg, CADENCE_OCTAVES[idx])),
            type: idx === 1 ? 'sine' : 'triangle',
            gain: 0.095,
            attackSec: 0.03,
            decaySec: 0.95,
            cutoffHz: 2100,
            pan: CADENCE_PANS[idx],
            startOffsetSec: idx * 0.08,
          });
        });
      });
    },

    async suspend(): Promise<void> {
      if (ctx && ctx.state === 'running') {
        try {
          await ctx.suspend();
        } catch {
          // Ignore suspend failure
        }
      }
      void compressor;
      void masterFilter;
    },

    async resume(): Promise<void> {
      if (!enabled) return;
      const activeCtx = ensureContext();
      if (!activeCtx) return;
      if (activeCtx.state === 'suspended') {
        try {
          await activeCtx.resume();
        } catch {
          // Will retry on next user gesture
        }
      }
      if (!enabled && activeCtx.state === 'running') {
        try {
          await activeCtx.suspend();
        } catch {
          // Ignore suspend failure
        }
      }
    },
  };
}
