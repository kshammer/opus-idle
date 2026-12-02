import {
  ARTICULATIONS,
  CHAIRS,
  ETUDES,
  ETUDE_ORDER,
  HALLS,
  MODES,
  MOTIFS,
} from '../engine/data';
import type {
  ArticulationId,
  ChairId,
  GameState,
  HallId,
  ModeDef,
  ModeId,
  MotifId,
} from '../engine/types';
import { createStemPlayer } from './stemPlayer';

export interface OrchestraSynth {
  setEnabled(on: boolean): Promise<void>;
  isEnabled(): boolean;
  setHall(hallId: HallId): void;
  syncState(state: GameState): void;
  triggerStep(step: number, measure: number, state: GameState): void;
  playPremiereChord(mode: ModeId, hallId?: HallId): void;
  playEtudeCadence(mode: ModeId, hallId?: HallId): void;
  suspend(): Promise<void>;
  resume(): Promise<void>;
  isLoadingStems(): boolean;
  onLoadingChange(listener: (loading: boolean) => void): () => void;
}

interface ChimeToneOptions {
  freq: number;
  type: OscillatorType;
  gain: number;
  attackSec: number;
  decaySec: number;
  cutoffHz: number;
  pan?: number;
  startOffsetSec?: number;
}

const PREMIERE_PANS = [-0.4, -0.2, 0, 0.2, 0.4] as const;
const TAP_GAINS = [0.32, 0.27, 0.23, 0.19] as const;
const TAP_PANS = [-0.65, 0.65, -0.38, 0.38] as const;
const CADENCE_DEGREES = [0, 4, 7] as const;
const CADENCE_OCTAVES = [0, 0, 1] as const;
const CADENCE_PANS = [-0.25, 0, 0.25] as const;

interface ArticulationEqProfile {
  lowpassHz: number;
  highshelfDb: number;
  reverbScale: number;
}

const ARTICULATION_EQ: Record<ArticulationId, ArticulationEqProfile> = {
  arco: { lowpassHz: 11500, highshelfDb: 0, reverbScale: 1.0 },
  pizzicato: { lowpassHz: 13500, highshelfDb: 3.5, reverbScale: 0.72 },
  con_sordino: { lowpassHz: 1450, highshelfDb: -3.5, reverbScale: 0.92 },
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

function scaleMidi(mode: ModeDef, degree: number, octaveOffset = 0): number {
  const scale = mode.scaleSemitones;
  const baseLength = Math.max(1, scale.length - 1);
  const normalized = ((degree % baseLength) + baseLength) % baseLength;
  const octaveShift = Math.floor(degree / baseLength) + octaveOffset;
  return mode.tonicMidi + scale[normalized] + octaveShift * 12;
}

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
  let currentArticulation: ArticulationId = 'arco';
  let latestState: GameState | null = null;

  let ctx: AudioContext | null = null;
  let stemBus: GainNode | null = null;
  let articulationLowpass: BiquadFilterNode | null = null;
  let articulationShelf: BiquadFilterNode | null = null;
  let dryBus: GainNode | null = null;
  let masterGain: GainNode | null = null;
  let masterFilter: BiquadFilterNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let reverbSend: GainNode | null = null;
  let reverbDamping: BiquadFilterNode | null = null;
  let tapDelays: DelayNode[] = [];
  let tapFeedbackGains: GainNode[] = [];

  const loadingListeners = new Set<(loading: boolean) => void>();

  const stemPlayer = createStemPlayer({
    getContext: () => ctx,
    getOutputNode: () => stemBus,
    onLoadingChange: (loading) => {
      for (const listener of loadingListeners) {
        try {
          listener(loading);
        } catch {
          // Ignore listener exceptions
        }
      }
    },
  });

  function applyHallAndArticulation(hallId: HallId, articulationId: ArticulationId): void {
    const hall = HALLS[hallId] ?? HALLS.cedar_salon;
    const eq = ARTICULATION_EQ[articulationId] ?? ARTICULATION_EQ.arco;
    if (!ctx) return;
    const now = ctx.currentTime;

    if (articulationLowpass) {
      articulationLowpass.frequency.setTargetAtTime(eq.lowpassHz, now, 0.12);
    }
    if (articulationShelf && articulationShelf.gain) {
      articulationShelf.gain.setTargetAtTime(eq.highshelfDb, now, 0.12);
    }

    if (reverbSend && reverbDamping) {
      reverbSend.gain.setTargetAtTime(hall.reverbWet * eq.reverbScale, now, 0.1);
      reverbDamping.frequency.setTargetAtTime(hall.reverbDampingHz, now, 0.1);
      const fbPerTap = Math.min(0.62, Math.max(0, hall.reverbFeedback)) / 4;
      for (let i = 0; i < tapDelays.length; i++) {
        tapDelays[i].delayTime.setTargetAtTime(hall.tapDelaysSec[i], now, 0.12);
        tapFeedbackGains[i].gain.setTargetAtTime(fbPerTap, now, 0.1);
      }
    }
  }

  function ensureContext(): AudioContext | null {
    if (ctx) return ctx;
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) return null;

    try {
      const created = new AudioCtx();
      const hall = HALLS[currentHallId] ?? HALLS.cedar_salon;
      const eq = ARTICULATION_EQ[currentArticulation] ?? ARTICULATION_EQ.arco;

      const sBus = created.createGain();
      sBus.gain.value = 1.0;

      const artLp = created.createBiquadFilter();
      artLp.type = 'lowpass';
      artLp.frequency.value = eq.lowpassHz;
      artLp.Q.value = 0.55;

      const artShelf = created.createBiquadFilter();
      artShelf.type = 'highshelf';
      artShelf.frequency.value = 2200;
      if (artShelf.gain) {
        artShelf.gain.value = eq.highshelfDb;
      }

      const dry = created.createGain();
      dry.gain.value = 1.0;

      const gain = created.createGain();
      gain.gain.value = 0.68;

      const comp = created.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 16;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.01;
      comp.release.value = 0.22;

      const filter = created.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 10500;
      filter.Q.value = 0.5;

      sBus.connect(artLp);
      artLp.connect(artShelf);
      artShelf.connect(dry);

      dry.connect(gain);
      gain.connect(comp);
      comp.connect(filter);
      filter.connect(created.destination);

      const delays: DelayNode[] = [];
      const feedbacks: GainNode[] = [];
      let sendNode: GainNode | null = null;
      let dampingNode: BiquadFilterNode | null = null;

      if (typeof created.createDelay === 'function') {
        sendNode = created.createGain();
        sendNode.gain.value = hall.reverbWet * eq.reverbScale;

        dampingNode = created.createBiquadFilter();
        dampingNode.type = 'lowpass';
        dampingNode.frequency.value = hall.reverbDampingHz;
        dampingNode.Q.value = 0.5;

        artShelf.connect(sendNode);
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
      stemBus = sBus;
      articulationLowpass = artLp;
      articulationShelf = artShelf;
      dryBus = dry;
      masterGain = gain;
      masterFilter = filter;
      compressor = comp;
      reverbSend = sendNode;
      reverbDamping = dampingNode;
      tapDelays = delays;
      tapFeedbackGains = feedbacks;
      return created;
    } catch {
      return null;
    }
  }

  function playChimeTone(opts: ChimeToneOptions): void {
    if (!ctx || !dryBus || !enabled || ctx.state !== 'running') return;
    if (!Number.isFinite(opts.freq) || opts.freq <= 20) return;

    const now = ctx.currentTime + (opts.startOffsetSec ?? 0);
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.freq, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(opts.cutoffHz, now);
    filter.Q.setValueAtTime(0.6, now);

    const safeGain = Math.max(0.001, Math.min(0.45, opts.gain));
    const attack = Math.max(0.005, opts.attackSec);
    const decay = Math.max(0.05, opts.decaySec);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(safeGain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);

    osc.connect(filter);
    filter.connect(env);

    let panner: StereoPannerNode | null = null;
    const hall = HALLS[currentHallId] ?? HALLS.cedar_salon;
    const targetPan = clampPan((opts.pan ?? 0) * hall.stereoWidth);
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(targetPan, now);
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

    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      env.disconnect();
      panner?.disconnect();
    };
    osc.start(now);
    osc.stop(now + attack + decay + 0.04);
  }

  function runWithChimeContext(hallId: HallId | undefined, action: () => void): void {
    if (!enabled) return;
    const activeCtx = ensureContext();
    if (!activeCtx) return;

    if (hallId && HALLS[hallId] && hallId !== currentHallId) {
      currentHallId = hallId;
      applyHallAndArticulation(currentHallId, currentArticulation);
    }

    if (activeCtx.state === 'running') {
      action();
      return;
    }

    if (activeCtx.state === 'suspended') {
      void activeCtx
        .resume()
        .then(() => {
          if (enabled && activeCtx.state === 'running') {
            action();
          }
        })
        .catch(() => {
          // Ignore autoplay restriction until next gesture
        });
    }
  }

  function syncAudioState(state: GameState): void {
    latestState = state;
    const nextHall: HallId = state?.hall && HALLS[state.hall] ? state.hall : 'cedar_salon';
    const nextArt = getActiveArticulation(state);
    if (nextHall !== currentHallId || nextArt !== currentArticulation) {
      currentHallId = nextHall;
      currentArticulation = nextArt;
      applyHallAndArticulation(currentHallId, currentArticulation);
    }

    if (!enabled) {
      stemPlayer.syncState(state);
      return;
    }

    const activeCtx = ensureContext();
    if (!activeCtx) return;

    if (activeCtx.state === 'running') {
      if (!stemPlayer.isPlaying()) {
        stemPlayer.start(state);
      } else {
        stemPlayer.syncState(state);
      }
    } else {
      stemPlayer.syncState(state);
    }
  }

  return {
    async setEnabled(on: boolean): Promise<void> {
      enabled = Boolean(on);
      if (!enabled) {
        stemPlayer.stopAll();
        if (ctx && ctx.state === 'running') {
          try {
            await ctx.suspend();
          } catch {
            // Ignore suspend failure
          }
        }
        return;
      }

      const activeCtx = ensureContext();
      if (!activeCtx) return;
      applyHallAndArticulation(currentHallId, currentArticulation);

      if (activeCtx.state === 'suspended') {
        try {
          await activeCtx.resume();
        } catch {
          // Will retry on next user gesture
        }
      }

      if (!enabled) {
        stemPlayer.stopAll();
        if (activeCtx.state === 'running') {
          try {
            await activeCtx.suspend();
          } catch {
            // Ignore suspend failure
          }
        }
        return;
      }

      if (activeCtx.state === 'running') {
        stemPlayer.start(latestState ?? undefined);
      }
    },

    isEnabled(): boolean {
      return enabled;
    },

    setHall(hallId: HallId): void {
      const next: HallId = HALLS[hallId] ? hallId : 'cedar_salon';
      currentHallId = next;
      applyHallAndArticulation(currentHallId, currentArticulation);
    },

    syncState(state: GameState): void {
      syncAudioState(state);
    },

    triggerStep(_step: number, _measure: number, state: GameState): void {
      syncAudioState(state);
    },

    playPremiereChord(modeId: ModeId, hallId?: HallId): void {
      runWithChimeContext(hallId, () => {
        const mode = MODES[modeId] ?? MODES.c_major;
        const degrees = [0, 2, 4, 7, 9];
        degrees.forEach((deg, idx) => {
          playChimeTone({
            freq: midiToFreq(scaleMidi(mode, deg, idx === 0 ? -1 : idx >= 3 ? 1 : 0)),
            type: idx % 2 === 0 ? 'triangle' : 'sine',
            gain: 0.11,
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
      runWithChimeContext(hallId, () => {
        const mode = MODES[modeId] ?? MODES.c_major;
        CADENCE_DEGREES.forEach((deg, idx) => {
          playChimeTone({
            freq: midiToFreq(scaleMidi(mode, deg, CADENCE_OCTAVES[idx])),
            type: idx === 1 ? 'sine' : 'triangle',
            gain: 0.088,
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
      stemPlayer.stopAll();
      if (ctx && ctx.state === 'running') {
        try {
          await ctx.suspend();
        } catch {
          // Ignore suspend failure
        }
      }
      void masterGain;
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
      if (!enabled) {
        stemPlayer.stopAll();
        if (activeCtx.state === 'running') {
          try {
            await activeCtx.suspend();
          } catch {
            // Ignore suspend failure
          }
        }
        return;
      }
      if (activeCtx.state === 'running') {
        stemPlayer.start(latestState ?? undefined);
      }
    },

    isLoadingStems(): boolean {
      return stemPlayer.isLoading();
    },

    onLoadingChange(listener: (loading: boolean) => void): () => void {
      loadingListeners.add(listener);
      return () => {
        loadingListeners.delete(listener);
      };
    },
  };
}
