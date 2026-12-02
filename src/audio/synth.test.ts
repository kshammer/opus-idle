import { afterEach, describe, expect, it, vi } from 'vitest';
import { HALLS, PIECES, PIECE_ORDER } from '../engine/data';
import { createInitialState } from '../engine/sim';
import type { PieceId } from '../engine/types';
import {
  getPieceSectionLabel,
  getPieceStepCount,
  getPieceVoiceSteps,
} from './repertoire';
import {
  PIECE_CROSSFADE_SEC,
  STEM_GAIN_SMOOTH_SEC,
  STEM_IDS,
  computeStemGains,
  resolveStemUrl,
} from './stemPlayer';
import {
  createOrchestraSynth,
  getActiveArticulation,
  isChairEngaged,
  isMotifEngaged,
} from './synth';

function createMockAudioContext(
  options: {
    includeSpatial?: boolean;
    includeStems?: boolean;
    onResume?: (ctx: { state: AudioContextState }) => Promise<void>;
  } = {}
) {
  const includeSpatial = options.includeSpatial ?? true;
  const includeStems = options.includeStems ?? true;

  class MockAudioParam {
    value = 0;
    setValueAtTime = vi.fn((val: number, _time?: number) => {
      this.value = val;
    });
    setTargetAtTime = vi.fn((val: number, _startTime?: number, _timeConstant?: number) => {
      this.value = val;
    });
    linearRampToValueAtTime = vi.fn((val: number, _endTime?: number) => {
      this.value = val;
    });
    exponentialRampToValueAtTime = vi.fn((val: number, _endTime?: number) => {
      this.value = val;
    });
    cancelScheduledValues = vi.fn((_time?: number) => {});
  }

  class MockNode {
    connect = vi.fn();
    disconnect = vi.fn();
  }

  class MockGainNode extends MockNode {
    gain = new MockAudioParam();
  }

  class MockFilterNode extends MockNode {
    type: BiquadFilterType = 'lowpass';
    frequency = new MockAudioParam();
    Q = new MockAudioParam();
    gain = new MockAudioParam();
  }

  class MockCompressorNode extends MockNode {
    threshold = new MockAudioParam();
    knee = new MockAudioParam();
    ratio = new MockAudioParam();
    attack = new MockAudioParam();
    release = new MockAudioParam();
  }

  class MockStereoPannerNode extends MockNode {
    pan = new MockAudioParam();
  }

  class MockDelayNode extends MockNode {
    delayTime = new MockAudioParam();
    maxDelayTime: number;
    constructor(maxDelayTime = 1) {
      super();
      this.maxDelayTime = maxDelayTime;
    }
  }

  class MockBufferSourceNode extends MockNode {
    buffer: AudioBuffer | null = null;
    loop = false;
    startedAt: number | null = null;
    stopped = false;
    start = vi.fn((when = 0) => {
      this.startedAt = when;
    });
    stop = vi.fn(() => {
      this.stopped = true;
    });
  }

  class MockOscillatorNode extends MockNode {
    type: OscillatorType = 'sine';
    frequency = new MockAudioParam();
    onended: (() => void) | null = null;
    started = false;
    stopped = false;
    start = vi.fn(() => {
      this.started = true;
    });
    stop = vi.fn(() => {
      this.stopped = true;
      this.onended?.();
    });
  }

  const createdGains: MockGainNode[] = [];
  const createdFilters: MockFilterNode[] = [];
  const createdPanners: MockStereoPannerNode[] = [];
  const createdDelays: MockDelayNode[] = [];
  const createdSources: MockBufferSourceNode[] = [];
  const createdOscNodes: MockOscillatorNode[] = [];
  const decodedCount = { value: 0 };

  class MockAudioContext {
    state: AudioContextState = 'suspended';
    currentTime = 2.0;
    destination = new MockNode();

    createGain = vi.fn(() => {
      const node = new MockGainNode();
      createdGains.push(node);
      return node;
    });
    createBiquadFilter = vi.fn(() => {
      const node = new MockFilterNode();
      createdFilters.push(node);
      return node;
    });
    createDynamicsCompressor = vi.fn(() => new MockCompressorNode());
    createOscillator = vi.fn(() => {
      const node = new MockOscillatorNode();
      createdOscNodes.push(node);
      return node;
    });
    createStereoPanner = includeSpatial
      ? vi.fn(() => {
          const node = new MockStereoPannerNode();
          createdPanners.push(node);
          return node;
        })
      : undefined;
    createDelay = includeSpatial
      ? vi.fn((maxDelay?: number) => {
          const node = new MockDelayNode(maxDelay);
          createdDelays.push(node);
          return node;
        })
      : undefined;
    createBufferSource = includeStems
      ? vi.fn(() => {
          const node = new MockBufferSourceNode();
          createdSources.push(node);
          return node;
        })
      : undefined;
    decodeAudioData = includeStems
      ? vi.fn(async (_buf: ArrayBuffer) => {
          decodedCount.value++;
          return { duration: 24.0, length: 768000, sampleRate: 32000, numberOfChannels: 2 } as unknown as AudioBuffer;
        })
      : undefined;
    resume = vi.fn(async () => {
      if (options.onResume) {
        await options.onResume(this);
        return;
      }
      this.state = 'running';
    });
    suspend = vi.fn(async () => {
      this.state = 'suspended';
    });
  }

  return {
    MockAudioContext,
    createdGains,
    createdFilters,
    createdPanners,
    createdDelays,
    createdSources,
    createdOscNodes,
    decodedCount,
  };
}

function stubFetchForStems() {
  const fetchedUrls: string[] = [];
  const mockFetch = vi.fn(async (url: string | URL) => {
    fetchedUrls.push(String(url));
    return {
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    };
  });
  vi.stubGlobal('fetch', mockFetch);
  return { mockFetch, fetchedUrls };
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Opus Layered Stems Audio Engine', () => {
  it('defines all 8 iconic classical masterpieces with valid meters, sections, and BeatGrid steps', () => {
    expect(PIECE_ORDER).toHaveLength(8);
    expect(PIECES.morning_prelude.title).toBe('Prelude in C Major');
    expect(PIECES.gymnopedie_drift.title).toBe('Gymnopédie No. 1');
    expect(PIECES.nocturne_velvet.title).toBe('Nocturne, Op. 9 No. 2');
    expect(PIECES.brandenburg_dialogue.title).toBe('Canon in D');
    expect(PIECES.valse_triste.title).toBe('Swan Lake Waltz');
    expect(PIECES.glassworks_pulse.title).toBe('Moonlight Sonata, Mvt. I');
    expect(PIECES.pastoral_horizon.title).toBe('Morning Mood');
    expect(PIECES.midnight_fantasia.title).toBe('Clair de Lune');

    expect(getPieceStepCount('morning_prelude')).toBe(16);
    expect(getPieceStepCount('brandenburg_dialogue')).toBe(16);
    expect(getPieceStepCount('gymnopedie_drift')).toBe(12);
    expect(getPieceStepCount('nocturne_velvet')).toBe(12);
    expect(getPieceStepCount('valse_triste')).toBe(12);
    expect(getPieceStepCount('glassworks_pulse')).toBe(12);
    expect(getPieceStepCount('pastoral_horizon')).toBe(12);
    expect(getPieceStepCount('midnight_fantasia')).toBe(12);

    for (const pieceId of PIECE_ORDER) {
      const stepsPerBar = getPieceStepCount(pieceId);
      const sectionLabels = new Set([
        getPieceSectionLabel(pieceId, 0),
        getPieceSectionLabel(pieceId, 4),
        getPieceSectionLabel(pieceId, 8),
        getPieceSectionLabel(pieceId, 12),
      ]);
      expect(sectionLabels.size).toBe(4);

      for (let measure = 0; measure < 16; measure++) {
        for (const v of ['metronome', 'cello', 'violin', 'flute', 'horn', 'harp'] as const) {
          for (const s of getPieceVoiceSteps(pieceId, 'strophic', v, measure)) {
            expect(s).toBeGreaterThanOrEqual(0);
            expect(s).toBeLessThan(stepsPerBar);
          }
        }
      }
      for (const stemId of STEM_IDS) {
        expect(resolveStemUrl(pieceId, stemId)).toContain(`stems/${pieceId}/${stemId}.ogg`);
      }
    }
  });

  it('computes deterministic finite stem gains gated by unlocked voices, chairs, and motifs', () => {
    const state = createInitialState();

    // Minute 1: only metronome is active -> base piano bed audible, all 5 orchestral layers silent
    const initial = computeStemGains(state);
    expect(initial.base).toBeGreaterThan(0.75);
    expect(initial.cello).toBe(0);
    expect(initial.violin).toBe(0);
    expect(initial.flute).toBe(0);
    expect(initial.horn).toBe(0);
    expect(initial.harp).toBe(0);

    // Unlock Cello -> cello fades in, base gently ducks
    state.voices.cello = 1;
    const withCello = computeStemGains(state);
    expect(withCello.cello).toBeGreaterThan(0.7);
    expect(withCello.base).toBeLessThan(initial.base);

    // Engage Contrabass chair -> deepens cello stem gain
    state.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
    state.activeChairs = ['contrabass'];
    expect(isChairEngaged(state, 'contrabass')).toBe(true);
    const withContrabass = computeStemGains(state);
    expect(withContrabass.cello).toBeGreaterThan(withCello.cello);

    // Unlock remaining voices + chairs + stopped_horn_echo motif
    state.voices = { metronome: 1, cello: 2, violin: 3, flute: 2, horn: 2, harp: 2 };
    state.activeChairs = ['contrabass', 'clarinet', 'celesta'];
    const fullBeforeMotif = computeStemGains(state);
    expect(fullBeforeMotif.violin).toBeGreaterThan(0.7);
    expect(fullBeforeMotif.flute).toBeGreaterThan(0.75);
    expect(fullBeforeMotif.horn).toBeGreaterThan(0.65);
    expect(fullBeforeMotif.harp).toBeGreaterThan(0.7);

    state.completedEtudes = ['brass_discipline'];
    state.activeMotif = 'stopped_horn_echo';
    expect(isMotifEngaged(state, 'stopped_horn_echo')).toBe(true);
    const withStoppedHorn = computeStemGains(state);
    expect(withStoppedHorn.horn).toBeLessThan(fullBeforeMotif.horn);

    // Non-finite voice level safety
    state.voices.violin = Number.NaN;
    state.voices.harp = Number.POSITIVE_INFINITY;
    const sanitized = computeStemGains(state);
    for (const stemId of STEM_IDS) {
      expect(Number.isFinite(sanitized[stemId])).toBe(true);
      expect(sanitized[stemId]).toBeGreaterThanOrEqual(0);
      expect(sanitized[stemId]).toBeLessThanOrEqual(1);
    }
  });

  it('starts all 6 stems phase-locked at the exact same startTime with loop=true and smoothly gates gains per voice', async () => {
    const { MockAudioContext, createdSources, createdGains, createdFilters } =
      createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });
    const { fetchedUrls } = stubFetchForStems();

    const synth = createOrchestraSynth();
    const loadingStates: boolean[] = [];
    const unsubscribe = synth.onLoadingChange((v) => loadingStates.push(v));

    const state = createInitialState();
    synth.syncState(state);
    await synth.setEnabled(true);
    await flushMicrotasks();

    expect(loadingStates).toEqual([true, false]);
    expect(synth.isLoadingStems()).toBe(false);
    expect(fetchedUrls).toHaveLength(6);
    for (const stemId of STEM_IDS) {
      expect(fetchedUrls.some((u) => u.endsWith(`stems/morning_prelude/${stemId}.ogg`))).toBe(true);
    }

    // All 6 AudioBufferSourceNodes created with loop = true and started at identical timestamp
    expect(createdSources).toHaveLength(6);
    const startTimes = new Set(createdSources.map((s) => s.startedAt));
    expect(startTimes.size).toBe(1);
    expect(createdSources[0].startedAt).toBeCloseTo(2.04, 6);
    for (const src of createdSources) {
      expect(src.loop).toBe(true);
      expect(src.start).toHaveBeenCalledTimes(1);
    }

    // Last 6 created GainNodes are the 6 stem gains (after bus gains + pieceBusGain)
    const stemGainNodes = createdGains.slice(-6);
    const [baseGain, celloGain, violinGain, fluteGain, hornGain, harpGain] = stemGainNodes;
    expect(baseGain.gain.value).toBeGreaterThan(0.75);
    expect(celloGain.gain.value).toBe(0);
    expect(violinGain.gain.value).toBe(0);
    expect(fluteGain.gain.value).toBe(0);
    expect(hornGain.gain.value).toBe(0);
    expect(harpGain.gain.value).toBe(0);

    // Unlock Cello & Violin -> smooth setTargetAtTime(..., 0.35) fades them in
    state.voices.cello = 1;
    state.voices.violin = 1;
    synth.triggerStep(0, 0, state);

    expect(celloGain.gain.setTargetAtTime).toHaveBeenCalledWith(
      expect.any(Number),
      2.0,
      STEM_GAIN_SMOOTH_SEC
    );
    expect(celloGain.gain.value).toBeGreaterThan(0.7);
    expect(violinGain.gain.value).toBeGreaterThan(0.7);
    expect(fluteGain.gain.value).toBe(0);

    // Engage Contrabass chair -> deepens cello gain and boosts cello lowshelf filter
    const celloShelf = createdFilters.find((f) => f.type === 'lowshelf');
    expect(celloShelf).toBeDefined();
    state.unlockedChairs = ['contrabass'];
    state.activeChairs = ['contrabass'];
    synth.syncState(state);
    expect(celloShelf?.gain.setTargetAtTime).toHaveBeenCalledWith(3.5, 2.0, STEM_GAIN_SMOOTH_SEC);

    unsubscribe();
  });

  it('crossfades smoothly over 0.9s on piece switch and disconnects all old nodes with zero leaks', async () => {
    vi.useFakeTimers();
    const { MockAudioContext, createdSources, createdGains, createdFilters } =
      createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });
    stubFetchForStems();

    const synth = createOrchestraSynth();
    const state = createInitialState();
    state.unlockedPieces = [...PIECE_ORDER];

    synth.syncState(state);
    await synth.setEnabled(true);
    await flushMicrotasks();

    const firstSources = createdSources.slice(0, 6);
    const firstPieceGains = createdGains.slice(-7); // pieceBusGain + 6 stemGains
    const firstCelloShelf = createdFilters[createdFilters.length - 1];
    expect(firstSources).toHaveLength(6);

    // Switch piece to Chopin Nocturne (nocturne_velvet)
    state.piece = 'nocturne_velvet';
    synth.syncState(state);
    await flushMicrotasks();

    const secondSources = createdSources.slice(6, 12);
    expect(secondSources).toHaveLength(6);
    expect(new Set(secondSources.map((s) => s.startedAt)).size).toBe(1);

    // First piece's pieceBusGain ramped smoothly to 0 over 0.9s
    const oldBusGain = firstPieceGains[0];
    expect(oldBusGain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0,
      2.0 + PIECE_CROSSFADE_SEC
    );

    // Before crossfade completes, old sources are still fading smoothly
    expect(firstSources.every((s) => !s.stopped)).toBe(true);

    // After crossfade completes, every old source, stemGain, shelf, and pieceBusGain is stopped & disconnected
    vi.advanceTimersByTime(1000);
    for (const src of firstSources) {
      expect(src.stop).toHaveBeenCalledTimes(1);
      expect(src.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of firstPieceGains) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    expect(firstCelloShelf.disconnect).toHaveBeenCalledTimes(1);

    // Switching back to cached morning_prelude requires zero loading and zero extra fetches
    const loadingEvents: boolean[] = [];
    synth.onLoadingChange((l) => loadingEvents.push(l));
    state.piece = 'morning_prelude';
    synth.syncState(state);
    expect(loadingEvents).toEqual([]);
    expect(createdSources).toHaveLength(18);

    // Disabling sound immediately stops & disconnects BOTH active and currently-fading rigs
    await synth.setEnabled(false);
    for (const src of createdSources) {
      expect(src.stop).toHaveBeenCalledTimes(1);
      expect(src.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('updates Venue reverb bus and Articulation EQ shaping cleanly', async () => {
    const { MockAudioContext, createdFilters, createdDelays, createdGains } =
      createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });
    stubFetchForStems();

    const synth = createOrchestraSynth();
    const state = createInitialState();
    synth.syncState(state);
    await synth.setEnabled(true);
    await flushMicrotasks();

    expect(createdDelays).toHaveLength(4);
    const artLowpass = createdFilters[0];
    const artShelf = createdFilters[1];
    const reverbDamping = createdFilters[3];
    const reverbSend = createdGains[3];

    // Switch Venue to Stone Vault -> lush cathedral send & deeper damping
    synth.setHall('stone_vault');
    expect(reverbSend.gain.setTargetAtTime).toHaveBeenLastCalledWith(
      HALLS.stone_vault.reverbWet,
      2.0,
      0.1
    );
    expect(reverbDamping.frequency.setTargetAtTime).toHaveBeenLastCalledWith(
      HALLS.stone_vault.reverbDampingHz,
      2.0,
      0.1
    );
    createdDelays.forEach((d, idx) => {
      expect(d.delayTime.setTargetAtTime).toHaveBeenLastCalledWith(
        HALLS.stone_vault.tapDelaysSec[idx],
        2.0,
        0.12
      );
    });

    // Switch Articulation to Con Sordino -> warm lowpass veil (~1450 Hz)
    state.hall = 'stone_vault';
    state.articulation = 'con_sordino';
    expect(getActiveArticulation(state)).toBe('con_sordino');
    synth.syncState(state);
    expect(artLowpass.frequency.setTargetAtTime).toHaveBeenLastCalledWith(1450, 2.0, 0.12);
    expect(artShelf.gain.setTargetAtTime).toHaveBeenLastCalledWith(-3.5, 2.0, 0.12);

    // Switch Articulation to Pizzicato -> brighter presence (+3.5 dB shelf) & tighter reverb send
    state.articulation = 'pizzicato';
    synth.syncState(state);
    expect(artLowpass.frequency.setTargetAtTime).toHaveBeenLastCalledWith(13500, 2.0, 0.12);
    expect(artShelf.gain.setTargetAtTime).toHaveBeenLastCalledWith(3.5, 2.0, 0.12);
    expect(reverbSend.gain.setTargetAtTime).toHaveBeenLastCalledWith(
      HALLS.stone_vault.reverbWet * 0.72,
      2.0,
      0.1
    );
  });

  it('plays Premiere chord and Etude cadence chimes with clean node disconnect', async () => {
    const { MockAudioContext, createdOscNodes } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    synth.playPremiereChord('c_major', 'vienna_hall');
    expect(createdOscNodes).toHaveLength(5);

    synth.playEtudeCadence('f_lydian', 'stone_vault');
    expect(createdOscNodes).toHaveLength(8);

    for (const osc of createdOscNodes) {
      expect(osc.started).toBe(true);
      expect(osc.stopped).toBe(true);
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('handles async resume races, suspend, and missing AudioContext/fetch gracefully in Node', async () => {
    // Pure Node environment (no window, no AudioContext, no fetch)
    vi.stubGlobal('fetch', undefined);
    const headlessSynth = createOrchestraSynth();
    const state = createInitialState();

    await expect(headlessSynth.setEnabled(true)).resolves.toBeUndefined();
    expect(() => headlessSynth.triggerStep(0, 0, state)).not.toThrow();
    expect(() => headlessSynth.playPremiereChord('c_major')).not.toThrow();
    expect(() => headlessSynth.playEtudeCadence('a_minor')).not.toThrow();
    await expect(headlessSynth.suspend()).resolves.toBeUndefined();
    await expect(headlessSynth.resume()).resolves.toBeUndefined();
    expect(headlessSynth.isLoadingStems()).toBe(false);

    // AudioContext present, but fetch absent -> falls back cleanly without throwing
    const { MockAudioContext, createdSources } = createMockAudioContext({ includeStems: false });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });
    const noFetchSynth = createOrchestraSynth();
    noFetchSynth.syncState(state);
    await noFetchSynth.setEnabled(true);
    expect(() => noFetchSynth.triggerStep(0, 0, state)).not.toThrow();
    expect(createdSources).toHaveLength(0);

    // Async race: setEnabled(false) called while AudioContext.resume() is still pending
    let resolveResume!: () => void;
    const { MockAudioContext: RaceCtx, createdSources: raceSources } = createMockAudioContext({
      onResume: (ctxRef) =>
        new Promise<void>((resolve) => {
          resolveResume = () => {
            ctxRef.state = 'running';
            resolve();
          };
        }),
    });
    vi.stubGlobal('window', { AudioContext: RaceCtx });
    stubFetchForStems();

    const raceSynth = createOrchestraSynth();
    raceSynth.syncState(state);
    const enablePromise = raceSynth.setEnabled(true);
    const disablePromise = raceSynth.setEnabled(false);
    resolveResume();
    await Promise.all([enablePromise, disablePromise]);
    await flushMicrotasks();

    expect(raceSynth.isEnabled()).toBe(false);
    expect(raceSources).toHaveLength(0);

    // Invalid piece id falls back safely to morning_prelude
    expect(resolveStemUrl('nonexistent' as PieceId, 'base')).toContain(
      'stems/morning_prelude/base.ogg'
    );
  });

  it('prevents load-token churn during slow loads and prevents unbounded fetch retry storms on rejected fetches', async () => {
    // Part A: Slow in-flight fetch across repeated triggerStep() calls does not churn loadToken or duplicate fetches
    const { MockAudioContext: SlowCtx, createdSources: slowSources } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: SlowCtx });

    const resolvers: Array<() => void> = [];
    const slowFetch = vi.fn(
      () =>
        new Promise<{ ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }>((resolve) => {
          resolvers.push(() =>
            resolve({
              ok: true,
              arrayBuffer: async () => new ArrayBuffer(16),
            })
          );
        })
    );
    vi.stubGlobal('fetch', slowFetch);

    const slowSynth = createOrchestraSynth();
    const loadingHistory: boolean[] = [];
    slowSynth.onLoadingChange((v) => loadingHistory.push(v));

    const state = createInitialState();
    slowSynth.syncState(state);
    await slowSynth.setEnabled(true);

    // Simulate 10 beat steps (~1.8s) firing while initial fetch is still pending
    for (let step = 0; step < 10; step++) {
      slowSynth.triggerStep(step, 0, state);
    }
    expect(slowFetch).toHaveBeenCalledTimes(6);
    expect(slowSynth.isLoadingStems()).toBe(true);
    expect(loadingHistory).toEqual([true]);

    // Resolve the slow fetches -> stems must start cleanly (proving loadToken did NOT churn)
    for (const r of resolvers) r();
    await flushMicrotasks();
    expect(slowSynth.isLoadingStems()).toBe(false);
    expect(loadingHistory).toEqual([true, false]);
    expect(slowSources).toHaveLength(6);

    // Part B: Rejected / 404 fetch stays strictly bounded across subsequent triggerStep() calls
    const { MockAudioContext: FailCtx, createdSources: failSources } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: FailCtx });

    let shouldFail = true;
    const failingFetch = vi.fn(async () => {
      if (shouldFail) {
        return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    });
    vi.stubGlobal('fetch', failingFetch);

    const failSynth = createOrchestraSynth();
    const failLoadingHistory: boolean[] = [];
    failSynth.onLoadingChange((v) => failLoadingHistory.push(v));

    const failState = createInitialState();
    failSynth.syncState(failState);
    await failSynth.setEnabled(true);
    await flushMicrotasks();

    expect(failingFetch).toHaveBeenCalledTimes(6);
    expect(failSynth.isLoadingStems()).toBe(false);
    expect(failLoadingHistory).toEqual([true, false]);
    expect(failSources).toHaveLength(0);

    // Fire 20 subsequent triggerStep() calls -> ZERO additional fetches and ZERO loading flicker
    for (let step = 0; step < 20; step++) {
      failSynth.triggerStep(step % 16, Math.floor(step / 16), failState);
    }
    await flushMicrotasks();
    expect(failingFetch).toHaveBeenCalledTimes(6);
    expect(failSynth.isLoadingStems()).toBe(false);
    expect(failLoadingHistory).toEqual([true, false]);

    // Explicit mute -> unmute clears failedPieces and allows a clean retry
    shouldFail = false;
    await failSynth.setEnabled(false);
    await failSynth.setEnabled(true);
    await flushMicrotasks();
    expect(failingFetch).toHaveBeenCalledTimes(12);
    expect(failSources).toHaveLength(6);
    expect(failSynth.isLoadingStems()).toBe(false);
  });
});
