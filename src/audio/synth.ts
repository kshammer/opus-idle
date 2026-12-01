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
  getPieceStepCount,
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

const VOICE_PAN: Record<VoiceId, number> = {
  violin: -0.52,
  flute: -0.22,
  harp: -0.35,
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

function scaleMidi(mode: ModeDef, degree: number, octaveOffset = 0): number {
  const scale = mode.scaleSemitones;
  const baseLength = Math.max(1, scale.length - 1); // 7 diatonic steps before octave repeat
  const normalized = ((degree % baseLength) + baseLength) % baseLength;
  const octaveShift = Math.floor(degree / baseLength) + octaveOffset;
  return mode.tonicMidi + scale[normalized] + octaveShift * 12;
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
      filter.frequency.value = 3400;
      filter.Q.value = 0.6;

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
      return created;
    } catch {
      return null;
    }
  }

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

  function playMutedHornEcho(freq: number, startOffsetSec: number, gainScale: number, decaySec: number): void {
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

      // 1. Pulse Metronome (muted when metronomeClickMuted is on; automatically softened once strings enter)
      if ((voices.metronome ?? 0) >= 1 && !state.metronomeClickMuted && metroSteps.includes(s)) {
        const isDownbeat = s === 0;
        const metroSoftScale = melodicEnsembleActive ? 0.35 : 1.0;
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

      // 2. Chamber Cello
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
                  return { degree, decayMult, absoluteDegree: true };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'cello', m, s)
          : null;

      if (celloEvent) {
        const baseDegree = celloEvent.absoluteDegree ? celloEvent.degree : chordRoot + celloEvent.degree;
        const octave = -1 + (celloEvent.octaveOffset ?? 0);
        const semitone = celloEvent.semitoneOffset ?? 0;
        const decayMult = celloEvent.decayMult ?? 6.5;
        const gainScale = (celloEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = celloEvent.cutoffMult ?? 1.0;
        const celloMidi = scaleMidi(mode, baseDegree, octave) + semitone;
        const celloFreq = midiToFreq(celloMidi);
        const subFreq = midiToFreq(scaleMidi(mode, baseDegree, octave - 1) + semitone);
        const isPhase = useLegacyFormMode && formId === 'minimalist_phase';

        if (articulation === 'pizzicato') {
          const pizzDecay = Math.min(stepSec * 2.2, Math.max(0.14, stepSec * decayMult * 0.45));
          playTone({
            freq: celloFreq,
            type: 'triangle',
            gain: 0.21 * gainScale,
            attackSec: 0.004,
            decaySec: pizzDecay,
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
            decaySec: pizzDecay * 1.15,
            cutoffHz: 520 * cutoffMult,
            cutoffEndHz: 220,
            pitchStartRatio: 1.03,
            pitchDropSec: 0.025,
            pan: VOICE_PAN.cello,
          });
          if (isChairEngaged(state, 'contrabass')) {
            playTone({
              freq: subFreq,
              type: 'sawtooth',
              gain: 0.12 * gainScale,
              attackSec: 0.005,
              decaySec: pizzDecay * 1.1,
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
              decaySec: pizzDecay * 1.25,
              cutoffHz: 280 * cutoffMult,
              cutoffEndHz: 140,
              pitchStartRatio: 1.025,
              pitchDropSec: 0.028,
              pan: 0.56,
            });
          }
        } else if (articulation === 'con_sordino') {
          playTone({
            freq: celloFreq,
            type: 'triangle',
            gain: 0.13 * gainScale,
            attackSec: isPhase ? 0.055 : 0.085,
            decaySec: stepSec * (decayMult + 0.4),
            cutoffHz: 380 * cutoffMult,
            pan: VOICE_PAN.cello,
          });
          playTone({
            freq: celloFreq,
            type: 'sine',
            gain: 0.11 * gainScale,
            attackSec: isPhase ? 0.05 : 0.075,
            decaySec: stepSec * (decayMult + 0.8),
            cutoffHz: 320 * cutoffMult,
            pan: VOICE_PAN.cello,
          });
          playTone({
            freq: celloFreq,
            type: 'sawtooth',
            gain: 0.065 * gainScale,
            attackSec: isPhase ? 0.06 : 0.09,
            decaySec: stepSec * decayMult,
            cutoffHz: 440 * cutoffMult,
            filterType: 'bandpass',
            q: 2.4,
            pan: VOICE_PAN.cello,
          });
          if (isChairEngaged(state, 'contrabass')) {
            playTone({
              freq: subFreq,
              type: 'sawtooth',
              gain: 0.075 * gainScale,
              attackSec: isPhase ? 0.065 : 0.095,
              decaySec: stepSec * (decayMult + 1.0),
              cutoffHz: 230 * cutoffMult,
              pan: 0.58,
            });
            playTone({
              freq: subFreq,
              type: 'sine',
              gain: 0.11 * gainScale,
              attackSec: 0.08,
              decaySec: stepSec * (decayMult + 1.2),
              cutoffHz: 200 * cutoffMult,
              pan: 0.56,
            });
          }
        } else {
          playTone({
            freq: celloFreq,
            type: 'triangle',
            gain: 0.19 * gainScale,
            attackSec: isPhase ? 0.025 : 0.04,
            decaySec: stepSec * decayMult,
            cutoffHz: 560 * cutoffMult,
            pan: VOICE_PAN.cello,
          });
          playTone({
            freq: celloFreq,
            type: 'sine',
            gain: 0.14 * gainScale,
            attackSec: isPhase ? 0.02 : 0.03,
            decaySec: stepSec * (decayMult + 0.5),
            cutoffHz: 420 * cutoffMult,
            pan: VOICE_PAN.cello,
          });
          if (isChairEngaged(state, 'contrabass')) {
            playTone({
              freq: subFreq,
              type: 'sawtooth',
              gain: 0.11 * gainScale,
              attackSec: isPhase ? 0.035 : 0.06,
              decaySec: stepSec * (decayMult + 1.0),
              cutoffHz: 320 * cutoffMult,
              pan: 0.58,
            });
            playTone({
              freq: subFreq,
              type: 'sine',
              gain: 0.14 * gainScale,
              attackSec: 0.045,
              decaySec: stepSec * (decayMult + 1.2),
              cutoffHz: 240 * cutoffMult,
              pan: 0.56,
            });
          }
        }

        if (celloEvent.extraDegrees) {
          for (const extraDeg of celloEvent.extraDegrees) {
            const extraFreq = midiToFreq(scaleMidi(mode, chordRoot + extraDeg, octave) + semitone);
            playTone({
              freq: extraFreq,
              type: 'triangle',
              gain: (articulation === 'con_sordino' ? 0.08 : 0.11) * gainScale,
              attackSec: articulation === 'pizzicato' ? 0.005 : 0.045,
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
                  return { degree, decayMult, absoluteDegree: true };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'violin', m, s)
          : null;

      if (violinEvent) {
        const baseDegree = violinEvent.absoluteDegree
          ? violinEvent.degree
          : chordRoot + violinEvent.degree;
        const octave = violinEvent.octaveOffset ?? 0;
        const semitone = violinEvent.semitoneOffset ?? 0;
        const decayMult = violinEvent.decayMult ?? 2.4;
        const gainScale = (violinEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = violinEvent.cutoffMult ?? 1.0;
        const violinFreq = midiToFreq(scaleMidi(mode, baseDegree, octave) + semitone);

        if (articulation === 'pizzicato') {
          const pizzDecay = Math.min(stepSec * 1.35, Math.max(0.09, stepSec * decayMult * 0.42));
          playTone({
            freq: violinFreq,
            type: 'triangle',
            gain: 0.125 * gainScale,
            attackSec: 0.004,
            decaySec: pizzDecay,
            cutoffHz: 2800 * cutoffMult,
            cutoffEndHz: 520,
            q: 1.2,
            pitchStartRatio: 1.05,
            pitchDropSec: 0.024,
            pan: VOICE_PAN.violin,
          });
        } else if (articulation === 'con_sordino') {
          playTone({
            freq: violinFreq,
            type: 'triangle',
            gain: 0.072 * gainScale,
            attackSec: 0.065,
            decaySec: stepSec * (decayMult + 0.3),
            cutoffHz: 1150 * cutoffMult,
            pan: VOICE_PAN.violin,
          });
          playTone({
            freq: violinFreq,
            type: 'sawtooth',
            gain: 0.042 * gainScale,
            attackSec: 0.07,
            decaySec: stepSec * decayMult,
            cutoffHz: 1050 * cutoffMult,
            filterType: 'bandpass',
            q: 2.6,
            pan: VOICE_PAN.violin,
          });
        } else {
          playTone({
            freq: violinFreq,
            type: 'triangle',
            gain: 0.1 * gainScale,
            attackSec: 0.025,
            decaySec: stepSec * decayMult,
            cutoffHz: 1850 * cutoffMult,
            pan: VOICE_PAN.violin,
          });
        }
      }

      // 4. Concert Flute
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
                  return { degree, gainMult, decayMult, absoluteDegree: true };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'flute', m, s)
          : null;

      if (fluteEvent) {
        const baseDegree = fluteEvent.absoluteDegree
          ? fluteEvent.degree
          : chordRoot + fluteEvent.degree;
        const octave = 1 + (fluteEvent.octaveOffset ?? 0);
        const semitone = fluteEvent.semitoneOffset ?? 0;
        const decayMult = fluteEvent.decayMult ?? 3.4;
        const fluteGain = 0.09 * (fluteEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = fluteEvent.cutoffMult ?? 1.0;
        const fluteFreq = midiToFreq(scaleMidi(mode, baseDegree, octave) + semitone);
        const reedFreq = midiToFreq(scaleMidi(mode, baseDegree, octave - 1) + semitone);

        if (articulation === 'pizzicato') {
          playTone({
            freq: fluteFreq,
            type: 'sine',
            gain: fluteGain * 1.05,
            attackSec: 0.006,
            decaySec: Math.min(stepSec * 1.15, stepSec * decayMult * 0.35),
            cutoffHz: 2900 * cutoffMult,
            cutoffEndHz: 1200,
            pan: VOICE_PAN.flute,
          });
          if (isChairEngaged(state, 'clarinet')) {
            playTone({
              freq: reedFreq,
              type: 'square',
              gain: Math.min(0.08, fluteGain * 0.68),
              attackSec: 0.008,
              decaySec: Math.min(stepSec * 1.2, stepSec * decayMult * 0.38),
              cutoffHz: 1350 * cutoffMult,
              cutoffEndHz: 540,
              pan: -0.12,
            });
            playTone({
              freq: reedFreq,
              type: 'triangle',
              gain: 0.052 * phraseGain,
              attackSec: 0.008,
              decaySec: Math.min(stepSec * 1.1, stepSec * decayMult * 0.35),
              cutoffHz: 1100 * cutoffMult,
              cutoffEndHz: 480,
              pan: -0.12,
            });
          }
        } else if (articulation === 'con_sordino') {
          playTone({
            freq: fluteFreq,
            type: 'sine',
            gain: fluteGain * 0.72,
            attackSec: 0.065,
            decaySec: stepSec * (decayMult + 0.4),
            cutoffHz: 1650 * cutoffMult,
            pan: VOICE_PAN.flute,
          });
          if (isChairEngaged(state, 'clarinet')) {
            playTone({
              freq: reedFreq,
              type: 'square',
              gain: Math.min(0.055, fluteGain * 0.52),
              attackSec: 0.07,
              decaySec: stepSec * (decayMult + 0.4),
              cutoffHz: 720 * cutoffMult,
              pan: -0.12,
            });
            playTone({
              freq: reedFreq,
              type: 'triangle',
              gain: 0.04 * phraseGain,
              attackSec: 0.075,
              decaySec: stepSec * decayMult,
              cutoffHz: 660 * cutoffMult,
              pan: -0.12,
            });
          }
        } else {
          playTone({
            freq: fluteFreq,
            type: 'sine',
            gain: fluteGain,
            attackSec: 0.035,
            decaySec: stepSec * decayMult,
            cutoffHz: 2600 * cutoffMult,
            pan: VOICE_PAN.flute,
          });
          if (isChairEngaged(state, 'clarinet')) {
            playTone({
              freq: reedFreq,
              type: 'square',
              gain: Math.min(0.085, fluteGain * 0.72),
              attackSec: 0.04,
              decaySec: stepSec * (decayMult + 0.4),
              cutoffHz: 1050 * cutoffMult,
              pan: -0.12,
            });
            playTone({
              freq: reedFreq,
              type: 'triangle',
              gain: 0.055 * phraseGain,
              attackSec: 0.045,
              decaySec: stepSec * decayMult,
              cutoffHz: 900 * cutoffMult,
              pan: -0.12,
            });
          }
        }
      }

      // 5. French Horn
      const hornEvent: PieceNoteEvent | null =
        (voices.horn ?? 0) >= 1
          ? useLegacyFormMode
            ? hornSteps.includes(s)
              ? {
                  degree:
                    formId === 'passacaglia'
                      ? 0
                      : formId === 'minimalist_phase'
                        ? chordRoot + (m % 2 === 0 ? 0 : 4)
                        : s === 0
                          ? chordRoot
                          : chordRoot + 2,
                  decayMult:
                    formId === 'passacaglia' ? 13.5 : formId === 'minimalist_phase' ? 8.0 : 6.0,
                  absoluteDegree: true,
                }
              : null
            : getPieceVoiceEvent(pieceId, 'horn', m, s)
          : null;

      if (hornEvent) {
        const baseDegree = hornEvent.absoluteDegree
          ? hornEvent.degree
          : chordRoot + hornEvent.degree;
        const semitone = hornEvent.semitoneOffset ?? 0;
        const octave = -1 + (hornEvent.octaveOffset ?? 0);
        let freq: number;
        let attackSec = 0.06;
        const decayMult = hornEvent.decayMult ?? 6.0;
        let cutoffHz = 720 * (hornEvent.cutoffMult ?? 1.0);
        const gainScale = (hornEvent.gainMult ?? 1.0) * phraseGain;

        if (useLegacyFormMode && formId === 'passacaglia') {
          freq = midiToFreq(scaleMidi(mode, 0, -1));
          attackSec = 0.08;
          cutoffHz = 680;
        } else if (useLegacyFormMode && formId === 'minimalist_phase') {
          freq = midiToFreq(scaleMidi(mode, baseDegree, -1) + 7);
          attackSec = 0.12;
        } else if (useLegacyFormMode) {
          freq = midiToFreq(scaleMidi(mode, baseDegree, -1) + 7);
        } else {
          freq = midiToFreq(scaleMidi(mode, baseDegree, octave) + semitone);
        }

        const emitHornVoice = (hornFreq: number, layerGainScale: number): void => {
          if (articulation === 'pizzicato') {
            playTone({
              freq: hornFreq,
              type: 'triangle',
              gain: 0.135 * layerGainScale,
              attackSec: 0.015,
              decaySec: Math.min(stepSec * 2.2, stepSec * decayMult * 0.42),
              cutoffHz: 920 * (hornEvent.cutoffMult ?? 1.0),
              cutoffEndHz: 380,
              pan: VOICE_PAN.horn,
            });
          } else if (articulation === 'con_sordino') {
            playTone({
              freq: hornFreq,
              type: 'triangle',
              gain: 0.088 * layerGainScale,
              attackSec: attackSec + 0.04,
              decaySec: stepSec * (decayMult + 0.5),
              cutoffHz: Math.min(cutoffHz, 520),
              q: 1.3,
              pan: VOICE_PAN.horn,
            });
          } else {
            playTone({
              freq: hornFreq,
              type: 'triangle',
              gain: 0.13 * layerGainScale,
              attackSec,
              decaySec: stepSec * decayMult,
              cutoffHz,
              pan: VOICE_PAN.horn,
            });
          }
        };

        emitHornVoice(freq, gainScale);
        if (hornEvent.extraDegrees) {
          for (const extraDeg of hornEvent.extraDegrees) {
            const extraFreq = midiToFreq(scaleMidi(mode, chordRoot + extraDeg, octave) + semitone);
            emitHornVoice(extraFreq, gainScale * 0.65);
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
        const distantFreq = midiToFreq(scaleMidi(mode, chordRoot + 4, -1) + 7);
        playMutedHornEcho(distantFreq, 0, 0.78 * phraseGain, stepSec * 5.0);
      }

      // 6. Harp & Timpani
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
                  return { degree, decayMult: 3.2, absoluteDegree: true };
                })()
              : null
            : getPieceVoiceEvent(pieceId, 'harp', m, s)
          : null;

      if (harpEvent) {
        const baseDegree = harpEvent.absoluteDegree
          ? harpEvent.degree
          : chordRoot + harpEvent.degree;
        const octave = 1 + (harpEvent.octaveOffset ?? 0);
        const semitone = harpEvent.semitoneOffset ?? 0;
        const decayMult = harpEvent.decayMult ?? 3.2;
        const gainScale = (harpEvent.gainMult ?? 1.0) * phraseGain;
        const cutoffMult = harpEvent.cutoffMult ?? 1.0;
        const harpFreq = midiToFreq(scaleMidi(mode, baseDegree, octave) + semitone);

        if (articulation === 'pizzicato') {
          playTone({
            freq: harpFreq,
            type: 'sine',
            gain: 0.105 * gainScale,
            attackSec: 0.004,
            decaySec: Math.min(stepSec * 1.45, stepSec * decayMult * 0.55),
            cutoffHz: 2600 * cutoffMult,
            cutoffEndHz: 750,
            pan: VOICE_PAN.harp,
          });
          if (isChairEngaged(state, 'celesta')) {
            playTone({
              freq: harpFreq,
              type: 'triangle',
              gain: 0.075 * gainScale,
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
              gain: 0.038 * gainScale,
              attackSec: 0.004,
              decaySec: stepSec * 1.0,
              cutoffHz: 3100 * cutoffMult,
              cutoffEndHz: 1100,
              pan: -0.4,
              startOffsetSec: 0.01,
            });
          }
        } else if (articulation === 'con_sordino') {
          playTone({
            freq: harpFreq,
            type: 'sine',
            gain: 0.075 * gainScale,
            attackSec: 0.016,
            decaySec: stepSec * Math.max(2.2, decayMult * 0.72),
            cutoffHz: 1400 * cutoffMult,
            pan: VOICE_PAN.harp,
          });
          if (isChairEngaged(state, 'celesta')) {
            playTone({
              freq: harpFreq,
              type: 'triangle',
              gain: 0.055 * gainScale,
              attackSec: 0.012,
              decaySec: stepSec * Math.max(2.8, decayMult * 0.9),
              cutoffHz: 1750 * cutoffMult,
              pan: -0.44,
              startOffsetSec: 0.01,
            });
            playTone({
              freq: harpFreq * 2.756,
              type: 'sine',
              gain: 0.025 * gainScale,
              attackSec: 0.01,
              decaySec: stepSec * 1.3,
              cutoffHz: 2000 * cutoffMult,
              pan: -0.4,
              startOffsetSec: 0.01,
            });
          }
        } else {
          playTone({
            freq: harpFreq,
            type: 'sine',
            gain: 0.1 * gainScale,
            attackSec: 0.008,
            decaySec: stepSec * decayMult,
            cutoffHz: 2900 * cutoffMult,
            pan: VOICE_PAN.harp,
          });
          if (isChairEngaged(state, 'celesta')) {
            playTone({
              freq: harpFreq,
              type: 'triangle',
              gain: 0.075 * gainScale,
              attackSec: 0.005,
              decaySec: stepSec * Math.max(4.4, decayMult * 1.25),
              cutoffHz: 3200 * cutoffMult,
              pan: -0.44,
              startOffsetSec: 0.01,
            });
            playTone({
              freq: harpFreq * 2.756,
              type: 'sine',
              gain: 0.042 * gainScale,
              attackSec: 0.004,
              decaySec: stepSec * 2.1,
              cutoffHz: 3400 * cutoffMult,
              pan: -0.4,
              startOffsetSec: 0.01,
            });
          }
        }
      }

      // 7. Encore Motifs (adapt cleanly to both 12-step 3/4 and 16-step 4/4 meters)
      if (activeVoiceCount >= 2) {
        if (
          isMotifEngaged(state, 'hemiola_spark') &&
          (s === 3 || s === 9 || (stepsPerBar === 16 && s === 15))
        ) {
          const degree = chordRoot + (s === 3 ? 4 : s === 9 ? 7 : 9);
          const hemiolaFreq = midiToFreq(scaleMidi(mode, degree, 1));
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

        if (
          isMotifEngaged(state, 'baroque_trill') &&
          ((s === stepsPerBar - 4 && (bar === 1 || bar === 3)) || (s === 6 && bar === 3))
        ) {
          const baseDeg = chordRoot + (s === 6 ? 4 : 6);
          const mordent = [baseDeg, baseDeg + 1, baseDeg] as const;
          const trillSpacing = Math.min(0.065, stepSec * 0.45);
          mordent.forEach((deg, idx) => {
            playTone({
              freq: midiToFreq(scaleMidi(mode, deg, 1)),
              type: idx === 1 ? 'sine' : 'triangle',
              gain: (idx === 2 ? 0.065 : 0.055) * phraseGain,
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
          const mirrorFreq = midiToFreq(scaleMidi(mode, degree, 0));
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
    },

    playPremiereChord(modeId: ModeId, hallId?: HallId): void {
      runWithContext(hallId, () => {
        const mode = MODES[modeId] ?? MODES.c_major;
        const degrees = [0, 2, 4, 7, 9];
        degrees.forEach((deg, idx) => {
          playTone({
            freq: midiToFreq(scaleMidi(mode, deg, idx === 0 ? -1 : idx >= 3 ? 1 : 0)),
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
            freq: midiToFreq(scaleMidi(mode, deg, CADENCE_OCTAVES[idx])),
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
      // Keep reference to nodes cleanly without linter unused warnings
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
