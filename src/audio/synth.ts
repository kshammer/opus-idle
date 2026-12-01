import { ERAS, HALLS, MODES, VOICES } from '../engine/data';
import { getEraDef } from '../engine/sim';
import type { GameState, HallId, ModeDef, ModeId, VoiceId } from '../engine/types';

export interface OrchestraSynth {
  setEnabled(on: boolean): Promise<void>;
  isEnabled(): boolean;
  setHall(hallId: HallId): void;
  triggerStep(step: number, measure: number, state: GameState): void;
  playPremiereChord(mode: ModeId, hallId?: HallId): void;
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

const VIOLIN_PATTERN = [0, 2, 4, 2, 4, 6, 4, 2] as const;
const HARP_PATTERN = [2, 4, 7, 4] as const;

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
    osc.frequency.setValueAtTime(opts.freq, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.max(180, opts.cutoffHz), now);
    filter.Q.value = 0.7;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);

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

  function hasStep(voiceId: VoiceId, step: number): boolean {
    return VOICES[voiceId].steps.includes(step);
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

      const s = ((Math.floor(step) % 16) + 16) % 16;
      const m = Math.max(0, Math.floor(measure));
      const mode = MODES[state.mode] ?? MODES.c_major;
      const chordRoot = getChordRoot(state.eraIndex, m);
      const bpm = Math.max(60, Math.min(140, state.bpm || 84));
      const stepSec = 60 / bpm / 4;
      const voices = state.voices;

      // 1. Pulse Metronome (steps 0, 4, 8, 12)
      if ((voices.metronome ?? 0) >= 1 && hasStep('metronome', s)) {
        const isDownbeat = s === 0;
        playTone({
          freq: isDownbeat ? midiToFreq(mode.tonicMidi + 12) : midiToFreq(mode.tonicMidi + 7),
          type: 'triangle',
          gain: isDownbeat ? 0.08 : 0.045,
          attackSec: 0.004,
          decaySec: Math.min(0.08, stepSec * 0.45),
          cutoffHz: isDownbeat ? 1500 : 1100,
          pan: VOICE_PAN.metronome,
        });
      }

      // 2. Chamber Cello (steps 0, 8)
      if ((voices.cello ?? 0) >= 1 && hasStep('cello', s)) {
        const degree = s === 0 ? chordRoot : chordRoot + 4;
        playTone({
          freq: midiToFreq(scaleMidi(mode, degree, -1)),
          type: 'triangle',
          gain: 0.19,
          attackSec: 0.04,
          decaySec: stepSec * 6.5,
          cutoffHz: 560,
          pan: VOICE_PAN.cello,
        });
        playTone({
          freq: midiToFreq(scaleMidi(mode, degree, -1)),
          type: 'sine',
          gain: 0.14,
          attackSec: 0.03,
          decaySec: stepSec * 7.0,
          cutoffHz: 420,
          pan: VOICE_PAN.cello,
        });
      }

      // 3. Solo Violin (steps 0, 2, 4, 6, 8, 10, 12, 14)
      if ((voices.violin ?? 0) >= 1 && hasStep('violin', s)) {
        const idx = Math.floor(s / 2) % VIOLIN_PATTERN.length;
        const degree = chordRoot + VIOLIN_PATTERN[idx];
        playTone({
          freq: midiToFreq(scaleMidi(mode, degree, 0)),
          type: 'triangle',
          gain: 0.1,
          attackSec: 0.025,
          decaySec: stepSec * 2.2,
          cutoffHz: 1850,
          pan: VOICE_PAN.violin,
        });
      }

      // 4. Concert Flute (steps 0, 6, 12) — 3:2 polyrhythm accent
      if ((voices.flute ?? 0) >= 1 && hasStep('flute', s)) {
        const polyrhythm = (voices.violin ?? 0) >= 1 || (voices.cello ?? 0) >= 1;
        const accentStep = s === 6 || s === 12;
        const degree = chordRoot + (s === 0 ? 4 : s === 6 ? 7 : 6);
        playTone({
          freq: midiToFreq(scaleMidi(mode, degree, 1)),
          type: 'sine',
          gain: polyrhythm && accentStep ? 0.13 : 0.09,
          attackSec: 0.035,
          decaySec: stepSec * (accentStep ? 3.8 : 3.0),
          cutoffHz: 2600,
          pan: VOICE_PAN.flute,
        });
      }

      // 5. French Horn (steps 0, 8)
      if ((voices.horn ?? 0) >= 1 && hasStep('horn', s)) {
        const degree = s === 0 ? chordRoot : chordRoot + 2;
        playTone({
          freq: midiToFreq(scaleMidi(mode, degree, -1) + 7),
          type: 'triangle',
          gain: 0.13,
          attackSec: 0.06,
          decaySec: stepSec * 6.0,
          cutoffHz: 720,
          pan: VOICE_PAN.horn,
        });
      }

      // 6. Harp & Timpani (steps 1, 5, 9, 13)
      if ((voices.harp ?? 0) >= 1 && hasStep('harp', s)) {
        const idx = Math.floor((s - 1) / 4) % HARP_PATTERN.length;
        const degree = chordRoot + HARP_PATTERN[idx];
        playTone({
          freq: midiToFreq(scaleMidi(mode, degree, 1)),
          type: 'sine',
          gain: 0.1,
          attackSec: 0.008,
          decaySec: stepSec * 3.2,
          cutoffHz: 2900,
          pan: VOICE_PAN.harp,
        });
      }
    },

    playPremiereChord(modeId: ModeId, hallId?: HallId): void {
      if (!enabled) return;
      if (hallId && HALLS[hallId] && hallId !== currentHallId) {
        currentHallId = hallId;
        if (ctx) {
          applyHall(hallId);
        }
      }
      const activeCtx = ensureContext();
      if (!activeCtx) return;

      const trigger = () => {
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
      };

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
