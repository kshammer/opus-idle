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
  SoundPalette,
  VoiceId,
} from '../engine/types';
import {
  type PhysicalVoiceTarget,
  createBreathNoiseBuffer,
  playPhysicalBowedString,
  playPhysicalFlute,
  playPhysicalFrenchHorn,
  playPhysicalHarp,
  playPhysicalPiano,
} from './physicalVoices';
import {
  type PieceKeySignature,
  type PieceNoteEvent,
  getPieceChordRoot,
  getPieceKeySignature,
  getPiecePhraseGain,
  getPiecePianoEvent,
  getPieceStepCount,
  getPieceVoiceEvent,
  getPieceVoiceSteps,
} from './repertoire';
import {
  type OrchestraSampler,
  type SampleInstrumentId,
  type SamplerLoadState,
  computePlaybackRate,
  createOrchestraSampler,
} from './sampler';

export interface OrchestraSynth {
  setEnabled(on: boolean, palette?: SoundPalette): Promise<void>;
  isEnabled(): boolean;
  setHall(hallId: HallId): void;
  setPalette(palette: SoundPalette): void;
  getSampleStatus(): SamplerLoadState;
  onSampleStatusChange(listener: (status: SamplerLoadState) => void): () => void;
  triggerStep(step: number, measure: number, state: GameState): void;
  playPremiereChord(mode: ModeId, hallId?: HallId): void;
  playEtudeCadence(mode: ModeId, hallId?: HallId): void;
  suspend(): Promise<void>;
  resume(): Promise<void>;
}

export interface SynthOptions {
  sampler?: OrchestraSampler;
  sampleBaseUrl?: string;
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

interface SamplePlayOptions {
  instrument: SampleInstrumentId;
  midi: number;
  gain: number;
  attackSec: number;
  sustainSec: number;
  releaseSec: number;
  cutoffHz: number;
  cutoffEndHz?: number;
  filterType?: BiquadFilterType;
  q?: number;
  pan?: number;
  startOffsetSec?: number;
}

const VOICE_PAN: Record<VoiceId, number> = {
  violin: -0.52,
  flute: -0.22,
  harp: -0.35,
  metronome: 0.0,
  horn: 0.32,
  cello: 0.5,
};

const PIANO_PAN = -0.12;
const TIMPANI_PAN = 0.18;
const PREMIERE_PANS = [-0.4, -0.2, 0, 0.2, 0.4] as const;
const TAP_GAINS = [0.32, 0.27, 0.23, 0.19] as const;
const TAP_PANS = [-0.65, 0.65, -0.38, 0.38] as const;

const MODE_SEMITONE_SHIFT: Record<ModeId, number> = {
  c_major: 0,
  d_dorian: 2,
  a_minor: -3,
  f_lydian: 5,
};

function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-1, Math.min(1, pan));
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

function shiftMidiForMode(midi: number, modeId: ModeId): number {
  const shift = MODE_SEMITONE_SHIFT[modeId] ?? 0;
  let shifted = midi + shift;
  if (shifted > 96) shifted -= 12;
  if (shifted < 28) shifted += 12;
  return shifted;
}

function scaleMidi(
  key: Pick<ModeDef | PieceKeySignature, 'tonicMidi' | 'scaleSemitones'>,
  degree: number,
  octaveOffset = 0
): number {
  const scale = key.scaleSemitones;
  const baseLength = Math.max(1, scale.length - 1);
  const normalized = ((degree % baseLength) + baseLength) % baseLength;
  const octaveShift = Math.floor(degree / baseLength) + octaveOffset;
  return key.tonicMidi + scale[normalized] + octaveShift * 12;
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

export function createOrchestraSynth(options: SynthOptions = {}): OrchestraSynth {
  const sampler =
    options.sampler ?? createOrchestraSampler({ baseUrl: options.sampleBaseUrl ?? './samples' });

  let enabled = false;
  let currentHallId: HallId = 'cedar_salon';
  let currentPalette: SoundPalette = 'acoustic';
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

  function applyPaletteGain(): void {
    if (!enabled || !masterGain || !ctx) return;
    masterGain.gain.setTargetAtTime(currentPalette === 'synth' ? 0.34 : 0.42, ctx.currentTime, 0.04);
  }

  function maybePreloadAcoustic(activeCtx: AudioContext | null): void {
    if (!activeCtx || currentPalette !== 'acoustic') return;
    if (sampler.getStatus() === 'idle') {
      void sampler.load(activeCtx);
    }
  }

  function getPhysicalTarget(): PhysicalVoiceTarget | null {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return null;
    const hall = HALLS[currentHallId] ?? HALLS.cedar_salon;
    return {
      ctx,
      dryBus,
      reverbSend,
      stereoWidth: hall.stereoWidth,
      breathNoiseBuffer,
    };
  }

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
      gain.gain.value = currentPalette === 'synth' ? 0.34 : 0.42;

      const comp = created.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.008;
      comp.release.value = 0.2;

      const filter = created.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 8200;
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

      ctx = created;
      dryBus = dry;
      masterGain = gain;
      compressor = comp;
      masterFilter = filter;
      reverbSend = sendNode;
      reverbDamping = dampingNode;
      tapDelays = delays;
      tapFeedbackGains = feedbacks;
      breathNoiseBuffer = createBreathNoiseBuffer(created);
      return created;
    } catch {
      return null;
    }
  }

  /**
   * Plays a recorded AudioBuffer zone pitched accurately via playbackRate, routed
   * through articulation filtering, envelope shaping, stereo seating, and Venue Hall Reverb.
   * Returns false if the sample buffer is not yet loaded so callers can seamlessly fall back.
   */
  function playSample(opts: SamplePlayOptions): boolean {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return false;
    if (!Number.isFinite(opts.midi) || typeof ctx.createBufferSource !== 'function') return false;

    const zone = sampler.getZone(opts.instrument, opts.midi);
    if (!zone) return false;

    const now = ctx.currentTime + (opts.startOffsetSec ?? 0);
    const rate = computePlaybackRate(opts.midi, zone.rootMidi);
    const attack = Math.max(0.003, opts.attackSec);
    const desiredSustain = Math.max(0.02, opts.sustainSec);
    const desiredRelease = Math.max(0.03, opts.releaseSec);

    // Ensure envelope finishes cleanly before buffer end to prevent any tail clicks
    const rawBufDur =
      typeof zone.buffer.duration === 'number' && Number.isFinite(zone.buffer.duration)
        ? zone.buffer.duration
        : 2.0;
    const effectiveBufDur = Math.max(0.08, rawBufDur / rate - 0.015);
    const totalDur = Math.min(attack + desiredSustain + desiredRelease, effectiveBufDur);
    const release = Math.min(desiredRelease, Math.max(0.025, totalDur * 0.45));
    const holdEnd = now + Math.max(attack, totalDur - release);
    const endAt = now + Math.max(attack + 0.02, totalDur);
    const peakGain = Math.max(0.002, Math.min(0.65, opts.gain));

    const source = ctx.createBufferSource();
    source.buffer = zone.buffer;
    source.loop = false;
    if (source.playbackRate && typeof source.playbackRate.setValueAtTime === 'function') {
      source.playbackRate.setValueAtTime(rate, now);
    }

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType ?? 'lowpass';
    const startCutoff = Math.max(200, Number.isFinite(opts.cutoffHz) ? opts.cutoffHz : 5200);
    filter.frequency.setValueAtTime(startCutoff, now);
    if (
      typeof opts.cutoffEndHz === 'number' &&
      Number.isFinite(opts.cutoffEndHz) &&
      opts.cutoffEndHz > 0
    ) {
      const endCutoff = Math.max(120, opts.cutoffEndHz);
      if (typeof filter.frequency.exponentialRampToValueAtTime === 'function') {
        filter.frequency.exponentialRampToValueAtTime(endCutoff, endAt);
      } else {
        filter.frequency.setValueAtTime(endCutoff, endAt);
      }
    }
    const qVal =
      typeof opts.q === 'number' && Number.isFinite(opts.q)
        ? Math.max(0.5, Math.min(3.5, opts.q))
        : 0.65;
    filter.Q.setValueAtTime(qVal, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + attack);
    if (holdEnd > now + attack + 0.005) {
      env.gain.setValueAtTime(peakGain, holdEnd);
    }
    if (typeof env.gain.exponentialRampToValueAtTime === 'function') {
      env.gain.exponentialRampToValueAtTime(0.0001, endAt);
    } else {
      env.gain.setValueAtTime(0.0001, endAt);
    }

    const hall = HALLS[currentHallId] ?? HALLS.cedar_salon;
    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;

    source.connect(filter);
    filter.connect(env);
    if (panner) {
      panner.pan.setValueAtTime(clampPan((opts.pan ?? 0) * hall.stereoWidth), now);
      env.connect(panner);
      panner.connect(dryBus);
      if (reverbSend) {
        panner.connect(reverbSend);
      }
    } else {
      env.connect(dryBus);
      if (reverbSend) {
        env.connect(reverbSend);
      }
    }

    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      env.disconnect();
      panner?.disconnect();
    };
    source.start(now);
    source.stop(endAt + 0.015);
    return true;
  }

  /**
   * Warm Web Audio oscillator fallback used in headless/Node environments or
   * during the brief initial window while MP3 sample buffers are decoding.
   */
  function playTone(opts: ToneOptions): void {
    if (!enabled || !ctx || !dryBus || ctx.state !== 'running') return;
    if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

    const now = ctx.currentTime + (opts.startOffsetSec ?? 0);
    const attack = Math.max(0.004, opts.attackSec);
    const decay = Math.max(0.03, opts.decaySec);
    const peakGain = Math.max(0.002, Math.min(0.45, opts.gain));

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
    const startFreq = hasPitchDrop ? opts.freq * opts.pitchStartRatio! : opts.freq;
    if (hasPitchDrop && Number.isFinite(startFreq) && startFreq > 20) {
      osc.frequency.setValueAtTime(startFreq, now);
      const pitchEndAt = now + Math.max(0.008, opts.pitchDropSec!);
      if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
        osc.frequency.exponentialRampToValueAtTime(opts.freq, pitchEndAt);
      } else {
        osc.frequency.setValueAtTime(opts.freq, pitchEndAt);
      }
    } else {
      osc.frequency.setValueAtTime(opts.freq, now);
    }

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType ?? 'lowpass';
    const startCutoff = Math.max(180, Number.isFinite(opts.cutoffHz) ? opts.cutoffHz : 1000);
    filter.frequency.setValueAtTime(startCutoff, now);
    if (
      typeof opts.cutoffEndHz === 'number' &&
      Number.isFinite(opts.cutoffEndHz) &&
      opts.cutoffEndHz > 0
    ) {
      const endCutoff = Math.max(80, opts.cutoffEndHz);
      const cutoffEndAt = now + Math.max(0.01, attack + decay);
      if (typeof filter.frequency.exponentialRampToValueAtTime === 'function') {
        filter.frequency.exponentialRampToValueAtTime(endCutoff, cutoffEndAt);
      } else {
        filter.frequency.setValueAtTime(endCutoff, cutoffEndAt);
      }
    }
    const qVal =
      typeof opts.q === 'number' && Number.isFinite(opts.q)
        ? Math.max(0.5, Math.min(4.0, opts.q))
        : 0.7;
    filter.Q.setValueAtTime(qVal, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + attack);
    if (typeof env.gain.exponentialRampToValueAtTime === 'function') {
      env.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);
    } else {
      env.gain.setValueAtTime(0.0001, now + attack + decay);
    }

    const hall = HALLS[currentHallId] ?? HALLS.cedar_salon;
    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;

    osc.connect(filter);
    filter.connect(env);
    if (panner) {
      panner.pan.setValueAtTime(clampPan((opts.pan ?? 0) * hall.stereoWidth), now);
      env.connect(panner);
      panner.connect(dryBus);
      if (reverbSend) {
        panner.connect(reverbSend);
      }
    } else {
      env.connect(dryBus);
      if (reverbSend) {
        env.connect(reverbSend);
      }
    }

    const stopAt = now + attack + decay + 0.02;
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      env.disconnect();
      panner?.disconnect();
    };
    osc.start(now);
    osc.stop(stopAt);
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
    midi: number,
    startOffsetSec: number,
    gainScale: number,
    decaySec: number,
    palette: SoundPalette
  ): void {
    const sampled =
      palette === 'acoustic' &&
      playSample({
        instrument: 'horn',
        midi,
        gain: 0.14 * gainScale,
        attackSec: 0.055,
        sustainSec: Math.max(0.18, decaySec * 0.55),
        releaseSec: Math.max(0.15, decaySec * 0.45),
        cutoffHz: 1150,
        q: 1.8,
        pan: -0.38,
        startOffsetSec,
      });
    if (sampled) return;

    const freq = midiToFreq(midi);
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

  function emitPianoNote(
    midi: number,
    gain: number,
    durSec: number,
    articulation: ArticulationId,
    cutoffMult: number,
    palette: SoundPalette,
    pan = PIANO_PAN,
    startOffsetSec = 0
  ): void {
    const isPizz = articulation === 'pizzicato';
    const isSord = articulation === 'con_sordino';

    if (palette === 'synth') {
      const target = getPhysicalTarget();
      if (!target) return;
      playPhysicalPiano(target, {
        freq: midiToFreq(midi),
        gain: gain * 0.4,
        decaySec: isPizz ? Math.min(0.32, durSec * 0.5) : Math.min(2.2, durSec),
        cutoffMult: cutoffMult * (isSord ? 0.75 : 1.0),
        pan,
        startOffsetSec,
      });
      return;
    }

    const sampled = playSample({
      instrument: 'piano',
      midi,
      gain: gain * (isSord ? 0.8 : 1.0),
      attackSec: isSord ? 0.012 : 0.004,
      sustainSec: isPizz ? Math.min(0.28, durSec * 0.45) : Math.min(1.6, durSec * 0.68),
      releaseSec: isPizz ? 0.12 : Math.min(0.75, Math.max(0.18, durSec * 0.35)),
      cutoffHz: (isSord ? 1500 : isPizz ? 3800 : 5200) * cutoffMult,
      ...(isPizz ? { cutoffEndHz: 900 } : {}),
      pan,
      startOffsetSec,
    });
    if (sampled) return;

    playTone({
      freq: midiToFreq(midi),
      type: 'triangle',
      gain: gain * 0.52,
      attackSec: 0.008,
      decaySec: isPizz ? Math.min(0.32, durSec * 0.5) : Math.min(1.8, durSec),
      cutoffHz: (isSord ? 1150 : 1950) * cutoffMult,
      pan,
      startOffsetSec,
    });
  }

  function emitCelloVoice(
    midi: number,
    gainScale: number,
    decaySec: number,
    articulation: ArticulationId,
    cutoffMult: number,
    isPhase: boolean,
    withContrabass: boolean,
    palette: SoundPalette
  ): void {
    const subMidi = midi - 12;

    if (palette === 'synth') {
      const target = getPhysicalTarget();
      if (!target) return;
      const celloFreq = midiToFreq(midi);
      const subFreq = midiToFreq(subMidi);
      const celloDecay =
        articulation === 'pizzicato'
          ? Math.min(0.55, Math.max(0.14, decaySec * 0.45))
          : articulation === 'con_sordino'
            ? decaySec * 1.08
            : decaySec;

      playPhysicalBowedString(target, {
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
          (articulation === 'pizzicato' ? 1450 : articulation === 'con_sordino' ? 390 : 620) *
          cutoffMult,
        pan: VOICE_PAN.cello,
        articulation,
      });

      if (withContrabass) {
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
            decaySec: decaySec * 1.15,
            cutoffHz: (articulation === 'con_sordino' ? 230 : 320) * cutoffMult,
            pan: 0.58,
          });
          playTone({
            freq: subFreq,
            type: 'sine',
            gain: (articulation === 'con_sordino' ? 0.1 : 0.13) * gainScale,
            attackSec: articulation === 'con_sordino' ? 0.08 : 0.045,
            decaySec: decaySec * 1.2,
            cutoffHz: (articulation === 'con_sordino' ? 200 : 240) * cutoffMult,
            pan: 0.56,
          });
        }
      }
      return;
    }

    if (articulation === 'pizzicato') {
      const pizzDur = Math.min(0.55, Math.max(0.16, decaySec * 0.45));
      const sampledCello = playSample({
        instrument: 'pizzicato',
        midi,
        gain: 0.32 * gainScale,
        attackSec: 0.004,
        sustainSec: pizzDur * 0.5,
        releaseSec: pizzDur * 0.5,
        cutoffHz: 3600 * cutoffMult,
        cutoffEndHz: 1100,
        pan: VOICE_PAN.cello,
      });
      if (!sampledCello) {
        const celloFreq = midiToFreq(midi);
        playTone({
          freq: celloFreq,
          type: 'triangle',
          gain: 0.21 * gainScale,
          attackSec: 0.004,
          decaySec: pizzDur,
          cutoffHz: 1450 * cutoffMult,
          cutoffEndHz: 260,
          q: 1.1,
          pitchStartRatio: 1.045,
          pitchDropSec: 0.032,
          pan: VOICE_PAN.cello,
        });
        playTone({
          freq: celloFreq,
          type: 'sine',
          gain: 0.15 * gainScale,
          attackSec: 0.004,
          decaySec: pizzDur * 1.15,
          cutoffHz: 520 * cutoffMult,
          cutoffEndHz: 220,
          pitchStartRatio: 1.03,
          pitchDropSec: 0.025,
          pan: VOICE_PAN.cello,
        });
      }
      if (withContrabass) {
        const sampledSub = playSample({
          instrument: 'contrabass',
          midi: subMidi,
          gain: 0.26 * gainScale,
          attackSec: 0.006,
          sustainSec: pizzDur * 0.45,
          releaseSec: pizzDur * 0.55,
          cutoffHz: 1450 * cutoffMult,
          cutoffEndHz: 380,
          pan: 0.58,
        });
        if (!sampledSub) {
          const subFreq = midiToFreq(subMidi);
          playTone({
            freq: subFreq,
            type: 'sawtooth',
            gain: 0.12 * gainScale,
            attackSec: 0.005,
            decaySec: pizzDur * 1.1,
            cutoffHz: 680 * cutoffMult,
            cutoffEndHz: 160,
            pitchStartRatio: 1.04,
            pitchDropSec: 0.035,
            pan: 0.58,
          });
          playTone({
            freq: subFreq,
            type: 'sine',
            gain: 0.14 * gainScale,
            attackSec: 0.005,
            decaySec: pizzDur * 1.25,
            cutoffHz: 280 * cutoffMult,
            cutoffEndHz: 140,
            pitchStartRatio: 1.025,
            pitchDropSec: 0.028,
            pan: 0.56,
          });
        }
      }
      return;
    }

    if (articulation === 'con_sordino') {
      const sampledCello = playSample({
        instrument: 'cello',
        midi,
        gain: 0.24 * gainScale,
        attackSec: isPhase ? 0.055 : 0.085,
        sustainSec: Math.max(0.15, decaySec * 0.65),
        releaseSec: Math.max(0.18, decaySec * 0.4),
        cutoffHz: 1100 * cutoffMult,
        q: 1.4,
        pan: VOICE_PAN.cello,
      });
      if (!sampledCello) {
        const celloFreq = midiToFreq(midi);
        playTone({
          freq: celloFreq,
          type: 'triangle',
          gain: 0.13 * gainScale,
          attackSec: isPhase ? 0.055 : 0.085,
          decaySec: decaySec * 1.08,
          cutoffHz: 380 * cutoffMult,
          pan: VOICE_PAN.cello,
        });
        playTone({
          freq: celloFreq,
          type: 'sine',
          gain: 0.11 * gainScale,
          attackSec: isPhase ? 0.05 : 0.075,
          decaySec: decaySec * 1.15,
          cutoffHz: 320 * cutoffMult,
          pan: VOICE_PAN.cello,
        });
        playTone({
          freq: celloFreq,
          type: 'sawtooth',
          gain: 0.065 * gainScale,
          attackSec: isPhase ? 0.06 : 0.09,
          decaySec,
          cutoffHz: 440 * cutoffMult,
          filterType: 'bandpass',
          q: 2.4,
          pan: VOICE_PAN.cello,
        });
      }
      if (withContrabass) {
        const sampledSub = playSample({
          instrument: 'contrabass',
          midi: subMidi,
          gain: 0.22 * gainScale,
          attackSec: isPhase ? 0.065 : 0.095,
          sustainSec: Math.max(0.18, decaySec * 0.7),
          releaseSec: Math.max(0.2, decaySec * 0.42),
          cutoffHz: 750 * cutoffMult,
          q: 1.2,
          pan: 0.58,
        });
        if (!sampledSub) {
          const subFreq = midiToFreq(subMidi);
          playTone({
            freq: subFreq,
            type: 'sawtooth',
            gain: 0.075 * gainScale,
            attackSec: isPhase ? 0.065 : 0.095,
            decaySec: decaySec * 1.15,
            cutoffHz: 230 * cutoffMult,
            pan: 0.58,
          });
          playTone({
            freq: subFreq,
            type: 'sine',
            gain: 0.11 * gainScale,
            attackSec: 0.08,
            decaySec: decaySec * 1.2,
            cutoffHz: 200 * cutoffMult,
            pan: 0.56,
          });
        }
      }
      return;
    }

    // Arco (bowed concert cello)
    const sampledCello = playSample({
      instrument: 'cello',
      midi,
      gain: 0.3 * gainScale,
      attackSec: isPhase ? 0.025 : 0.048,
      sustainSec: Math.max(0.14, decaySec * 0.65),
      releaseSec: Math.max(0.16, decaySec * 0.38),
      cutoffHz: 3600 * cutoffMult,
      pan: VOICE_PAN.cello,
    });
    if (!sampledCello) {
      const celloFreq = midiToFreq(midi);
      playTone({
        freq: celloFreq,
        type: 'triangle',
        gain: 0.19 * gainScale,
        attackSec: isPhase ? 0.025 : 0.04,
        decaySec,
        cutoffHz: 560 * cutoffMult,
        pan: VOICE_PAN.cello,
      });
      playTone({
        freq: celloFreq,
        type: 'sine',
        gain: 0.14 * gainScale,
        attackSec: isPhase ? 0.02 : 0.03,
        decaySec: decaySec * 1.08,
        cutoffHz: 420 * cutoffMult,
        pan: VOICE_PAN.cello,
      });
    }
    if (withContrabass) {
      const sampledSub = playSample({
        instrument: 'contrabass',
        midi: subMidi,
        gain: 0.28 * gainScale,
        attackSec: isPhase ? 0.035 : 0.06,
        sustainSec: Math.max(0.16, decaySec * 0.68),
        releaseSec: Math.max(0.18, decaySec * 0.42),
        cutoffHz: 2200 * cutoffMult,
        pan: 0.58,
      });
      if (!sampledSub) {
        const subFreq = midiToFreq(subMidi);
        playTone({
          freq: subFreq,
          type: 'sawtooth',
          gain: 0.11 * gainScale,
          attackSec: isPhase ? 0.035 : 0.06,
          decaySec: decaySec * 1.15,
          cutoffHz: 320 * cutoffMult,
          pan: 0.58,
        });
        playTone({
          freq: subFreq,
          type: 'sine',
          gain: 0.14 * gainScale,
          attackSec: 0.045,
          decaySec: decaySec * 1.2,
          cutoffHz: 240 * cutoffMult,
          pan: 0.56,
        });
      }
    }
  }

  function emitViolinVoice(
    midi: number,
    gainScale: number,
    decaySec: number,
    articulation: ArticulationId,
    cutoffMult: number,
    palette: SoundPalette
  ): void {
    if (palette === 'synth') {
      const target = getPhysicalTarget();
      if (!target) return;
      playPhysicalBowedString(target, {
        instrument: 'violin',
        freq: midiToFreq(midi),
        gain:
          (articulation === 'pizzicato' ? 0.12 : articulation === 'con_sordino' ? 0.075 : 0.105) *
          gainScale,
        attackSec: articulation === 'con_sordino' ? 0.065 : 0.032,
        decaySec:
          articulation === 'pizzicato'
            ? Math.min(0.45, Math.max(0.09, decaySec * 0.42))
            : articulation === 'con_sordino'
              ? decaySec * 1.1
              : decaySec,
        cutoffHz:
          (articulation === 'pizzicato' ? 2800 : articulation === 'con_sordino' ? 1150 : 1950) *
          cutoffMult,
        pan: VOICE_PAN.violin,
        articulation,
      });
      return;
    }

    if (articulation === 'pizzicato') {
      const pizzDur = Math.min(0.45, Math.max(0.12, decaySec * 0.42));
      const sampled = playSample({
        instrument: 'pizzicato',
        midi,
        gain: 0.27 * gainScale,
        attackSec: 0.004,
        sustainSec: pizzDur * 0.45,
        releaseSec: pizzDur * 0.55,
        cutoffHz: 4800 * cutoffMult,
        cutoffEndHz: 1400,
        pan: VOICE_PAN.violin,
      });
      if (!sampled) {
        playTone({
          freq: midiToFreq(midi),
          type: 'triangle',
          gain: 0.125 * gainScale,
          attackSec: 0.004,
          decaySec: pizzDur,
          cutoffHz: 2800 * cutoffMult,
          cutoffEndHz: 520,
          q: 1.2,
          pitchStartRatio: 1.05,
          pitchDropSec: 0.024,
          pan: VOICE_PAN.violin,
        });
      }
      return;
    }

    if (articulation === 'con_sordino') {
      const sampled = playSample({
        instrument: 'violin',
        midi,
        gain: 0.2 * gainScale,
        attackSec: 0.065,
        sustainSec: Math.max(0.14, decaySec * 0.65),
        releaseSec: Math.max(0.16, decaySec * 0.4),
        cutoffHz: 1550 * cutoffMult,
        q: 1.45,
        pan: VOICE_PAN.violin,
      });
      if (!sampled) {
        const violinFreq = midiToFreq(midi);
        playTone({
          freq: violinFreq,
          type: 'triangle',
          gain: 0.072 * gainScale,
          attackSec: 0.065,
          decaySec: decaySec * 1.1,
          cutoffHz: 1150 * cutoffMult,
          pan: VOICE_PAN.violin,
        });
        playTone({
          freq: violinFreq,
          type: 'sawtooth',
          gain: 0.042 * gainScale,
          attackSec: 0.07,
          decaySec,
          cutoffHz: 1050 * cutoffMult,
          filterType: 'bandpass',
          q: 2.6,
          pan: VOICE_PAN.violin,
        });
      }
      return;
    }

    const sampled = playSample({
      instrument: 'violin',
      midi,
      gain: 0.25 * gainScale,
      attackSec: 0.032,
      sustainSec: Math.max(0.12, decaySec * 0.65),
      releaseSec: Math.max(0.14, decaySec * 0.38),
      cutoffHz: 5600 * cutoffMult,
      pan: VOICE_PAN.violin,
    });
    if (!sampled) {
      playTone({
        freq: midiToFreq(midi),
        type: 'triangle',
        gain: 0.1 * gainScale,
        attackSec: 0.025,
        decaySec,
        cutoffHz: 1850 * cutoffMult,
        pan: VOICE_PAN.violin,
      });
    }
  }

  function emitFluteVoice(
    midi: number,
    gainScale: number,
    decaySec: number,
    articulation: ArticulationId,
    cutoffMult: number,
    withClarinet: boolean,
    phraseGain: number,
    palette: SoundPalette
  ): void {
    const fluteGain = 0.09 * gainScale;
    const reedMidi = midi - 12;

    if (palette === 'synth') {
      const target = getPhysicalTarget();
      if (!target) return;
      const fluteFreq = midiToFreq(midi);
      const reedFreq = midiToFreq(reedMidi);
      const shortDur = Math.min(0.28, Math.max(0.09, decaySec * 0.35));

      playPhysicalFlute(target, {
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
            ? shortDur
            : articulation === 'con_sordino'
              ? decaySec * 1.12
              : decaySec,
        cutoffHz:
          (articulation === 'pizzicato' ? 2900 : articulation === 'con_sordino' ? 1650 : 2700) *
          cutoffMult,
        ...(articulation === 'pizzicato' ? { cutoffEndHz: 1200 } : {}),
        pan: VOICE_PAN.flute,
        articulation,
      });

      if (withClarinet) {
        if (articulation === 'pizzicato') {
          playTone({
            freq: reedFreq,
            type: 'square',
            gain: Math.min(0.075, fluteGain * 0.65),
            attackSec: 0.008,
            decaySec: shortDur * 1.05,
            cutoffHz: 1350 * cutoffMult,
            cutoffEndHz: 540,
            pan: -0.12,
          });
          playTone({
            freq: reedFreq,
            type: 'triangle',
            gain: 0.05 * phraseGain,
            attackSec: 0.008,
            decaySec: shortDur,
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
            decaySec: decaySec * 1.12,
            cutoffHz: 720 * cutoffMult,
            pan: -0.12,
          });
          playTone({
            freq: reedFreq,
            type: 'triangle',
            gain: 0.038 * phraseGain,
            attackSec: 0.075,
            decaySec,
            cutoffHz: 660 * cutoffMult,
            pan: -0.12,
          });
        } else {
          playTone({
            freq: reedFreq,
            type: 'square',
            gain: Math.min(0.08, fluteGain * 0.68),
            attackSec: 0.04,
            decaySec: decaySec * 1.12,
            cutoffHz: 1050 * cutoffMult,
            pan: -0.12,
          });
          playTone({
            freq: reedFreq,
            type: 'triangle',
            gain: 0.052 * phraseGain,
            attackSec: 0.045,
            decaySec,
            cutoffHz: 900 * cutoffMult,
            pan: -0.12,
          });
        }
      }
      return;
    }

    if (articulation === 'pizzicato') {
      const shortDur = Math.min(0.28, Math.max(0.09, decaySec * 0.35));
      const sampledFlute = playSample({
        instrument: 'flute',
        midi,
        gain: 0.22 * gainScale,
        attackSec: 0.008,
        sustainSec: shortDur * 0.45,
        releaseSec: shortDur * 0.55,
        cutoffHz: 5600 * cutoffMult,
        cutoffEndHz: 2200,
        pan: VOICE_PAN.flute,
      });
      if (!sampledFlute) {
        playTone({
          freq: midiToFreq(midi),
          type: 'sine',
          gain: fluteGain * 1.05,
          attackSec: 0.006,
          decaySec: shortDur,
          cutoffHz: 2900 * cutoffMult,
          cutoffEndHz: 1200,
          pan: VOICE_PAN.flute,
        });
      }
      if (withClarinet) {
        const sampledClar = playSample({
          instrument: 'clarinet',
          midi: reedMidi,
          gain: 0.19 * gainScale,
          attackSec: 0.008,
          sustainSec: shortDur * 0.5,
          releaseSec: shortDur * 0.55,
          cutoffHz: 2800 * cutoffMult,
          cutoffEndHz: 1050,
          pan: -0.12,
        });
        if (!sampledClar) {
          const reedFreq = midiToFreq(reedMidi);
          playTone({
            freq: reedFreq,
            type: 'square',
            gain: Math.min(0.08, fluteGain * 0.68),
            attackSec: 0.008,
            decaySec: shortDur * 1.05,
            cutoffHz: 1350 * cutoffMult,
            cutoffEndHz: 540,
            pan: -0.12,
          });
          playTone({
            freq: reedFreq,
            type: 'triangle',
            gain: 0.052 * phraseGain,
            attackSec: 0.008,
            decaySec: shortDur,
            cutoffHz: 1100 * cutoffMult,
            cutoffEndHz: 480,
            pan: -0.12,
          });
        }
      }
      return;
    }

    if (articulation === 'con_sordino') {
      const sampledFlute = playSample({
        instrument: 'flute',
        midi,
        gain: 0.17 * gainScale,
        attackSec: 0.065,
        sustainSec: Math.max(0.14, decaySec * 0.65),
        releaseSec: Math.max(0.16, decaySec * 0.42),
        cutoffHz: 2100 * cutoffMult,
        pan: VOICE_PAN.flute,
      });
      if (!sampledFlute) {
        playTone({
          freq: midiToFreq(midi),
          type: 'sine',
          gain: fluteGain * 0.72,
          attackSec: 0.065,
          decaySec: decaySec * 1.12,
          cutoffHz: 1650 * cutoffMult,
          pan: VOICE_PAN.flute,
        });
      }
      if (withClarinet) {
        const sampledClar = playSample({
          instrument: 'clarinet',
          midi: reedMidi,
          gain: 0.16 * gainScale,
          attackSec: 0.07,
          sustainSec: Math.max(0.14, decaySec * 0.68),
          releaseSec: Math.max(0.16, decaySec * 0.42),
          cutoffHz: 1200 * cutoffMult,
          pan: -0.12,
        });
        if (!sampledClar) {
          const reedFreq = midiToFreq(reedMidi);
          playTone({
            freq: reedFreq,
            type: 'square',
            gain: Math.min(0.055, fluteGain * 0.52),
            attackSec: 0.07,
            decaySec: decaySec * 1.12,
            cutoffHz: 720 * cutoffMult,
            pan: -0.12,
          });
          playTone({
            freq: reedFreq,
            type: 'triangle',
            gain: 0.04 * phraseGain,
            attackSec: 0.075,
            decaySec,
            cutoffHz: 660 * cutoffMult,
            pan: -0.12,
          });
        }
      }
      return;
    }

    const sampledFlute = playSample({
      instrument: 'flute',
      midi,
      gain: 0.21 * gainScale,
      attackSec: 0.035,
      sustainSec: Math.max(0.14, decaySec * 0.65),
      releaseSec: Math.max(0.15, decaySec * 0.38),
      cutoffHz: 6800 * cutoffMult,
      pan: VOICE_PAN.flute,
    });
    if (!sampledFlute) {
      playTone({
        freq: midiToFreq(midi),
        type: 'sine',
        gain: fluteGain,
        attackSec: 0.035,
        decaySec,
        cutoffHz: 2600 * cutoffMult,
        pan: VOICE_PAN.flute,
      });
    }
    if (withClarinet) {
      const sampledClar = playSample({
        instrument: 'clarinet',
        midi: reedMidi,
        gain: 0.2 * gainScale,
        attackSec: 0.04,
        sustainSec: Math.max(0.15, decaySec * 0.68),
        releaseSec: Math.max(0.16, decaySec * 0.4),
        cutoffHz: 3200 * cutoffMult,
        pan: -0.12,
      });
      if (!sampledClar) {
        const reedFreq = midiToFreq(reedMidi);
        playTone({
          freq: reedFreq,
          type: 'square',
          gain: Math.min(0.085, fluteGain * 0.72),
          attackSec: 0.04,
          decaySec: decaySec * 1.12,
          cutoffHz: 1050 * cutoffMult,
          pan: -0.12,
        });
        playTone({
          freq: reedFreq,
          type: 'triangle',
          gain: 0.055 * phraseGain,
          attackSec: 0.045,
          decaySec,
          cutoffHz: 900 * cutoffMult,
          pan: -0.12,
        });
      }
    }
  }

  function emitHornVoice(
    midi: number,
    layerGainScale: number,
    decaySec: number,
    attackSec: number,
    articulation: ArticulationId,
    cutoffMult: number,
    palette: SoundPalette
  ): void {
    if (palette === 'synth') {
      const target = getPhysicalTarget();
      if (!target) return;
      playPhysicalFrenchHorn(target, {
        freq: midiToFreq(midi),
        gain:
          (articulation === 'pizzicato' ? 0.125 : articulation === 'con_sordino' ? 0.082 : 0.12) *
          layerGainScale,
        attackSec:
          articulation === 'pizzicato'
            ? 0.016
            : articulation === 'con_sordino'
              ? attackSec + 0.04
              : attackSec,
        decaySec:
          articulation === 'pizzicato'
            ? Math.min(0.45, Math.max(0.14, decaySec * 0.42))
            : articulation === 'con_sordino'
              ? decaySec * 1.1
              : decaySec,
        cutoffHz:
          (articulation === 'pizzicato' ? 1050 : articulation === 'con_sordino' ? 520 : 880) *
          cutoffMult,
        ...(articulation === 'pizzicato' ? { cutoffEndHz: 380 } : {}),
        ...(articulation === 'con_sordino' ? { q: 1.3 } : {}),
        pan: VOICE_PAN.horn,
        articulation,
      });
      return;
    }

    if (articulation === 'pizzicato') {
      const shortDur = Math.min(0.45, Math.max(0.14, decaySec * 0.42));
      const sampled = playSample({
        instrument: 'horn',
        midi,
        gain: 0.24 * layerGainScale,
        attackSec: 0.015,
        sustainSec: shortDur * 0.45,
        releaseSec: shortDur * 0.55,
        cutoffHz: 2600 * cutoffMult,
        cutoffEndHz: 950,
        pan: VOICE_PAN.horn,
      });
      if (!sampled) {
        playTone({
          freq: midiToFreq(midi),
          type: 'triangle',
          gain: 0.135 * layerGainScale,
          attackSec: 0.015,
          decaySec: shortDur,
          cutoffHz: 920 * cutoffMult,
          cutoffEndHz: 380,
          pan: VOICE_PAN.horn,
        });
      }
      return;
    }

    if (articulation === 'con_sordino') {
      const sampled = playSample({
        instrument: 'horn',
        midi,
        gain: 0.18 * layerGainScale,
        attackSec: attackSec + 0.04,
        sustainSec: Math.max(0.18, decaySec * 0.65),
        releaseSec: Math.max(0.18, decaySec * 0.42),
        cutoffHz: 1050 * cutoffMult,
        q: 1.4,
        pan: VOICE_PAN.horn,
      });
      if (!sampled) {
        playTone({
          freq: midiToFreq(midi),
          type: 'triangle',
          gain: 0.088 * layerGainScale,
          attackSec: attackSec + 0.04,
          decaySec: decaySec * 1.1,
          cutoffHz: Math.min(720 * cutoffMult, 520),
          q: 1.3,
          pan: VOICE_PAN.horn,
        });
      }
      return;
    }

    const sampled = playSample({
      instrument: 'horn',
      midi,
      gain: 0.23 * layerGainScale,
      attackSec,
      sustainSec: Math.max(0.16, decaySec * 0.65),
      releaseSec: Math.max(0.18, decaySec * 0.4),
      cutoffHz: 3200 * cutoffMult,
      pan: VOICE_PAN.horn,
    });
    if (!sampled) {
      playTone({
        freq: midiToFreq(midi),
        type: 'triangle',
        gain: 0.13 * layerGainScale,
        attackSec,
        decaySec,
        cutoffHz: 720 * cutoffMult,
        pan: VOICE_PAN.horn,
      });
    }
  }

  function emitHarpVoice(
    midi: number,
    gainScale: number,
    decaySec: number,
    articulation: ArticulationId,
    cutoffMult: number,
    withCelesta: boolean,
    palette: SoundPalette
  ): void {
    const harpFreq = midiToFreq(midi);

    if (palette === 'synth') {
      const target = getPhysicalTarget();
      if (!target) return;
      const shortDur = Math.min(0.45, Math.max(0.14, decaySec * 0.55));
      playPhysicalHarp(target, {
        freq: harpFreq,
        gain:
          (articulation === 'pizzicato' ? 0.095 : articulation === 'con_sordino' ? 0.072 : 0.095) *
          gainScale,
        decaySec:
          articulation === 'pizzicato'
            ? shortDur
            : articulation === 'con_sordino'
              ? Math.max(0.28, decaySec * 0.72)
              : decaySec,
        cutoffMult,
        pan: VOICE_PAN.harp,
        articulation,
      });

      if (withCelesta) {
        if (articulation === 'pizzicato') {
          playTone({
            freq: harpFreq,
            type: 'triangle',
            gain: 0.07 * gainScale,
            attackSec: 0.004,
            decaySec: shortDur * 1.2,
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
            decaySec: shortDur * 0.75,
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
            decaySec: Math.max(0.32, decaySec * 0.9),
            cutoffHz: 1750 * cutoffMult,
            pan: -0.44,
            startOffsetSec: 0.01,
          });
          playTone({
            freq: harpFreq * 2.756,
            type: 'sine',
            gain: 0.024 * gainScale,
            attackSec: 0.01,
            decaySec: Math.max(0.2, decaySec * 0.5),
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
            decaySec: Math.max(0.45, decaySec * 1.25),
            cutoffHz: 3200 * cutoffMult,
            pan: -0.44,
            startOffsetSec: 0.01,
          });
          playTone({
            freq: harpFreq * 2.756,
            type: 'sine',
            gain: 0.04 * gainScale,
            attackSec: 0.004,
            decaySec: Math.max(0.24, decaySec * 0.7),
            cutoffHz: 3400 * cutoffMult,
            pan: -0.4,
            startOffsetSec: 0.01,
          });
        }
      }
      return;
    }

    if (articulation === 'pizzicato') {
      const shortDur = Math.min(0.45, Math.max(0.14, decaySec * 0.55));
      const sampledHarp = playSample({
        instrument: 'harp',
        midi,
        gain: 0.24 * gainScale,
        attackSec: 0.004,
        sustainSec: shortDur * 0.45,
        releaseSec: shortDur * 0.55,
        cutoffHz: 4800 * cutoffMult,
        cutoffEndHz: 1400,
        pan: VOICE_PAN.harp,
      });
      if (!sampledHarp) {
        playTone({
          freq: harpFreq,
          type: 'sine',
          gain: 0.105 * gainScale,
          attackSec: 0.004,
          decaySec: shortDur,
          cutoffHz: 2600 * cutoffMult,
          cutoffEndHz: 750,
          pan: VOICE_PAN.harp,
        });
      }
      if (withCelesta) {
        const sampledCel = playSample({
          instrument: 'celesta',
          midi: Math.min(96, midi + 12),
          gain: 0.17 * gainScale,
          attackSec: 0.004,
          sustainSec: shortDur * 0.5,
          releaseSec: shortDur * 0.6,
          cutoffHz: 6200 * cutoffMult,
          cutoffEndHz: 2200,
          pan: -0.44,
          startOffsetSec: 0.01,
        });
        if (!sampledCel) {
          playTone({
            freq: harpFreq,
            type: 'triangle',
            gain: 0.075 * gainScale,
            attackSec: 0.004,
            decaySec: shortDur * 1.2,
            cutoffHz: 2800 * cutoffMult,
            cutoffEndHz: 900,
            pan: -0.44,
            startOffsetSec: 0.01,
          });
          playTone({
            freq: harpFreq * 2.756,
            type: 'sine',
            gain: 0.038 * gainScale,
            attackSec: 0.004,
            decaySec: shortDur * 0.75,
            cutoffHz: 3100 * cutoffMult,
            cutoffEndHz: 1100,
            pan: -0.4,
            startOffsetSec: 0.01,
          });
        }
      }
      return;
    }

    if (articulation === 'con_sordino') {
      const sampledHarp = playSample({
        instrument: 'harp',
        midi,
        gain: 0.18 * gainScale,
        attackSec: 0.014,
        sustainSec: Math.max(0.2, decaySec * 0.5),
        releaseSec: Math.max(0.18, decaySec * 0.4),
        cutoffHz: 2100 * cutoffMult,
        pan: VOICE_PAN.harp,
      });
      if (!sampledHarp) {
        playTone({
          freq: harpFreq,
          type: 'sine',
          gain: 0.075 * gainScale,
          attackSec: 0.016,
          decaySec: Math.max(0.28, decaySec * 0.72),
          cutoffHz: 1400 * cutoffMult,
          pan: VOICE_PAN.harp,
        });
      }
      if (withCelesta) {
        const sampledCel = playSample({
          instrument: 'celesta',
          midi: Math.min(96, midi + 12),
          gain: 0.14 * gainScale,
          attackSec: 0.012,
          sustainSec: Math.max(0.22, decaySec * 0.55),
          releaseSec: Math.max(0.22, decaySec * 0.45),
          cutoffHz: 2800 * cutoffMult,
          pan: -0.44,
          startOffsetSec: 0.01,
        });
        if (!sampledCel) {
          playTone({
            freq: harpFreq,
            type: 'triangle',
            gain: 0.055 * gainScale,
            attackSec: 0.012,
            decaySec: Math.max(0.32, decaySec * 0.9),
            cutoffHz: 1750 * cutoffMult,
            pan: -0.44,
            startOffsetSec: 0.01,
          });
          playTone({
            freq: harpFreq * 2.756,
            type: 'sine',
            gain: 0.025 * gainScale,
            attackSec: 0.01,
            decaySec: Math.max(0.2, decaySec * 0.5),
            cutoffHz: 2000 * cutoffMult,
            pan: -0.4,
            startOffsetSec: 0.01,
          });
        }
      }
      return;
    }

    const sampledHarp = playSample({
      instrument: 'harp',
      midi,
      gain: 0.23 * gainScale,
      attackSec: 0.005,
      sustainSec: Math.max(0.22, decaySec * 0.6),
      releaseSec: Math.max(0.22, decaySec * 0.5),
      cutoffHz: 6000 * cutoffMult,
      pan: VOICE_PAN.harp,
    });
    if (!sampledHarp) {
      playTone({
        freq: harpFreq,
        type: 'sine',
        gain: 0.1 * gainScale,
        attackSec: 0.008,
        decaySec,
        cutoffHz: 2900 * cutoffMult,
        pan: VOICE_PAN.harp,
      });
    }
    if (withCelesta) {
      const sampledCel = playSample({
        instrument: 'celesta',
        midi: Math.min(96, midi + 12),
        gain: 0.18 * gainScale,
        attackSec: 0.005,
        sustainSec: Math.max(0.24, decaySec * 0.65),
        releaseSec: Math.max(0.28, decaySec * 0.55),
        cutoffHz: 7200 * cutoffMult,
        pan: -0.44,
        startOffsetSec: 0.01,
      });
      if (!sampledCel) {
        playTone({
          freq: harpFreq,
          type: 'triangle',
          gain: 0.075 * gainScale,
          attackSec: 0.005,
          decaySec: Math.max(0.45, decaySec * 1.25),
          cutoffHz: 3200 * cutoffMult,
          pan: -0.44,
          startOffsetSec: 0.01,
        });
        playTone({
          freq: harpFreq * 2.756,
          type: 'sine',
          gain: 0.042 * gainScale,
          attackSec: 0.004,
          decaySec: Math.max(0.24, decaySec * 0.7),
          cutoffHz: 3400 * cutoffMult,
          pan: -0.4,
          startOffsetSec: 0.01,
        });
      }
    }
  }

  return {
    async setEnabled(on: boolean, palette?: SoundPalette): Promise<void> {
      if (palette === 'acoustic' || palette === 'synth') {
        currentPalette = palette;
      }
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

      // Lazily load and decode orchestral MP3 buffers ONLY in Acoustic palette
      maybePreloadAcoustic(activeCtx);

      if (masterGain) {
        masterGain.gain.setTargetAtTime(
          currentPalette === 'synth' ? 0.34 : 0.42,
          activeCtx.currentTime,
          0.04
        );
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

    setPalette(palette: SoundPalette): void {
      const next: SoundPalette = palette === 'synth' ? 'synth' : 'acoustic';
      currentPalette = next;
      applyPaletteGain();
      if (enabled && next === 'acoustic') {
        const activeCtx = ensureContext();
        maybePreloadAcoustic(activeCtx);
      }
    },

    getSampleStatus(): SamplerLoadState {
      return sampler.getStatus();
    },

    onSampleStatusChange(listener: (status: SamplerLoadState) => void): () => void {
      return sampler.onStatusChange(listener);
    },

    triggerStep(step: number, measure: number, state: GameState): void {
      if (!enabled) return;
      const activeCtx = ctx;
      if (!activeCtx || activeCtx.state !== 'running') return;

      if (state.hall && HALLS[state.hall] && state.hall !== currentHallId) {
        currentHallId = state.hall;
        applyHall(state.hall);
      }

      const palette: SoundPalette = state.soundPalette === 'synth' ? 'synth' : 'acoustic';
      if (palette !== currentPalette) {
        currentPalette = palette;
        applyPaletteGain();
        maybePreloadAcoustic(activeCtx);
      }

      const m = Number.isFinite(measure) ? Math.max(0, Math.floor(measure)) : 0;
      const bar = m % 4;
      const mode = MODES[state.mode] ?? MODES.c_major;
      const formId: FormId = state.form && FORMS[state.form] ? state.form : 'strophic';
      const pieceId: PieceId = state.piece && PIECES[state.piece] ? state.piece : 'morning_prelude';
      const useLegacyFormMode = pieceId === 'morning_prelude' && formId !== 'strophic';
      const stepsPerBar = useLegacyFormMode ? 16 : getPieceStepCount(pieceId);
      const s = ((Math.floor(step) % stepsPerBar) + stepsPerBar) % stepsPerBar;
      const articulation = getActiveArticulation(state);
      const chordRoot = useLegacyFormMode
        ? getChordRoot(state.eraIndex, m)
        : getPieceChordRoot(pieceId, m);
      const phraseGain = useLegacyFormMode ? 1.0 : getPiecePhraseGain(pieceId, m);
      const bpm = Math.max(60, Math.min(140, state.bpm || 84));
      const stepSec = 60 / bpm / 4;
      const voices = state.voices;
      let activeVoiceCount = 0;
      for (const id of VOICE_ORDER) {
        if ((voices[id] ?? 0) >= 1) activeVoiceCount += 1;
      }

      const metroSteps = useLegacyFormMode
        ? getFormVoiceSteps(formId, 'metronome', m)
        : getPieceVoiceSteps(pieceId, formId, 'metronome', m);
      const celloSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'cello', m) : [];
      const violinSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'violin', m) : [];
      const fluteSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'flute', m) : [];
      const hornSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'horn', m) : [];
      const harpSteps = useLegacyFormMode ? getFormVoiceSteps(formId, 'harp', m) : [];

      const melodicEnsembleActive = (voices.cello ?? 0) >= 1 || (voices.violin ?? 0) >= 1;
      const fullEnsembleActive = (voices.violin ?? 0) >= 1 || (voices.flute ?? 0) >= 1;

      const pieceKey = getPieceKeySignature(pieceId);
      const motifKey: PieceKeySignature = useLegacyFormMode
        ? mode
        : {
            tonicMidi: shiftMidiForMode(pieceKey.tonicMidi, mode.id),
            scaleSemitones: pieceKey.scaleSemitones,
          };

      // 0. Chamber Piano (active from minute 1 on all 8 classical pieces whenever any voice is active!)
      if (!useLegacyFormMode && activeVoiceCount >= 1) {
        const pianoEvent = getPiecePianoEvent(pieceId, m, s);
        if (pianoEvent) {
          const pianoDuck = fullEnsembleActive ? 0.78 : melodicEnsembleActive ? 0.88 : 1.0;
          const baseGain = 0.24 * (pianoEvent.gainMult ?? 1.0) * phraseGain * pianoDuck;
          const durSec = stepSec * (pianoEvent.decayMult ?? 4.5);
          const cutoffMult = pianoEvent.cutoffMult ?? 1.0;
          const primaryMidi = shiftMidiForMode(pianoEvent.midi, mode.id);
          emitPianoNote(primaryMidi, baseGain, durSec, articulation, cutoffMult, palette);
          if (pianoEvent.extraMidis) {
            const extraCount = pianoEvent.extraMidis.length;
            const extraGainScale = palette === 'synth' && extraCount > 2 ? 0.64 : 0.72;
            for (let i = 0; i < extraCount; i++) {
              const extraMidi = pianoEvent.extraMidis[i];
              emitPianoNote(
                shiftMidiForMode(extraMidi, mode.id),
                baseGain * extraGainScale,
                durSec * 0.95,
                articulation,
                cutoffMult * 0.95,
                palette,
                palette === 'synth' ? PIANO_PAN + (i % 2 === 0 ? 0.05 : -0.04) : PIANO_PAN,
                palette === 'synth' ? i * 0.006 : 0
              );
            }
          }
        }
      }

      // 1. Pulse Metronome (recorded Woodblock sample in Acoustic; triangle pulse in Synth; muted if metronomeClickMuted)
      if ((voices.metronome ?? 0) >= 1 && !state.metronomeClickMuted && metroSteps.includes(s)) {
        const isDownbeat = s === 0;
        const metroSoftScale = melodicEnsembleActive ? 0.35 : 1.0;
        const woodMidi = isDownbeat ? 76 : 71;
        const sampled =
          palette === 'acoustic' &&
          playSample({
            instrument: 'woodblock',
            midi: woodMidi,
            gain: (isDownbeat ? 0.14 : 0.085) * metroSoftScale * phraseGain,
            attackSec: 0.003,
            sustainSec: 0.03,
            releaseSec: 0.07,
            cutoffHz: isDownbeat ? 2800 : 2100,
            pan: VOICE_PAN.metronome,
          });
        if (!sampled) {
          playTone({
            freq: isDownbeat ? midiToFreq(mode.tonicMidi + 12) : midiToFreq(mode.tonicMidi + 7),
            type: 'triangle',
            gain: (isDownbeat ? 0.08 : 0.045) * metroSoftScale * phraseGain,
            attackSec: 0.004,
            decaySec: Math.min(0.08, stepSec * 0.45),
            cutoffHz: isDownbeat ? 1500 : 1100,
            pan: VOICE_PAN.metronome,
          });
        }
      }

      // 2. Chamber Cello (+ Contrabass 16' Chair)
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
                  return { midi: scaleMidi(mode, degree, -1), decayMult };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'cello', m, s)
          : null;

      if (celloEvent) {
        const celloMidi = useLegacyFormMode
          ? celloEvent.midi
          : shiftMidiForMode(celloEvent.midi, mode.id);
        const decaySec = stepSec * (celloEvent.decayMult ?? 6.5);
        const gainScale = (celloEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = celloEvent.cutoffMult ?? 1.0;
        const isPhase = useLegacyFormMode && formId === 'minimalist_phase';
        const hasContrabass = isChairEngaged(state, 'contrabass');

        emitCelloVoice(
          celloMidi,
          gainScale,
          decaySec,
          articulation,
          cutoffMult,
          isPhase,
          hasContrabass,
          palette
        );

        if (celloEvent.extraMidis) {
          for (const extraMidi of celloEvent.extraMidis) {
            const shiftedExtra = useLegacyFormMode
              ? extraMidi
              : shiftMidiForMode(extraMidi, mode.id);
            if (palette === 'synth') {
              playTone({
                freq: midiToFreq(shiftedExtra),
                type: 'triangle',
                gain: (articulation === 'con_sordino' ? 0.075 : 0.1) * gainScale,
                attackSec: articulation === 'pizzicato' ? 0.005 : 0.05,
                decaySec:
                  articulation === 'pizzicato'
                    ? Math.min(0.45, Math.max(0.12, decaySec * 0.45))
                    : decaySec,
                cutoffHz: (articulation === 'con_sordino' ? 420 : 620) * cutoffMult,
                ...(articulation === 'pizzicato' ? { cutoffEndHz: 240 } : {}),
                pan: VOICE_PAN.cello * 0.85,
              });
            } else {
              emitCelloVoice(
                shiftedExtra,
                gainScale * 0.62,
                decaySec,
                articulation,
                cutoffMult,
                isPhase,
                false,
                palette
              );
            }
          }
        }
      }

      // 3. Solo Violin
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
                  return { midi: scaleMidi(mode, degree, 0), decayMult };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'violin', m, s)
          : null;

      if (violinEvent) {
        const violinMidi = useLegacyFormMode
          ? violinEvent.midi
          : shiftMidiForMode(violinEvent.midi, mode.id);
        const decaySec = stepSec * (violinEvent.decayMult ?? 2.4);
        const gainScale = (violinEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = violinEvent.cutoffMult ?? 1.0;

        emitViolinVoice(violinMidi, gainScale, decaySec, articulation, cutoffMult, palette);
      }

      // 4. Concert Flute (+ Chalumeau Clarinet Chair)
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
                  return { midi: scaleMidi(mode, degree, 1), gainMult, decayMult };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'flute', m, s)
          : null;

      if (fluteEvent) {
        const fluteMidi = useLegacyFormMode
          ? fluteEvent.midi
          : shiftMidiForMode(fluteEvent.midi, mode.id);
        const decaySec = stepSec * (fluteEvent.decayMult ?? 3.4);
        const gainScale = (fluteEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = fluteEvent.cutoffMult ?? 1.0;
        const hasClarinet = isChairEngaged(state, 'clarinet');

        emitFluteVoice(
          fluteMidi,
          gainScale,
          decaySec,
          articulation,
          cutoffMult,
          hasClarinet,
          phraseGain,
          palette
        );
      }

      // 5. French Horn (+ Stopped Horn Echo Motif)
      const hornEvent: PieceNoteEvent | null =
        (voices.horn ?? 0) >= 1
          ? useLegacyFormMode
            ? hornSteps.includes(s)
              ? (() => {
                  const degree =
                    formId === 'passacaglia'
                      ? 0
                      : formId === 'minimalist_phase'
                        ? chordRoot + (m % 2 === 0 ? 0 : 4)
                        : s === 0
                          ? chordRoot
                          : chordRoot + 2;
                  const midi =
                    formId === 'passacaglia'
                      ? scaleMidi(mode, 0, -1)
                      : scaleMidi(mode, degree, -1) + 7;
                  const decayMult =
                    formId === 'passacaglia' ? 13.5 : formId === 'minimalist_phase' ? 8.0 : 6.0;
                  return { midi, decayMult };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'horn', m, s)
          : null;

      if (hornEvent) {
        const hornMidi = useLegacyFormMode
          ? hornEvent.midi
          : shiftMidiForMode(hornEvent.midi, mode.id);
        const decaySec = stepSec * (hornEvent.decayMult ?? 6.0);
        const gainScale = (hornEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = hornEvent.cutoffMult ?? 1.0;
        const attackSec =
          useLegacyFormMode && formId === 'passacaglia'
            ? 0.08
            : useLegacyFormMode && formId === 'minimalist_phase'
              ? 0.12
              : 0.06;

        emitHornVoice(hornMidi, gainScale, decaySec, attackSec, articulation, cutoffMult, palette);
        if (hornEvent.extraMidis) {
          for (const extraMidi of hornEvent.extraMidis) {
            const shiftedExtra = useLegacyFormMode
              ? extraMidi
              : shiftMidiForMode(extraMidi, mode.id);
            emitHornVoice(
              shiftedExtra,
              gainScale * 0.65,
              decaySec,
              attackSec,
              articulation,
              cutoffMult,
              palette
            );
          }
        }
        if (isMotifEngaged(state, 'stopped_horn_echo')) {
          playMutedHornEcho(hornMidi, stepSec * 2, gainScale, stepSec * 4.5, palette);
        }
      } else if (
        isMotifEngaged(state, 'stopped_horn_echo') &&
        (voices.horn ?? 0) === 0 &&
        activeVoiceCount >= 2 &&
        s === stepsPerBar - 4 &&
        bar % 2 === 1
      ) {
        const distantMidi = scaleMidi(motifKey, chordRoot + 4, -1) + 7;
        playMutedHornEcho(distantMidi, 0, 0.78 * phraseGain, stepSec * 5.0, palette);
      }

      // 6. Harp & Timpani (+ Celesta Bell-Plate Chair)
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
                  return { midi: scaleMidi(mode, degree, 1), decayMult: 3.2 };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'harp', m, s)
          : null;

      if (harpEvent) {
        const harpMidi = useLegacyFormMode
          ? harpEvent.midi
          : shiftMidiForMode(harpEvent.midi, mode.id);
        const decaySec = stepSec * (harpEvent.decayMult ?? 3.2);
        const gainScale = (harpEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = harpEvent.cutoffMult ?? 1.0;
        const hasCelesta = isChairEngaged(state, 'celesta');

        emitHarpVoice(harpMidi, gainScale, decaySec, articulation, cutoffMult, hasCelesta, palette);
      }

      // Noble Timpani stroke on section arrival downbeats when Harp & Timpani is active (Acoustic only)
      if (
        palette === 'acoustic' &&
        (voices.harp ?? 0) >= 1 &&
        !useLegacyFormMode &&
        s === 0 &&
        (m % 4 === 0 || m % 16 === 15)
      ) {
        const rawTimpMidi = motifKey.tonicMidi - 12;
        const timpMidi = rawTimpMidi > 53 ? rawTimpMidi - 12 : Math.max(36, rawTimpMidi);
        playSample({
          instrument: 'timpani',
          midi: timpMidi,
          gain: 0.24 * phraseGain,
          attackSec: 0.004,
          sustainSec: 0.45,
          releaseSec: 0.75,
          cutoffHz: articulation === 'con_sordino' ? 750 : 1400,
          pan: TIMPANI_PAN,
        });
      }

      // 7. Encore Motifs (consonant with the active classical piece's key & meter)
      if (activeVoiceCount >= 2) {
        if (
          isMotifEngaged(state, 'hemiola_spark') &&
          (s === 3 || s === 9 || (stepsPerBar === 16 && s === 15))
        ) {
          const degree = chordRoot + (s === 3 ? 4 : s === 9 ? 7 : 9);
          const hemiolaMidi = scaleMidi(motifKey, degree, 1);
          const sampled =
            palette === 'acoustic' &&
            playSample({
              instrument: 'celesta',
              midi: hemiolaMidi,
              gain: 0.14 * phraseGain,
              attackSec: 0.005,
              sustainSec: stepSec * 0.9,
              releaseSec: stepSec * 1.1,
              cutoffHz: 5400,
              pan: -0.28,
            });
          if (!sampled) {
            const hemiolaFreq = midiToFreq(hemiolaMidi);
            playTone({
              freq: hemiolaFreq,
              type: 'triangle',
              gain: 0.065 * phraseGain,
              attackSec: 0.006,
              decaySec: stepSec * 1.9,
              cutoffHz: 2400,
              pan: -0.28,
            });
            playTone({
              freq: hemiolaFreq * 2,
              type: 'sine',
              gain: 0.032 * phraseGain,
              attackSec: 0.005,
              decaySec: stepSec * 1.3,
              cutoffHz: 3000,
              pan: -0.24,
            });
          }
        }

        if (
          isMotifEngaged(state, 'baroque_trill') &&
          ((s === stepsPerBar - 4 && (bar === 1 || bar === 3)) || (s === 6 && bar === 3))
        ) {
          const baseDeg = chordRoot + (s === 6 ? 4 : 6);
          const mordent = [baseDeg, baseDeg + 1, baseDeg] as const;
          const trillSpacing = Math.min(0.065, stepSec * 0.45);
          mordent.forEach((deg, idx) => {
            const trillMidi = scaleMidi(motifKey, deg, 1);
            const sampled =
              palette === 'acoustic' &&
              playSample({
                instrument: 'flute',
                midi: trillMidi,
                gain: (idx === 2 ? 0.14 : 0.11) * phraseGain,
                attackSec: 0.008,
                sustainSec: idx === 2 ? stepSec * 1.4 : trillSpacing * 0.8,
                releaseSec: idx === 2 ? stepSec * 1.0 : trillSpacing * 0.6,
                cutoffHz: 5200,
                pan: -0.32,
                startOffsetSec: idx * trillSpacing,
              });
            if (!sampled) {
              playTone({
                freq: midiToFreq(trillMidi),
                type: idx === 1 ? 'sine' : 'triangle',
                gain: (idx === 2 ? 0.065 : 0.055) * phraseGain,
                attackSec: 0.008,
                decaySec: idx === 2 ? stepSec * 2.4 : trillSpacing * 1.4,
                cutoffHz: 2500,
                pan: -0.32,
                startOffsetSec: idx * trillSpacing,
              });
            }
          });
        }

        if (
          isMotifEngaged(state, 'contrapuntal_inversion') &&
          (s === 2 || s === 6 || s === 10 || (stepsPerBar === 16 && s === 14))
        ) {
          const idx = Math.floor((s - 2) / 4);
          const degree = chordRoot + INVERSION_PATTERN[idx];
          const mirrorMidi = scaleMidi(motifKey, degree, 0);
          const sampled =
            palette === 'acoustic' &&
            playSample({
              instrument: 'clarinet',
              midi: mirrorMidi,
              gain: 0.16 * phraseGain,
              attackSec: 0.02,
              sustainSec: stepSec * 1.5,
              releaseSec: stepSec * 1.1,
              cutoffHz: 2800,
              pan: 0.22,
            });
          if (!sampled) {
            const mirrorFreq = midiToFreq(mirrorMidi);
            playTone({
              freq: mirrorFreq,
              type: 'triangle',
              gain: 0.072 * phraseGain,
              attackSec: 0.02,
              decaySec: stepSec * 2.6,
              cutoffHz: 1550,
              pan: 0.22,
            });
            playTone({
              freq: mirrorFreq,
              type: 'sine',
              gain: 0.048 * phraseGain,
              attackSec: 0.025,
              decaySec: stepSec * 2.8,
              cutoffHz: 1200,
              pan: 0.22,
            });
          }
        }
      }
    },

    playPremiereChord(modeId: ModeId, hallId?: HallId): void {
      runWithContext(hallId, () => {
        const mode = MODES[modeId] ?? MODES.c_major;
        const degrees = [0, 2, 4, 7, 9];
        degrees.forEach((deg, idx) => {
          const chordMidi = scaleMidi(mode, deg, idx === 0 ? -1 : idx >= 3 ? 1 : 0);
          const sampled =
            currentPalette === 'acoustic' &&
            playSample({
              instrument: idx === 0 ? 'timpani' : idx % 2 === 0 ? 'harp' : 'piano',
              midi: chordMidi,
              gain: idx === 0 ? 0.28 : 0.24,
              attackSec: 0.015,
              sustainSec: 0.95,
              releaseSec: 0.75,
              cutoffHz: 5400,
              pan: PREMIERE_PANS[idx] ?? 0,
              startOffsetSec: idx * 0.075,
            });
          if (!sampled) {
            playTone({
              freq: midiToFreq(chordMidi),
              type: idx % 2 === 0 ? 'triangle' : 'sine',
              gain: 0.12,
              attackSec: 0.04,
              decaySec: 1.6,
              cutoffHz: 2200,
              pan: PREMIERE_PANS[idx] ?? 0,
              startOffsetSec: idx * 0.075,
            });
          }
        });
      });
    },

    playEtudeCadence(modeId: ModeId, hallId?: HallId): void {
      runWithContext(hallId, () => {
        const mode = MODES[modeId] ?? MODES.c_major;
        CADENCE_DEGREES.forEach((deg, idx) => {
          const cadMidi = scaleMidi(mode, deg, CADENCE_OCTAVES[idx]);
          const sampled =
            currentPalette === 'acoustic' &&
            playSample({
              instrument: idx === 2 ? 'celesta' : 'harp',
              midi: cadMidi,
              gain: 0.22,
              attackSec: 0.01,
              sustainSec: 0.55,
              releaseSec: 0.5,
              cutoffHz: 6000,
              pan: CADENCE_PANS[idx],
              startOffsetSec: idx * 0.08,
            });
          if (!sampled) {
            playTone({
              freq: midiToFreq(cadMidi),
              type: idx === 1 ? 'sine' : 'triangle',
              gain: 0.095,
              attackSec: 0.03,
              decaySec: 0.95,
              cutoffHz: 2100,
              pan: CADENCE_PANS[idx],
              startOffsetSec: idx * 0.08,
            });
          }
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
      maybePreloadAcoustic(activeCtx);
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
