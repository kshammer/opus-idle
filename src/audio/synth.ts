import { ERAS, MODES, VOICES } from '../engine/data';
import { getEraDef } from '../engine/sim';
import type { GameState, ModeDef, ModeId, VoiceId } from '../engine/types';

export interface OrchestraSynth {
  setEnabled(on: boolean): Promise<void>;
  isEnabled(): boolean;
  triggerStep(step: number, measure: number, state: GameState): void;
  playPremiereChord(mode: ModeId): void;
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
  startOffsetSec?: number;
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
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let masterFilter: BiquadFilterNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;

  function ensureContext(): AudioContext | null {
    if (ctx) return ctx;
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) return null;

    try {
      const created = new AudioCtx();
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

      gain.connect(comp);
      comp.connect(filter);
      filter.connect(created.destination);

      ctx = created;
      masterGain = gain;
      compressor = comp;
      masterFilter = filter;
      return created;
    } catch {
      return null;
    }
  }

  function playTone(opts: ToneOptions): void {
    if (!enabled || !ctx || !masterGain || ctx.state !== 'running') return;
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

    osc.connect(filter);
    filter.connect(env);
    env.connect(masterGain);

    const stopAt = now + attack + decay + 0.02;
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      env.disconnect();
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

    triggerStep(step: number, measure: number, state: GameState): void {
      if (!enabled) return;
      const activeCtx = ctx;
      if (!activeCtx || activeCtx.state !== 'running') return;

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
        });
        playTone({
          freq: midiToFreq(scaleMidi(mode, degree, -1)),
          type: 'sine',
          gain: 0.14,
          attackSec: 0.03,
          decaySec: stepSec * 7.0,
          cutoffHz: 420,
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
        });
      }
    },

    playPremiereChord(modeId: ModeId): void {
      if (!enabled) return;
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
