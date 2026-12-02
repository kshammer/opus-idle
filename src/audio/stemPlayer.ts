import { CHAIRS, ETUDES, ETUDE_ORDER, MOTIFS, PIECES } from '../engine/data';
import type { ChairId, GameState, MotifId, PieceId } from '../engine/types';

export const STEM_IDS = ['base', 'cello', 'violin', 'flute', 'horn', 'harp'] as const;
export type StemId = (typeof STEM_IDS)[number];

export const PIECE_CROSSFADE_SEC = 0.9;
export const STEM_GAIN_SMOOTH_SEC = 0.35;

function isChairActive(state: GameState, chairId: ChairId): boolean {
  const def = CHAIRS[chairId];
  if (!def) return false;
  const unlocked = Array.isArray(state.unlockedChairs) && state.unlockedChairs.includes(chairId);
  const active = Array.isArray(state.activeChairs) && state.activeChairs.includes(chairId);
  const parentLevel = state.voices?.[def.voiceId] ?? 0;
  return unlocked && active && Number.isFinite(parentLevel) && parentLevel >= 1;
}

function isMotifActive(state: GameState, motifId: MotifId): boolean {
  if (!MOTIFS[motifId] || state.activeMotif !== motifId) return false;
  if (!Array.isArray(state.completedEtudes)) return false;
  return ETUDE_ORDER.some(
    (etudeId) => state.completedEtudes.includes(etudeId) && ETUDES[etudeId]?.motifId === motifId
  );
}

function safeLevel(level: unknown): number {
  if (typeof level !== 'number' || !Number.isFinite(level) || level <= 0) return 0;
  return Math.floor(level);
}

function levelBloom(level: number): number {
  if (level <= 1) return 0;
  return Math.min(0.08, Math.log2(level) * 0.02);
}

function clampGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function computeStemGains(state: GameState): Record<StemId, number> {
  const celloLvl = safeLevel(state?.voices?.cello);
  const violinLvl = safeLevel(state?.voices?.violin);
  const fluteLvl = safeLevel(state?.voices?.flute);
  const hornLvl = safeLevel(state?.voices?.horn);
  const harpLvl = safeLevel(state?.voices?.harp);

  const activeLayerCount =
    (celloLvl >= 1 ? 1 : 0) +
    (violinLvl >= 1 ? 1 : 0) +
    (fluteLvl >= 1 ? 1 : 0) +
    (hornLvl >= 1 ? 1 : 0) +
    (harpLvl >= 1 ? 1 : 0);

  // Chamber Piano bed is always audible when Sound is On; gently ducks as orchestra fills in
  const baseGain = clampGain(0.84 - activeLayerCount * 0.036);

  const contrabassOn = isChairActive(state, 'contrabass');
  const clarinetOn = isChairActive(state, 'clarinet');
  const celestaOn = isChairActive(state, 'celesta');
  const stoppedHornOn = isMotifActive(state, 'stopped_horn_echo');

  const celloGain =
    celloLvl >= 1
      ? clampGain(0.74 + levelBloom(celloLvl) + (contrabassOn ? 0.14 : 0))
      : 0;

  const violinGain = violinLvl >= 1 ? clampGain(0.76 + levelBloom(violinLvl)) : 0;

  const fluteGain =
    fluteLvl >= 1
      ? clampGain(0.7 + levelBloom(fluteLvl) + (clarinetOn ? 0.08 : 0))
      : 0;

  const hornBase = hornLvl >= 1 ? 0.68 + levelBloom(hornLvl) : 0;
  const hornGain = clampGain(stoppedHornOn ? hornBase * 0.78 : hornBase);

  const harpGain =
    harpLvl >= 1
      ? clampGain(0.66 + levelBloom(harpLvl) + (celestaOn ? 0.1 : 0))
      : 0;

  return {
    base: baseGain,
    cello: celloGain,
    violin: violinGain,
    flute: fluteGain,
    horn: hornGain,
    harp: harpGain,
  };
}

export function resolveStemUrl(pieceId: PieceId, stemId: StemId): string {
  const safePiece: PieceId = PIECES[pieceId] ? pieceId : 'morning_prelude';
  let base = './';
  try {
    const envBase = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL;
    if (typeof envBase === 'string' && envBase.length > 0) {
      base = envBase.endsWith('/') ? envBase : `${envBase}/`;
    }
  } catch {
    base = './';
  }
  return `${base}stems/${safePiece}/${stemId}.ogg`;
}

interface ActivePieceRig {
  pieceId: PieceId;
  pieceBusGain: GainNode;
  stemGains: Record<StemId, GainNode>;
  celloBassShelf: BiquadFilterNode | null;
  sources: AudioBufferSourceNode[];
  lastGains: Record<StemId, number>;
  contrabassOn: boolean;
  disposed: boolean;
}

interface FadingEntry {
  rig: ActivePieceRig;
  timer: ReturnType<typeof setTimeout>;
}

export interface StemPlayerOptions {
  getContext: () => AudioContext | null;
  getOutputNode: () => AudioNode | null;
  onLoadingChange?: (loading: boolean) => void;
  crossfadeSec?: number;
  gainSmoothSec?: number;
}

export interface StemPlayer {
  syncState(state: GameState): void;
  start(state?: GameState): void;
  stopAll(): void;
  isPlaying(): boolean;
  isLoading(): boolean;
  getActivePieceId(): PieceId | null;
}

export function createStemPlayer(options: StemPlayerOptions): StemPlayer {
  const crossfadeSec = options.crossfadeSec ?? PIECE_CROSSFADE_SEC;
  const gainSmoothSec = options.gainSmoothSec ?? STEM_GAIN_SMOOTH_SEC;

  const bufferCache = new Map<PieceId, Record<StemId, AudioBuffer>>();
  const inFlightLoads = new Map<PieceId, Promise<Record<StemId, AudioBuffer> | null>>();
  const failedPieces = new Set<PieceId>();
  const fadingRigs = new Set<FadingEntry>();

  let activeRig: ActivePieceRig | null = null;
  let desiredPieceId: PieceId | null = null;
  let latestState: GameState | null = null;
  let playing = false;
  let loading = false;
  let loadToken = 0;

  function setLoading(next: boolean): void {
    if (loading === next) return;
    loading = next;
    options.onLoadingChange?.(next);
  }

  function disposeRig(rig: ActivePieceRig): void {
    if (rig.disposed) return;
    rig.disposed = true;
    for (const src of rig.sources) {
      try {
        src.stop();
      } catch {
        // Ignore if already stopped
      }
      try {
        src.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    for (const stemId of STEM_IDS) {
      try {
        rig.stemGains[stemId].disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    if (rig.celloBassShelf) {
      try {
        rig.celloBassShelf.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    try {
      rig.pieceBusGain.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  }

  function fadeOutAndDisposeRig(rig: ActivePieceRig, ctx: AudioContext): void {
    if (rig.disposed) return;
    const now = ctx.currentTime;
    try {
      rig.pieceBusGain.gain.cancelScheduledValues?.(now);
      const currentVal = Number.isFinite(rig.pieceBusGain.gain.value)
        ? rig.pieceBusGain.gain.value
        : 1;
      rig.pieceBusGain.gain.setValueAtTime(Math.max(0.0001, currentVal), now);
      rig.pieceBusGain.gain.linearRampToValueAtTime(0, now + crossfadeSec);
    } catch {
      // Fallback if mock AudioParam lacks cancelScheduledValues
      try {
        rig.pieceBusGain.gain.setTargetAtTime(0, now, crossfadeSec / 3);
      } catch {
        // Ignore
      }
    }

    const entry: FadingEntry = {
      rig,
      timer: setTimeout(() => {
        fadingRigs.delete(entry);
        disposeRig(rig);
      }, Math.ceil(crossfadeSec * 1000) + 60),
    };
    fadingRigs.add(entry);
  }

  function applyGainsToRig(rig: ActivePieceRig, state: GameState, immediate: boolean): void {
    const ctx = options.getContext();
    if (!ctx || rig.disposed) return;
    const now = ctx.currentTime;
    const targets = computeStemGains(state);

    for (const stemId of STEM_IDS) {
      const target = targets[stemId];
      if (immediate) {
        rig.stemGains[stemId].gain.setValueAtTime(target, now);
        rig.lastGains[stemId] = target;
      } else if (Math.abs(target - rig.lastGains[stemId]) > 0.0005) {
        rig.stemGains[stemId].gain.setTargetAtTime(target, now, gainSmoothSec);
        rig.lastGains[stemId] = target;
      }
    }

    const contrabassOn = isChairActive(state, 'contrabass');
    if (rig.celloBassShelf && (immediate || contrabassOn !== rig.contrabassOn)) {
      const boostDb = contrabassOn ? 3.5 : 0;
      if (rig.celloBassShelf.gain) {
        if (immediate) {
          rig.celloBassShelf.gain.setValueAtTime(boostDb, now);
        } else {
          rig.celloBassShelf.gain.setTargetAtTime(boostDb, now, gainSmoothSec);
        }
      }
      rig.contrabassOn = contrabassOn;
    }
  }

  function startRig(
    ctx: AudioContext,
    outputNode: AudioNode,
    pieceId: PieceId,
    buffers: Record<StemId, AudioBuffer>,
    state: GameState
  ): void {
    if (typeof ctx.createBufferSource !== 'function') return;

    const prevRig = activeRig;
    const now = ctx.currentTime;
    const startTime = now + 0.04;
    const fadeInSec = prevRig ? crossfadeSec : 0.35;

    const pieceBusGain = ctx.createGain();
    pieceBusGain.gain.setValueAtTime(0, now);
    pieceBusGain.gain.setValueAtTime(0, startTime);
    pieceBusGain.gain.linearRampToValueAtTime(1, startTime + fadeInSec);
    pieceBusGain.connect(outputNode);

    const targets = computeStemGains(state);
    const contrabassOn = isChairActive(state, 'contrabass');

    let celloBassShelf: BiquadFilterNode | null = null;
    if (typeof ctx.createBiquadFilter === 'function') {
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'lowshelf';
      shelf.frequency.value = 140;
      if (shelf.gain) {
        shelf.gain.value = contrabassOn ? 3.5 : 0;
      }
      shelf.connect(pieceBusGain);
      celloBassShelf = shelf;
    }

    const stemGains = {} as Record<StemId, GainNode>;
    const sources: AudioBufferSourceNode[] = [];
    const lastGains = {} as Record<StemId, number>;

    for (const stemId of STEM_IDS) {
      const src = ctx.createBufferSource();
      src.buffer = buffers[stemId];
      src.loop = true;

      const stemGain = ctx.createGain();
      const initialGain = targets[stemId];
      stemGain.gain.setValueAtTime(initialGain, now);
      lastGains[stemId] = initialGain;

      src.connect(stemGain);
      if (stemId === 'cello' && celloBassShelf) {
        stemGain.connect(celloBassShelf);
      } else {
        stemGain.connect(pieceBusGain);
      }

      stemGains[stemId] = stemGain;
      sources.push(src);
    }

    // Start all 6 stems at the exact same AudioContext timestamp for sample-locked synchronization
    for (const src of sources) {
      src.start(startTime);
    }

    activeRig = {
      pieceId,
      pieceBusGain,
      stemGains,
      celloBassShelf,
      sources,
      lastGains,
      contrabassOn,
      disposed: false,
    };

    if (prevRig) {
      fadeOutAndDisposeRig(prevRig, ctx);
    }
  }

  async function loadPieceBuffers(
    ctx: AudioContext,
    pieceId: PieceId
  ): Promise<Record<StemId, AudioBuffer> | null> {
    const cached = bufferCache.get(pieceId);
    if (cached) return cached;

    const existing = inFlightLoads.get(pieceId);
    if (existing) return existing;

    if (
      typeof fetch !== 'function' ||
      typeof ctx.decodeAudioData !== 'function' ||
      typeof ctx.createBufferSource !== 'function'
    ) {
      return null;
    }

    const loadPromise = (async (): Promise<Record<StemId, AudioBuffer> | null> => {
      try {
        const decodedList = await Promise.all(
          STEM_IDS.map(async (stemId) => {
            const url = resolveStemUrl(pieceId, stemId);
            const resp = await fetch(url);
            if (!resp || !resp.ok) {
              throw new Error(`Failed to fetch stem ${url}`);
            }
            const arrayBuf = await resp.arrayBuffer();
            const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
            return [stemId, audioBuf] as const;
          })
        );

        const result = {} as Record<StemId, AudioBuffer>;
        for (const [stemId, buf] of decodedList) {
          result[stemId] = buf;
        }
        failedPieces.delete(pieceId);
        bufferCache.set(pieceId, result);
        return result;
      } catch {
        failedPieces.add(pieceId);
        return null;
      } finally {
        inFlightLoads.delete(pieceId);
      }
    })();

    inFlightLoads.set(pieceId, loadPromise);
    return loadPromise;
  }

  function switchToPiece(pieceId: PieceId, state: GameState): void {
    const ctx = options.getContext();
    const outputNode = options.getOutputNode();
    if (!ctx || !outputNode || !playing) return;

    if (loading && desiredPieceId === pieceId) {
      return;
    }

    if (desiredPieceId && desiredPieceId !== pieceId) {
      failedPieces.delete(desiredPieceId);
    }

    if (failedPieces.has(pieceId)) {
      desiredPieceId = pieceId;
      return;
    }

    desiredPieceId = pieceId;
    const myToken = ++loadToken;

    const cached = bufferCache.get(pieceId);
    if (cached) {
      setLoading(false);
      startRig(ctx, outputNode, pieceId, cached, state);
      return;
    }

    if (
      typeof fetch !== 'function' ||
      typeof ctx.decodeAudioData !== 'function' ||
      typeof ctx.createBufferSource !== 'function'
    ) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void loadPieceBuffers(ctx, pieceId).then((buffers) => {
      if (myToken !== loadToken || !playing) {
        if (myToken === loadToken) setLoading(false);
        return;
      }
      setLoading(false);
      if (!buffers) return;
      const liveCtx = options.getContext();
      const liveOut = options.getOutputNode();
      if (!liveCtx || !liveOut) return;
      startRig(liveCtx, liveOut, pieceId, buffers, latestState ?? state);
    });
  }

  return {
    syncState(state: GameState): void {
      latestState = state;
      const targetPieceId: PieceId =
        state?.piece && PIECES[state.piece] ? state.piece : 'morning_prelude';

      if (!playing) {
        desiredPieceId = targetPieceId;
        return;
      }

      if (activeRig && !activeRig.disposed && activeRig.pieceId === targetPieceId) {
        applyGainsToRig(activeRig, state, false);
        return;
      }

      if (loading && desiredPieceId === targetPieceId) {
        return;
      }

      if (targetPieceId === desiredPieceId && failedPieces.has(targetPieceId)) {
        return;
      }

      if (targetPieceId !== desiredPieceId || (!activeRig && !loading)) {
        switchToPiece(targetPieceId, state);
      }
    },

    start(state?: GameState): void {
      const wasPlaying = playing;
      playing = true;
      if (!wasPlaying) {
        failedPieces.clear();
      }
      if (state) {
        latestState = state;
      }
      if (latestState) {
        const targetPieceId: PieceId =
          latestState.piece && PIECES[latestState.piece] ? latestState.piece : 'morning_prelude';
        if (activeRig && !activeRig.disposed && activeRig.pieceId === targetPieceId) {
          applyGainsToRig(activeRig, latestState, false);
          return;
        }
        if (loading && desiredPieceId === targetPieceId) {
          return;
        }
        if (failedPieces.has(targetPieceId)) {
          desiredPieceId = targetPieceId;
          return;
        }
        switchToPiece(targetPieceId, latestState);
      }
    },

    stopAll(): void {
      playing = false;
      loadToken++;
      desiredPieceId = null;
      failedPieces.clear();
      setLoading(false);

      if (activeRig) {
        const toDispose = activeRig;
        activeRig = null;
        disposeRig(toDispose);
      }

      for (const entry of Array.from(fadingRigs)) {
        clearTimeout(entry.timer);
        fadingRigs.delete(entry);
        disposeRig(entry.rig);
      }
    },

    isPlaying(): boolean {
      return playing;
    },

    isLoading(): boolean {
      return loading;
    },

    getActivePieceId(): PieceId | null {
      return activeRig && !activeRig.disposed ? activeRig.pieceId : null;
    },
  };
}
