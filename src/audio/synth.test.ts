import { afterEach, describe, expect, it, vi } from 'vitest';
import { FORM_ORDER, HALLS, PIECES, PIECE_ORDER } from '../engine/data';
import { createInitialState } from '../engine/sim';
import {
  createBreathNoiseBuffer,
  playPhysicalBowedString,
  playPhysicalFlute,
  playPhysicalFrenchHorn,
  playPhysicalHarp,
  playPhysicalPiano,
  playPhysicalTone,
} from './physicalVoices';
import {
  getPiecePianoEvent,
  getPieceSectionLabel,
  getPieceStepCount,
  getPieceVoiceSteps,
} from './repertoire';
import {
  SAMPLE_INSTRUMENT_IDS,
  type SampleManifest,
  computePlaybackRate,
  createOrchestraSampler,
  selectNearestZone,
} from './sampler';
import {
  createOrchestraSynth,
  getActiveArticulation,
  isChairEngaged,
  isMotifEngaged,
} from './synth';

function createMockAudioContext(options: { includeSpatial?: boolean; includeSampler?: boolean } = {}) {
  const includeSpatial = options.includeSpatial ?? true;
  const includeSampler = options.includeSampler ?? false;

  const createdOscillators: Array<{
    type: OscillatorType;
    freq: number;
    started: boolean;
    stopped: boolean;
  }> = [];

  const createdBufferSources: Array<{
    buffer: AudioBuffer | null;
    playbackRate: number;
    loop: boolean;
    started: boolean;
    stopped: boolean;
    node: MockBufferSourceNode;
  }> = [];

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

  const createdGains: MockGainNode[] = [];
  const createdFilters: MockFilterNode[] = [];
  const createdPanners: MockStereoPannerNode[] = [];
  const createdDelays: MockDelayNode[] = [];
  const createdOscNodes: MockOscillatorNode[] = [];

  class MockOscillatorNode extends MockNode {
    type: OscillatorType = 'sine';
    frequency = new MockAudioParam();
    onended: (() => void) | null = null;
    private record = { type: 'sine' as OscillatorType, freq: 0, started: false, stopped: false };

    constructor() {
      super();
      createdOscillators.push(this.record);
      createdOscNodes.push(this);
    }

    start = vi.fn(() => {
      this.record.type = this.type;
      this.record.freq = this.frequency.value;
      this.record.started = true;
    });

    stop = vi.fn(() => {
      this.record.stopped = true;
      this.onended?.();
    });
  }

  class MockBufferSourceNode extends MockNode {
    buffer: AudioBuffer | null = null;
    loop = false;
    playbackRate = new MockAudioParam();
    onended: (() => void) | null = null;
    private record: {
      buffer: AudioBuffer | null;
      playbackRate: number;
      loop: boolean;
      started: boolean;
      stopped: boolean;
      node: MockBufferSourceNode;
    };

    constructor() {
      super();
      this.playbackRate.value = 1;
      this.record = {
        buffer: null,
        playbackRate: 1,
        loop: false,
        started: false,
        stopped: false,
        node: this,
      };
      createdBufferSources.push(this.record);
    }

    start = vi.fn(() => {
      this.record.buffer = this.buffer;
      this.record.playbackRate = this.playbackRate.value;
      this.record.loop = this.loop;
      this.record.started = true;
    });

    stop = vi.fn(() => {
      this.record.stopped = true;
      this.onended?.();
    });
  }

  class MockAudioContext {
    state: AudioContextState = 'suspended';
    currentTime = 1.0;
    sampleRate = 44100;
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
    createOscillator = vi.fn(() => new MockOscillatorNode());
    createBuffer?: (numChannels: number, length: number, sampleRate: number) => AudioBuffer;
    createBufferSource?: () => MockBufferSourceNode;
    decodeAudioData?: (data: ArrayBuffer) => Promise<AudioBuffer>;
    createStereoPanner?: () => MockStereoPannerNode;
    createDelay?: (maxDelayTime?: number) => MockDelayNode;

    constructor() {
      if (includeSpatial) {
        this.createStereoPanner = vi.fn(() => {
          const node = new MockStereoPannerNode();
          createdPanners.push(node);
          return node;
        });
        this.createDelay = vi.fn((maxDelayTime?: number) => {
          const node = new MockDelayNode(maxDelayTime);
          createdDelays.push(node);
          return node;
        });
      }
      if (includeSampler) {
        this.createBuffer = vi.fn((numChannels: number, length: number, sampleRate: number) => {
          const data = new Float32Array(length);
          return {
            duration: length / sampleRate,
            length,
            numberOfChannels: numChannels,
            sampleRate,
            getChannelData: () => data,
            __isBreathNoise: true,
          } as unknown as AudioBuffer;
        });
        this.createBufferSource = vi.fn(() => new MockBufferSourceNode());
        this.decodeAudioData = vi.fn(async (buf: ArrayBuffer) => {
          const tag = new TextDecoder().decode(new Uint8Array(buf));
          return {
            duration: 2.3,
            length: 44100 * 2.3,
            numberOfChannels: 1,
            sampleRate: 44100,
            __tag: tag,
          } as unknown as AudioBuffer;
        });
      }
    }

    resume = vi.fn(async () => {
      this.state = 'running';
    });

    suspend = vi.fn(async () => {
      this.state = 'suspended';
    });
  }

  return {
    MockAudioContext,
    createdOscillators,
    createdOscNodes,
    createdBufferSources,
    createdGains,
    createdFilters,
    createdPanners,
    createdDelays,
  };
}

function buildTestManifest(): SampleManifest {
  return {
    piano: [
      { file: 'piano_c3.mp3', rootMidi: 48, loopStartSec: 0, loopEndSec: 0, isLooping: false },
      { file: 'piano_c4.mp3', rootMidi: 60, loopStartSec: 0, loopEndSec: 0, isLooping: false },
      { file: 'piano_c5.mp3', rootMidi: 72, loopStartSec: 0, loopEndSec: 0, isLooping: false },
    ],
    cello: [
      { file: 'cello_c3.mp3', rootMidi: 48, loopStartSec: 0.1, loopEndSec: 2.1, isLooping: true },
      { file: 'cello_d4.mp3', rootMidi: 62, loopStartSec: 0.1, loopEndSec: 2.1, isLooping: true },
    ],
    violin: [
      { file: 'violin_g4.mp3', rootMidi: 67, loopStartSec: 0.1, loopEndSec: 2.0, isLooping: true },
      { file: 'violin_e5.mp3', rootMidi: 76, loopStartSec: 0.1, loopEndSec: 2.0, isLooping: true },
    ],
    pizzicato: [
      { file: 'pizzicato_c4.mp3', rootMidi: 60, loopStartSec: 0, loopEndSec: 0, isLooping: false },
      { file: 'pizzicato_c5.mp3', rootMidi: 72, loopStartSec: 0, loopEndSec: 0, isLooping: false },
    ],
    contrabass: [
      { file: 'contrabass_d2.mp3', rootMidi: 38, loopStartSec: 0.1, loopEndSec: 2.1, isLooping: true },
      { file: 'contrabass_c3.mp3', rootMidi: 48, loopStartSec: 0.1, loopEndSec: 2.1, isLooping: true },
    ],
    flute: [
      { file: 'flute_c5.mp3', rootMidi: 72, loopStartSec: 0.1, loopEndSec: 2.0, isLooping: true },
      { file: 'flute_g5.mp3', rootMidi: 79, loopStartSec: 0.1, loopEndSec: 2.0, isLooping: true },
    ],
    clarinet: [
      { file: 'clarinet_c4.mp3', rootMidi: 60, loopStartSec: 0.1, loopEndSec: 2.0, isLooping: true },
      { file: 'clarinet_c5.mp3', rootMidi: 72, loopStartSec: 0.1, loopEndSec: 2.0, isLooping: true },
    ],
    horn: [
      { file: 'horn_f3.mp3', rootMidi: 53, loopStartSec: 0.1, loopEndSec: 2.1, isLooping: true },
      { file: 'horn_c4.mp3', rootMidi: 60, loopStartSec: 0.1, loopEndSec: 2.1, isLooping: true },
    ],
    harp: [
      { file: 'harp_c4.mp3', rootMidi: 60, loopStartSec: 0, loopEndSec: 0, isLooping: false },
      { file: 'harp_c5.mp3', rootMidi: 72, loopStartSec: 0, loopEndSec: 0, isLooping: false },
    ],
    celesta: [
      { file: 'celesta_c5.mp3', rootMidi: 72, loopStartSec: 0, loopEndSec: 0, isLooping: false },
      { file: 'celesta_c6.mp3', rootMidi: 84, loopStartSec: 0, loopEndSec: 0, isLooping: false },
    ],
    timpani: [
      { file: 'timpani_c3.mp3', rootMidi: 48, loopStartSec: 0, loopEndSec: 0, isLooping: false },
    ],
    woodblock: [
      { file: 'woodblock_c5.mp3', rootMidi: 72, loopStartSec: 0, loopEndSec: 0, isLooping: false },
    ],
  };
}

function stubSampleFetch(manifest: SampleManifest) {
  const fetchMock = vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith('/manifest.json')) {
      return {
        ok: true,
        json: async () => manifest,
      };
    }
    const file = url.split('/').pop() ?? 'sample.mp3';
    const bytes = new TextEncoder().encode(file);
    return {
      ok: true,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Orchestra Sampler', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('selects nearest register zone and computes exact equal-temperament playbackRate', () => {
    const pianoZones = [
      { file: 'piano_c3.mp3', rootMidi: 48 },
      { file: 'piano_c4.mp3', rootMidi: 60 },
      { file: 'piano_c5.mp3', rootMidi: 72 },
    ];

    expect(selectNearestZone([], 60)).toBeNull();
    expect(selectNearestZone(pianoZones, 42)?.file).toBe('piano_c3.mp3');
    expect(selectNearestZone(pianoZones, 53)?.file).toBe('piano_c3.mp3');
    // Tie at midpoint (54 is 6st from 48 and 6st from 60) prefers higher rootMidi (60) for warmer down-pitching
    expect(selectNearestZone(pianoZones, 54)?.file).toBe('piano_c4.mp3');
    expect(selectNearestZone(pianoZones, 64)?.file).toBe('piano_c4.mp3');
    expect(selectNearestZone(pianoZones, 76)?.file).toBe('piano_c5.mp3');

    // Exact 2^((targetMidi - rootMidi) / 12) math
    expect(computePlaybackRate(60, 60)).toBeCloseTo(1.0, 10);
    expect(computePlaybackRate(72, 60)).toBeCloseTo(2.0, 10);
    expect(computePlaybackRate(48, 60)).toBeCloseTo(0.5, 10);
    expect(computePlaybackRate(67, 60)).toBeCloseTo(Math.pow(2, 7 / 12), 10);
    expect(computePlaybackRate(64, 67)).toBeCloseTo(Math.pow(2, -3 / 12), 10);

    // Clamping & non-finite guards
    expect(computePlaybackRate(120, 48)).toBe(4.0);
    expect(computePlaybackRate(0, 84)).toBe(0.125);
    expect(computePlaybackRate(NaN, 60)).toBe(1.0);
    expect(computePlaybackRate(60, Infinity)).toBe(1.0);
  });

  it('lazily loads manifest + MP3 buffers, routes AudioBufferSourceNodes cleanly, uses real pizzicato samples, and leaks zero nodes', async () => {
    const manifest = buildTestManifest();
    const fetchMock = stubSampleFetch(manifest);
    const {
      MockAudioContext,
      createdOscillators,
      createdBufferSources,
      createdGains,
      createdFilters,
      createdPanners,
    } = createMockAudioContext({ includeSpatial: true, includeSampler: true });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const statuses: string[] = [];
    const sampler = createOrchestraSampler({ baseUrl: './samples' });
    sampler.onStatusChange((s) => statuses.push(s));

    const synth = createOrchestraSynth({ sampler });
    expect(synth.getSampleStatus()).toBe('idle');
    expect(fetchMock).not.toHaveBeenCalled();

    // Enable -> lazily loads manifest + decodes all 12 instruments
    await synth.setEnabled(true);
    // Wait for background sample decoding to settle
    await vi.waitFor(() => {
      expect(synth.getSampleStatus()).toBe('ready');
    });
    expect(statuses).toEqual(['loading', 'ready']);
    for (const inst of SAMPLE_INSTRUMENT_IDS) {
      expect(sampler.getZone(inst, 60)).not.toBeNull();
    }

    const baseBusGains = createdGains.length;
    const baseBusFilters = createdFilters.length;
    const baseBusPanners = createdPanners.length;

    // 1. Trigger Bach Prelude step 0 with full orchestra + all 3 chairs in Stone Vault (stereoWidth 1.0)
    const state = createInitialState();
    state.hall = 'stone_vault';
    state.voices = {
      metronome: 1,
      cello: 1,
      violin: 1,
      flute: 1,
      horn: 1,
      harp: 1,
    };
    state.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
    state.activeChairs = ['contrabass', 'clarinet', 'celesta'];

    synth.triggerStep(0, 0, state);
    // Zero fallback oscillators used when samples are decoded!
    expect(createdOscillators).toHaveLength(0);
    // Piano(1) + Woodblock(1) + Cello(1) + Contrabass(1) + Violin(1) + Flute(1) + Clarinet(1) + Horn(1) + Timpani(1) = 9 sampled voices!
    expect(createdBufferSources).toHaveLength(9);

    const tags = createdBufferSources.map(
      (s) => (s.buffer as unknown as { __tag: string }).__tag
    );
    expect(tags).toEqual([
      'piano_c4.mp3',      // MIDI 60 -> root 60
      'woodblock_c5.mp3',  // MIDI 76 -> root 72
      'cello_c3.mp3',      // MIDI 48 -> root 48
      'contrabass_d2.mp3', // MIDI 36 -> root 38
      'violin_e5.mp3',     // MIDI 76 -> root 76
      'flute_g5.mp3',      // MIDI 79 -> root 79
      'clarinet_c5.mp3',   // MIDI 67 -> root 72
      'horn_f3.mp3',       // MIDI 55 -> root 53
      'timpani_c3.mp3',    // MIDI 48 -> root 48
    ]);

    // Verify exact playbackRate math on sampled sources
    expect(createdBufferSources[0].playbackRate).toBeCloseTo(1.0, 10); // C4 on C4
    expect(createdBufferSources[1].playbackRate).toBeCloseTo(Math.pow(2, 4 / 12), 10); // E5 on C5
    expect(createdBufferSources[3].playbackRate).toBeCloseTo(Math.pow(2, -2 / 12), 10); // C2 on D2
    expect(createdBufferSources[7].playbackRate).toBeCloseTo(Math.pow(2, 2 / 12), 10); // G3 on F3

    // Verify Harp + Celesta on step 1
    const beforeHarp = createdBufferSources.length;
    synth.triggerStep(1, 0, state);
    const harpTags = createdBufferSources
      .slice(beforeHarp)
      .map((s) => (s.buffer as unknown as { __tag: string }).__tag);
    expect(harpTags).toEqual(['piano_c4.mp3', 'harp_c5.mp3', 'celesta_c6.mp3']);

    // 2. Pizzicato articulation switches Cello & Violin to REAL recorded 'pizzicato' string samples!
    const beforePizz = createdBufferSources.length;
    state.articulation = 'pizzicato';
    state.voices = { metronome: 0, cello: 1, violin: 1, flute: 0, horn: 0, harp: 0 };
    state.activeChairs = [];
    synth.triggerStep(0, 0, state);
    const pizzTags = createdBufferSources
      .slice(beforePizz)
      .map((s) => (s.buffer as unknown as { __tag: string }).__tag);
    expect(pizzTags).toEqual(['piano_c4.mp3', 'pizzicato_c4.mp3', 'pizzicato_c5.mp3']);

    // 3. Con Sordino applies warm muted lowpass filter on sampled strings
    const beforeSordFilters = createdFilters.length;
    state.articulation = 'con_sordino';
    synth.triggerStep(0, 0, state);
    const sordFilters = createdFilters.slice(beforeSordFilters);
    // Piano (1500 Hz), Cello (1100 Hz), Violin (1550 Hz)
    expect(sordFilters[1].frequency.value).toBeLessThanOrEqual(1200);
    expect(sordFilters[2].frequency.value).toBeLessThanOrEqual(1600);

    // 4. Zero leaked nodes: every per-note AudioBufferSourceNode, filter, gain env, and panner disconnected on end
    for (const rec of createdBufferSources) {
      expect(rec.started).toBe(true);
      expect(rec.stopped).toBe(true);
      expect(rec.node.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of createdGains.slice(baseBusGains)) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const f of createdFilters.slice(baseBusFilters)) {
      expect(f.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const p of createdPanners.slice(baseBusPanners)) {
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('falls back cleanly when fetch or manifest fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    const { MockAudioContext } = createMockAudioContext({ includeSampler: true });
    const ctx = new MockAudioContext() as unknown as AudioContext;
    const sampler = createOrchestraSampler();
    const ok = await sampler.load(ctx);
    expect(ok).toBe(false);
    expect(sampler.getStatus()).toBe('fallback');
    expect(sampler.isReady()).toBe(false);
  });
});

describe('Orchestra Synthesizer (Oscillator Fallback & Repertoire Contracts)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts muted and degrades safely when AudioContext is unavailable', async () => {
    const synth = createOrchestraSynth();
    const state = createInitialState();

    expect(synth.isEnabled()).toBe(false);
    await expect(synth.setEnabled(true)).resolves.toBeUndefined();
    expect(synth.isEnabled()).toBe(true);

    expect(() => synth.triggerStep(0, 0, state)).not.toThrow();
    expect(() => synth.playPremiereChord('c_major')).not.toThrow();
    expect(() => synth.playEtudeCadence('c_major')).not.toThrow();
    await expect(synth.suspend()).resolves.toBeUndefined();
    await expect(synth.resume()).resolves.toBeUndefined();
  });

  it('triggers voice oscillators across steps and supports premiere chord & suspend/resume in Node fallback', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    const state = createInitialState();
    state.voices.cello = 1;
    state.voices.violin = 1;
    state.voices.flute = 1;
    state.voices.horn = 1;
    state.voices.harp = 1;

    // Muted initially: triggerStep emits nothing
    synth.triggerStep(0, 0, state);
    expect(createdOscillators).toHaveLength(0);

    // Enable on user interaction
    await synth.setEnabled(true);
    expect(synth.isEnabled()).toBe(true);

    // Step 0 triggers piano, metronome, cello (2 osc), violin, flute, horn
    synth.triggerStep(0, 0, state);
    expect(createdOscillators.length).toBeGreaterThanOrEqual(6);

    const beforeHarpCount = createdOscillators.length;
    // Step 1 triggers piano + harp offbeat
    synth.triggerStep(1, 0, state);
    expect(createdOscillators.length).toBe(beforeHarpCount + 2);

    // Step 6 triggers piano + violin + flute polyrhythm accent
    const beforeStep6 = createdOscillators.length;
    synth.triggerStep(6, 0, state);
    expect(createdOscillators.length).toBe(beforeStep6 + 3);

    // Premiere chord triggers 5 arpeggiated tones
    const beforeChord = createdOscillators.length;
    synth.playPremiereChord('d_dorian');
    expect(createdOscillators.length).toBe(beforeChord + 5);

    // Suspend pauses emission until resume
    await synth.suspend();
    const beforeSuspended = createdOscillators.length;
    synth.triggerStep(0, 1, state);
    expect(createdOscillators.length).toBe(beforeSuspended);

    await synth.resume();
    synth.triggerStep(0, 1, state);
    expect(createdOscillators.length).toBeGreaterThan(beforeSuspended);

    // Mute stops cleanly
    await synth.setEnabled(false);
    expect(synth.isEnabled()).toBe(false);
  });

  it('suspends AudioContext if muted while an async resume() is still pending', async () => {
    const { MockAudioContext } = createMockAudioContext();
    let resolveResume!: () => void;
    const pendingResume = new Promise<void>((resolve) => {
      resolveResume = resolve;
    });

    let capturedCtx: InstanceType<typeof MockAudioContext> | null = null;
    class SlowResumeAudioContext extends MockAudioContext {
      constructor() {
        super();
        capturedCtx = this;
      }

      override resume = vi.fn(async () => {
        await pendingResume;
        this.state = 'running';
      });
    }

    vi.stubGlobal('window', { AudioContext: SlowResumeAudioContext });

    const synth = createOrchestraSynth();
    const enablePromise = synth.setEnabled(true);
    await synth.setEnabled(false);
    expect(synth.isEnabled()).toBe(false);

    resolveResume();
    await enablePromise;

    expect(capturedCtx).not.toBeNull();
    expect(capturedCtx!.suspend).toHaveBeenCalledTimes(1);
    expect(capturedCtx!.state).toBe('suspended');
  });

  it('builds 4-tap reverb bus, updates parameters via setHall, and pans voices by hall stereoWidth', async () => {
    const {
      MockAudioContext,
      createdGains,
      createdFilters,
      createdPanners,
      createdDelays,
    } = createMockAudioContext({ includeSpatial: true });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // 4-tap reverb bus initialized for cedar_salon
    expect(createdDelays).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      expect(createdDelays[i].maxDelayTime).toBe(0.5);
      expect(createdDelays[i].delayTime.value).toBeCloseTo(HALLS.cedar_salon.tapDelaysSec[i], 6);
    }
    // 4 static tap panners created during bus setup
    expect(createdPanners).toHaveLength(4);
    expect(createdPanners.map((p) => p.pan.value)).toEqual([-0.65, 0.65, -0.38, 0.38]);

    const reverbSend = createdGains.find((g) => Math.abs(g.gain.value - 0.14) < 1e-6);
    const reverbDamping = createdFilters.find((f) => Math.abs(f.Q.value - 0.5) < 1e-6);
    expect(reverbSend).toBeDefined();
    expect(reverbDamping).toBeDefined();
    expect(reverbDamping!.frequency.value).toBe(HALLS.cedar_salon.reverbDampingHz);

    // Switch to Vienna Shoebox Hall via setHall
    synth.setHall('vienna_hall');
    expect(reverbSend!.gain.setTargetAtTime).toHaveBeenCalledWith(
      HALLS.vienna_hall.reverbWet,
      1.0,
      0.08
    );
    expect(reverbDamping!.frequency.setTargetAtTime).toHaveBeenCalledWith(
      HALLS.vienna_hall.reverbDampingHz,
      1.0,
      0.08
    );
    for (let i = 0; i < 4; i++) {
      expect(createdDelays[i].delayTime.setTargetAtTime).toHaveBeenCalledWith(
        HALLS.vienna_hall.tapDelaysSec[i],
        1.0,
        0.1
      );
    }

    // Trigger step 0 with all voices in Cedar Salon (width 0.75)
    const state = createInitialState();
    state.voices.cello = 1;
    state.voices.violin = 1;
    state.voices.flute = 1;
    state.voices.horn = 1;
    state.hall = 'cedar_salon';

    const panCountBeforeCedar = createdPanners.length;
    synth.triggerStep(0, 0, state);
    // Piano (-0.12), Metronome (0), Cello x2 (+0.50), Violin (-0.52), Flute (-0.22), Horn (+0.32) — all * 0.75
    const cedarNotePans = createdPanners.slice(panCountBeforeCedar).map((p) => p.pan.value);
    expect(cedarNotePans).toHaveLength(7);
    expect(cedarNotePans[0]).toBeCloseTo(-0.12 * 0.75, 6);
    expect(cedarNotePans[1]).toBeCloseTo(0, 6);
    expect(cedarNotePans[2]).toBeCloseTo(0.5 * 0.75, 6);
    expect(cedarNotePans[4]).toBeCloseTo(-0.52 * 0.75, 6);
    expect(cedarNotePans[5]).toBeCloseTo(-0.22 * 0.75, 6);
    expect(cedarNotePans[6]).toBeCloseTo(0.32 * 0.75, 6);

    // Premiere chord spreads 5 notes across [-0.4, -0.2, 0, 0.2, 0.4] * stereoWidth and syncs hall
    const panCountBeforeChord = createdPanners.length;
    synth.playPremiereChord('f_lydian', 'stone_vault');
    const chordPans = createdPanners.slice(panCountBeforeChord).map((p) => p.pan.value);
    expect(chordPans).toHaveLength(5);
    expect(chordPans[0]).toBeCloseTo(-0.4, 6);
    expect(chordPans[1]).toBeCloseTo(-0.2, 6);
    expect(chordPans[2]).toBeCloseTo(0, 6);
    expect(chordPans[3]).toBeCloseTo(0.2, 6);
    expect(chordPans[4]).toBeCloseTo(0.4, 6);
    expect(reverbSend!.gain.setTargetAtTime).toHaveBeenCalledWith(
      HALLS.stone_vault.reverbWet,
      1.0,
      0.08
    );
  });

  it('degrades gracefully on minimal AudioContext without StereoPanner or DelayNode', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext({
      includeSpatial: false,
    });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    synth.setHall('stone_vault');
    await synth.setEnabled(true);

    const state = createInitialState();
    state.hall = 'vienna_hall';
    state.voices.violin = 1;
    expect(() => synth.triggerStep(0, 0, state)).not.toThrow();
    expect(() => synth.playPremiereChord('c_major', 'stone_vault')).not.toThrow();
    expect(createdOscillators.length).toBe(8); // 1 piano + 1 metronome + 1 violin + 5 chord notes
  });

  it('plays Imitative Canon with Flute entering at step 4 an octave above Violin step 0', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    const state = createInitialState();
    state.form = 'canon';
    state.voices.metronome = 0;
    state.voices.violin = 1;
    state.voices.flute = 1;

    // Step 0: only Violin triggers (Flute rests until step 4)
    synth.triggerStep(0, 0, state);
    expect(createdOscillators).toHaveLength(1);
    const violinStep0Freq = createdOscillators[0].freq;

    // Step 4: Violin + Flute (Flute imitates Violin step 0 one octave higher = 2x freq)
    const beforeStep4 = createdOscillators.length;
    synth.triggerStep(4, 0, state);
    const step4Oscs = createdOscillators.slice(beforeStep4);
    expect(step4Oscs).toHaveLength(2);
    const fluteStep4Freq = step4Oscs[1].freq;
    expect(fluteStep4Freq).toBeCloseTo(violinStep0Freq * 2, 6);

    // Harp enters on Canon off-steps [3, 7, 11, 15]
    state.voices.violin = 0;
    state.voices.flute = 0;
    state.voices.harp = 1;
    const beforeStep1 = createdOscillators.length;
    synth.triggerStep(1, 0, state);
    expect(createdOscillators).toHaveLength(beforeStep1);
    synth.triggerStep(3, 0, state);
    expect(createdOscillators).toHaveLength(beforeStep1 + 1);
  });

  it('plays Passacaglia descending tonic-anchored ground bass and evolving 4-bar Violin variations', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    const bassState = createInitialState();
    bassState.form = 'passacaglia';
    bassState.eraIndex = 1;
    bassState.voices.metronome = 0;
    bassState.voices.cello = 1;

    const bassFreqs: number[] = [];
    for (const step of [0, 4, 8, 12]) {
      const before = createdOscillators.length;
      synth.triggerStep(step, 1, bassState);
      const added = createdOscillators.slice(before);
      expect(added).toHaveLength(2);
      bassFreqs.push(added[0].freq);
    }
    expect(bassFreqs[0]).toBeCloseTo(440 * Math.pow(2, (48 - 69) / 12), 4);
    expect(bassFreqs[0]).toBeGreaterThan(bassFreqs[1]);
    expect(bassFreqs[1]).toBeGreaterThan(bassFreqs[2]);
    expect(bassFreqs[2]).toBeGreaterThan(bassFreqs[3]);

    const violinState = createInitialState();
    violinState.form = 'passacaglia';
    violinState.voices.metronome = 0;
    violinState.voices.violin = 1;

    const barNoteCounts: number[] = [];
    for (let bar = 0; bar < 4; bar++) {
      const before = createdOscillators.length;
      for (let step = 0; step < 16; step++) {
        synth.triggerStep(step, bar, violinState);
      }
      barNoteCounts.push(createdOscillators.length - before);
    }
    expect(barNoteCounts).toEqual([2, 4, 8, 8]);
  });

  it('shifts Minimalist Phase Flute and Harp patterns across measures', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    const state = createInitialState();
    state.form = 'minimalist_phase';
    state.voices.metronome = 0;
    state.voices.flute = 1;
    state.voices.harp = 1;
    state.voices.horn = 1;

    const collectTriggeredSteps = (measure: number) => {
      const steps: number[] = [];
      for (let step = 0; step < 16; step++) {
        const before = createdOscillators.length;
        synth.triggerStep(step, measure, state);
        if (createdOscillators.length > before) {
          steps.push(step);
        }
      }
      return steps;
    };

    const m0Steps = collectTriggeredSteps(0);
    const m1Steps = collectTriggeredSteps(1);
    const m2Steps = collectTriggeredSteps(2);

    expect(m0Steps).toEqual([0, 1, 3, 5, 6, 9, 10, 12, 13]);
    expect(m1Steps).toEqual([1, 3, 4, 7, 8, 11, 13, 15]);
    expect(m2Steps).not.toEqual(m0Steps);
    expect(m2Steps).not.toEqual(m1Steps);
  });

  it('layers Contrabass sawtooth sub-octave, Clarinet square reed, and Celesta 2.756x shimmer only when engaged', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // 1. Contrabass 16' on Cello step 0
    const bassState = createInitialState();
    bassState.voices.metronome = 0;
    bassState.voices.cello = 1;

    // Locked / inactive -> 1 piano + 2 cello oscillators (triangle + sine)
    synth.triggerStep(0, 0, bassState);
    expect(createdOscillators).toHaveLength(3);
    const celloFreq = createdOscillators[1].freq;

    // Unlocked but inactive -> still 3 oscillators
    bassState.unlockedChairs = ['contrabass'];
    bassState.activeChairs = [];
    expect(isChairEngaged(bassState, 'contrabass')).toBe(false);
    synth.triggerStep(0, 0, bassState);
    expect(createdOscillators).toHaveLength(6);

    // Engaged -> adds sawtooth sub-octave + sine sub-anchor at celloFreq / 2
    bassState.activeChairs = ['contrabass'];
    expect(isChairEngaged(bassState, 'contrabass')).toBe(true);
    const beforeBass = createdOscillators.length;
    synth.triggerStep(0, 0, bassState);
    const bassAdded = createdOscillators.slice(beforeBass);
    expect(bassAdded).toHaveLength(5); // piano(1) + cello(2) + contrabass(2)
    expect(bassAdded[3].type).toBe('sawtooth');
    expect(bassAdded[3].freq).toBeCloseTo(celloFreq / 2, 6);
    expect(bassAdded[4].type).toBe('sine');
    expect(bassAdded[4].freq).toBeCloseTo(celloFreq / 2, 6);

    // Minimalist Phase Cello also layers Contrabass (legacy form mode has no piano)
    bassState.form = 'minimalist_phase';
    const beforePhaseBass = createdOscillators.length;
    synth.triggerStep(3, 0, bassState);
    const phaseBassAdded = createdOscillators.slice(beforePhaseBass);
    expect(phaseBassAdded).toHaveLength(4);
    expect(phaseBassAdded[2].type).toBe('sawtooth');

    // 2. Chalumeau Clarinet on Flute step 0: octave-below square + triangle
    const reedState = createInitialState();
    reedState.voices.metronome = 0;
    reedState.voices.flute = 1;
    reedState.unlockedChairs = ['clarinet'];
    reedState.activeChairs = [];

    const beforeFluteOnly = createdOscillators.length;
    synth.triggerStep(0, 0, reedState);
    const fluteOnlyOscs = createdOscillators.slice(beforeFluteOnly);
    expect(fluteOnlyOscs).toHaveLength(2); // piano + flute
    const fluteFreq = fluteOnlyOscs[1].freq;

    reedState.activeChairs = ['clarinet'];
    expect(isChairEngaged(reedState, 'clarinet')).toBe(true);
    const beforeClarinet = createdOscillators.length;
    synth.triggerStep(0, 0, reedState);
    const clarinetAdded = createdOscillators.slice(beforeClarinet);
    expect(clarinetAdded).toHaveLength(4); // piano + flute + clarinet(square+triangle)
    expect(clarinetAdded[2].type).toBe('square');
    expect(clarinetAdded[2].freq).toBeCloseTo(fluteFreq / 2, 6);
    expect(clarinetAdded[3].type).toBe('triangle');
    expect(clarinetAdded[3].freq).toBeCloseTo(fluteFreq / 2, 6);

    // 3. Celesta Bell-Plate on Harp step 1: triangle fundamental + 2.756x sine overtone
    const celestaState = createInitialState();
    celestaState.voices.metronome = 0;
    celestaState.voices.harp = 1;
    celestaState.unlockedChairs = ['celesta'];
    celestaState.activeChairs = ['celesta'];
    expect(isChairEngaged(celestaState, 'celesta')).toBe(true);

    const beforeCelesta = createdOscillators.length;
    synth.triggerStep(1, 0, celestaState);
    const celestaAdded = createdOscillators.slice(beforeCelesta);
    expect(celestaAdded).toHaveLength(4); // piano + harp + celesta(2)
    const harpFreq = celestaAdded[1].freq;
    expect(celestaAdded[2].type).toBe('triangle');
    expect(celestaAdded[2].freq).toBeCloseTo(harpFreq, 6);
    expect(celestaAdded[3].type).toBe('sine');
    expect(celestaAdded[3].freq).toBeCloseTo(harpFreq * 2.756, 6);

    // 4. Zero oscillators when ALL voices including metronome are Lv === 0
    const standbyState = createInitialState();
    standbyState.voices.metronome = 0;
    standbyState.voices.cello = 0;
    standbyState.voices.flute = 0;
    standbyState.voices.harp = 0;
    standbyState.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
    standbyState.activeChairs = ['contrabass', 'clarinet', 'celesta'];
    expect(isChairEngaged(standbyState, 'contrabass')).toBe(false);
    expect(isChairEngaged(standbyState, 'clarinet')).toBe(false);
    expect(isChairEngaged(standbyState, 'celesta')).toBe(false);

    const beforeStandby = createdOscillators.length;
    for (let step = 0; step < 16; step++) {
      synth.triggerStep(step, 0, standbyState);
    }
    expect(createdOscillators).toHaveLength(beforeStandby);
  });

  it('evaluates isMotifEngaged and synthesizes all 4 Encore Motif layers plus playEtudeCadence', async () => {
    const { MockAudioContext, createdOscillators, createdFilters, createdPanners } =
      createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    const baseState = createInitialState();
    expect(isMotifEngaged(baseState, 'hemiola_spark')).toBe(false);
    baseState.activeMotif = 'hemiola_spark';
    expect(isMotifEngaged(baseState, 'hemiola_spark')).toBe(false);
    baseState.completedEtudes = ['chamber_balance'];
    expect(isMotifEngaged(baseState, 'hemiola_spark')).toBe(true);
    expect(isMotifEngaged(baseState, 'baroque_trill')).toBe(false);

    // 1. Hemiola Spark: steps 3, 9, 15 when activeVoiceCount >= 2
    const hemiolaState = createInitialState();
    hemiolaState.completedEtudes = ['chamber_balance'];
    hemiolaState.activeMotif = 'hemiola_spark';
    hemiolaState.voices.metronome = 1;
    hemiolaState.voices.cello = 0; // only 1 active voice -> piano only (1 osc), no hemiola
    const beforeSingleVoice = createdOscillators.length;
    synth.triggerStep(3, 0, hemiolaState);
    expect(createdOscillators).toHaveLength(beforeSingleVoice + 1);

    // Add violin (2 voices) -> piano(1) + hemiola(2) = 3 oscillators at step 3
    hemiolaState.voices.violin = 1;
    const beforeHemiolaStep3 = createdOscillators.length;
    synth.triggerStep(3, 0, hemiolaState);
    const hemiolaStep3Oscs = createdOscillators.slice(beforeHemiolaStep3);
    expect(hemiolaStep3Oscs).toHaveLength(3);
    expect(hemiolaStep3Oscs[1].type).toBe('triangle');
    expect(hemiolaStep3Oscs[2].type).toBe('sine');
    expect(hemiolaStep3Oscs[2].freq).toBeCloseTo(hemiolaStep3Oscs[1].freq * 2, 6);

    // Step 5 has piano only (1 osc); steps 9 and 15 emit piano(1) + hemiola(2) each
    const beforeHemiolaStep5 = createdOscillators.length;
    synth.triggerStep(5, 0, hemiolaState);
    expect(createdOscillators).toHaveLength(beforeHemiolaStep5 + 1);
    const beforeHemiola915 = createdOscillators.length;
    synth.triggerStep(9, 0, hemiolaState);
    synth.triggerStep(15, 0, hemiolaState);
    expect(createdOscillators).toHaveLength(beforeHemiola915 + 6);

    // 2. Stopped Horn Echo
    const hornEchoState = createInitialState();
    hornEchoState.hall = 'stone_vault';
    hornEchoState.completedEtudes = ['brass_discipline'];
    hornEchoState.activeMotif = 'stopped_horn_echo';
    hornEchoState.voices.metronome = 0;
    hornEchoState.voices.horn = 1;

    const oscBeforeHornEcho = createdOscillators.length;
    const filterBeforeHornEcho = createdFilters.length;
    const panBeforeHornEcho = createdPanners.length;
    synth.triggerStep(0, 0, hornEchoState);
    const hornEchoOscs = createdOscillators.slice(oscBeforeHornEcho);
    // piano(1) + horn(1) + muted echo(sawtooth + triangle) = 4
    expect(hornEchoOscs).toHaveLength(4);
    expect(hornEchoOscs[2].type).toBe('sawtooth');
    expect(hornEchoOscs[2].freq).toBeCloseTo(hornEchoOscs[1].freq, 6);
    expect(hornEchoOscs[3].type).toBe('triangle');
    expect(hornEchoOscs[3].freq).toBeCloseTo(hornEchoOscs[1].freq, 6);

    const hornEchoFilters = createdFilters.slice(filterBeforeHornEcho);
    expect(hornEchoFilters[2].Q.value).toBeCloseTo(2.6, 6);
    expect(hornEchoFilters[3].Q.value).toBeCloseTo(1.8, 6);

    const hornEchoPans = createdPanners.slice(panBeforeHornEcho);
    expect(hornEchoPans[2].pan.value).toBeCloseTo(-0.38, 6);
    expect(hornEchoPans[3].pan.value).toBeCloseTo(-0.38, 6);

    // Fallback distant call when horn === 0 and activeVoiceCount >= 2 on s=12, odd bar
    hornEchoState.voices.horn = 0;
    hornEchoState.voices.cello = 1;
    hornEchoState.voices.violin = 1;
    const beforeFallbackEven = createdOscillators.length;
    synth.triggerStep(12, 0, hornEchoState); // bar 0 (even) -> piano(1) + violin(1) = 2
    expect(createdOscillators).toHaveLength(beforeFallbackEven + 2);

    const beforeFallbackOdd = createdOscillators.length;
    synth.triggerStep(12, 1, hornEchoState); // bar 1 (odd) -> piano(1) + violin(1) + distant call(2) = 4
    const oddAdded = createdOscillators.slice(beforeFallbackOdd);
    expect(oddAdded).toHaveLength(4);
    expect(oddAdded[2].type).toBe('sawtooth');
    expect(oddAdded[3].type).toBe('triangle');

    // 3. Baroque Ornament: 3-note mordent on (s===12 && (bar===1 || bar===3)) || (s===6 && bar===3)
    const trillState = createInitialState();
    trillState.completedEtudes = ['allegro_precision'];
    trillState.activeMotif = 'baroque_trill';
    trillState.voices.metronome = 0;
    trillState.voices.cello = 1;
    trillState.voices.harp = 1;

    const beforeTrillBar0 = createdOscillators.length;
    synth.triggerStep(12, 0, trillState); // piano(1) only
    expect(createdOscillators).toHaveLength(beforeTrillBar0 + 1);

    const beforeTrillBar1 = createdOscillators.length;
    synth.triggerStep(12, 1, trillState); // piano(1) + trill(3)
    const trillOscs = createdOscillators.slice(beforeTrillBar1 + 1);
    expect(trillOscs).toHaveLength(3);
    expect(trillOscs[1].freq).toBeGreaterThan(trillOscs[0].freq);
    expect(trillOscs[2].freq).toBeCloseTo(trillOscs[0].freq, 6);

    const beforeTrillBar3Step6 = createdOscillators.length;
    synth.triggerStep(6, 3, trillState); // piano(1) + trill(3)
    expect(createdOscillators).toHaveLength(beforeTrillBar3Step6 + 4);

    // 4. Contrapuntal Inversion: descending mirror contour [7, 5, 4, 2] on steps 2, 6, 10, 14
    const mirrorState = createInitialState();
    mirrorState.hall = 'stone_vault';
    mirrorState.completedEtudes = ['symphonic_architecture'];
    mirrorState.activeMotif = 'contrapuntal_inversion';
    mirrorState.voices.metronome = 0;
    mirrorState.voices.cello = 1;
    mirrorState.voices.harp = 1;

    const mirrorFreqs: number[] = [];
    for (const step of [2, 6, 10, 14]) {
      const beforeMirror = createdOscillators.length;
      const panBeforeMirror = createdPanners.length;
      synth.triggerStep(step, 0, mirrorState);
      const added = createdOscillators.slice(beforeMirror + 1); // skip piano(1)
      expect(added).toHaveLength(2);
      expect(added[0].type).toBe('triangle');
      expect(added[1].type).toBe('sine');
      expect(added[1].freq).toBeCloseTo(added[0].freq, 6);
      const mirrorPans = createdPanners.slice(panBeforeMirror + 1);
      expect(mirrorPans[0].pan.value).toBeCloseTo(0.22, 6);
      mirrorFreqs.push(added[0].freq);
    }
    expect(mirrorFreqs[0]).toBeGreaterThan(mirrorFreqs[1]);
    expect(mirrorFreqs[1]).toBeGreaterThan(mirrorFreqs[2]);
    expect(mirrorFreqs[2]).toBeGreaterThan(mirrorFreqs[3]);

    // 5. playEtudeCadence: 3-note ascending chamber cadence [0, 4, 7] panned [-0.25, 0, 0.25]
    const beforeCadence = createdOscillators.length;
    const panBeforeCadence = createdPanners.length;
    synth.playEtudeCadence('c_major', 'stone_vault');
    const cadenceOscs = createdOscillators.slice(beforeCadence);
    expect(cadenceOscs).toHaveLength(3);
    expect(cadenceOscs[1].freq).toBeGreaterThan(cadenceOscs[0].freq);
    expect(cadenceOscs[2].freq).toBeGreaterThan(cadenceOscs[1].freq);
    const cadencePans = createdPanners.slice(panBeforeCadence).map((p) => p.pan.value);
    expect(cadencePans[0]).toBeCloseTo(-0.25, 6);
    expect(cadencePans[1]).toBeCloseTo(0, 6);
    expect(cadencePans[2]).toBeCloseTo(0.25, 6);
  });

  it('resolves getActiveArticulation and synthesizes Pizzicato sweeps and Con Sordino bandpass formants across forms', async () => {
    const state = createInitialState();
    expect(getActiveArticulation(state)).toBe('arco');
    state.articulation = 'pizzicato';
    expect(getActiveArticulation(state)).toBe('pizzicato');
    state.articulation = 'con_sordino';
    expect(getActiveArticulation(state)).toBe('con_sordino');
    // @ts-expect-error verifying runtime fallback for invalid articulation
    state.articulation = 'spiccato';
    expect(getActiveArticulation(state)).toBe('arco');

    const { MockAudioContext, createdOscillators, createdOscNodes, createdFilters } =
      createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // 1. Pizzicato fallback: Cello/Contrabass & Violin emit pitch + filter exponentialRamps
    const pizzState = createInitialState();
    pizzState.articulation = 'pizzicato';
    pizzState.voices = {
      metronome: 0,
      cello: 1,
      violin: 1,
      flute: 1,
      horn: 1,
      harp: 1,
    };
    pizzState.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
    pizzState.activeChairs = ['contrabass', 'clarinet', 'celesta'];

    const oscBeforePizz = createdOscNodes.length;
    const filtersBeforePizz = createdFilters.length;
    synth.triggerStep(0, 0, pizzState); // Piano(1), Cello(2)+Contrabass(2), Violin(1), Flute(1)+Clarinet(2), Horn(1)
    const pizzOscNodes = createdOscNodes.slice(oscBeforePizz);
    const pizzFilters = createdFilters.slice(filtersBeforePizz);

    // Indices 1..5 are Cello(2)+Contrabass(2)+Violin(1) -> all 5 have pitch drop ramps
    expect(pizzOscNodes.length).toBeGreaterThanOrEqual(9);
    for (let i = 1; i <= 5; i++) {
      const osc = pizzOscNodes[i];
      expect(osc.frequency.setValueAtTime).toHaveBeenCalledTimes(1);
      expect(osc.frequency.exponentialRampToValueAtTime).toHaveBeenCalledTimes(1);
      const [startFreq] = osc.frequency.setValueAtTime.mock.calls[0] as [number, number];
      const [targetFreq, endAt] = osc.frequency.exponentialRampToValueAtTime.mock.calls[0] as [
        number,
        number,
      ];
      expect(startFreq).toBeGreaterThan(targetFreq);
      expect(targetFreq).toBeGreaterThan(20);
      expect(Number.isFinite(targetFreq)).toBe(true);
      expect(endAt).toBeGreaterThan(1.0);
    }

    // All pizzicato orchestral voice filters (indices 1..) sweep downward cleanly
    for (const filter of pizzFilters.slice(1)) {
      expect(filter.type).toBe('lowpass');
      expect(filter.frequency.exponentialRampToValueAtTime).toHaveBeenCalledTimes(1);
      const [startCutoff] = filter.frequency.setValueAtTime.mock.calls[0] as [number, number];
      const [endCutoff, cutoffEndAt] = filter.frequency.exponentialRampToValueAtTime.mock
        .calls[0] as [number, number];
      expect(startCutoff).toBeGreaterThan(endCutoff);
      expect(endCutoff).toBeGreaterThan(0);
      expect(Number.isFinite(endCutoff)).toBe(true);
      expect(cutoffEndAt).toBeGreaterThan(1.0);
    }

    // Harp + Celesta step 1 in Pizzicato also sweeps downward cleanly (skip index 0 piano)
    const filtersBeforeHarp = createdFilters.length;
    synth.triggerStep(1, 0, pizzState);
    const harpPizzFilters = createdFilters.slice(filtersBeforeHarp + 1);
    expect(harpPizzFilters).toHaveLength(3);
    for (const filter of harpPizzFilters) {
      expect(filter.frequency.exponentialRampToValueAtTime).toHaveBeenCalledTimes(1);
    }

    // 2. Con Sordino: Cello & Violin emit 'bandpass' wooden bridge-mute formant layers
    const sordState = createInitialState();
    sordState.articulation = 'con_sordino';
    sordState.voices = {
      metronome: 0,
      cello: 1,
      violin: 1,
      flute: 1,
      horn: 1,
      harp: 1,
    };
    sordState.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
    sordState.activeChairs = ['contrabass', 'clarinet', 'celesta'];

    const filtersBeforeSord = createdFilters.length;
    const oscsBeforeSord = createdOscillators.length;
    synth.triggerStep(0, 0, sordState);
    const sordFilters = createdFilters.slice(filtersBeforeSord);
    const sordOscs = createdOscillators.slice(oscsBeforeSord);
    const bandpassFilters = sordFilters.filter((f) => f.type === 'bandpass');
    expect(bandpassFilters).toHaveLength(2);
    expect(bandpassFilters[0].Q.value).toBeCloseTo(2.4, 6);
    expect(bandpassFilters[1].Q.value).toBeCloseTo(2.6, 6);
    expect(sordOscs.length).toBeGreaterThanOrEqual(11);

    // 3. All musical forms x articulations trigger cleanly without throwing
    for (const form of FORM_ORDER) {
      for (const articulation of ['arco', 'pizzicato', 'con_sordino'] as const) {
        const combo = createInitialState();
        combo.form = form;
        combo.articulation = articulation;
        combo.voices = {
          metronome: 1,
          cello: 1,
          violin: 1,
          flute: 1,
          horn: 1,
          harp: 1,
        };
        for (let step = 0; step < 16; step++) {
          expect(() => synth.triggerStep(step, 1, combo)).not.toThrow();
        }
      }
    }
  });

  it('degrades gracefully on minimal AudioParams without exponentialRampToValueAtTime', async () => {
    class MinimalParam {
      value = 0;
      setValueAtTime = vi.fn((val: number) => {
        this.value = val;
      });
      setTargetAtTime = vi.fn((val: number) => {
        this.value = val;
      });
      linearRampToValueAtTime = vi.fn((val: number) => {
        this.value = val;
      });
    }

    class MinimalNode {
      connect = vi.fn();
      disconnect = vi.fn();
    }

    class MinimalGain extends MinimalNode {
      gain = new MinimalParam();
    }

    class MinimalFilter extends MinimalNode {
      type: BiquadFilterType = 'lowpass';
      frequency = new MinimalParam();
      Q = new MinimalParam();
    }

    class MinimalCompressor extends MinimalNode {
      threshold = new MinimalParam();
      knee = new MinimalParam();
      ratio = new MinimalParam();
      attack = new MinimalParam();
      release = new MinimalParam();
    }

    class MinimalOsc extends MinimalNode {
      type: OscillatorType = 'sine';
      frequency = new MinimalParam();
      onended: (() => void) | null = null;
      start = vi.fn();
      stop = vi.fn(() => {
        this.onended?.();
      });
    }

    class MinimalAudioContext {
      state: AudioContextState = 'running';
      currentTime = 2.0;
      destination = new MinimalNode();
      createGain = vi.fn(() => new MinimalGain());
      createBiquadFilter = vi.fn(() => new MinimalFilter());
      createDynamicsCompressor = vi.fn(() => new MinimalCompressor());
      createOscillator = vi.fn(() => new MinimalOsc());
      resume = vi.fn(async () => {
        this.state = 'running';
      });
      suspend = vi.fn(async () => {
        this.state = 'suspended';
      });
    }

    vi.stubGlobal('window', { AudioContext: MinimalAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    const state = createInitialState();
    state.voices = { metronome: 1, cello: 1, violin: 1, flute: 1, horn: 1, harp: 1 };
    state.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
    state.activeChairs = ['contrabass', 'clarinet', 'celesta'];

    for (const articulation of ['pizzicato', 'con_sordino'] as const) {
      state.articulation = articulation;
      expect(() => synth.triggerStep(0, 0, state)).not.toThrow();
      expect(() => synth.triggerStep(1, 0, state)).not.toThrow();
    }
  });

  it('synthesizes all 8 iconic classical masterpieces across 16 bars with authentic meters, Chamber Piano from minute 1, distinct fingerprints, and zero leaked nodes', async () => {
    const {
      MockAudioContext,
      createdOscillators,
      createdOscNodes,
      createdGains,
      createdFilters,
      createdPanners,
    } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // Verify authentic classical titles, 16-step 4/4 on Bach & Pachelbel, 12-step on the 6 triple/compound classics
    expect(PIECES.morning_prelude.title).toBe('Prelude in C Major');
    expect(PIECES.gymnopedie_drift.title).toBe('Gymnopédie No. 1');
    expect(PIECES.nocturne_velvet.title).toBe('Nocturne, Op. 9 No. 2');
    expect(PIECES.brandenburg_dialogue.title).toBe('Canon in D');
    expect(PIECES.valse_triste.title).toBe('Swan Lake Waltz');
    expect(PIECES.glassworks_pulse.title).toBe('Moonlight Sonata, Mvt. I');
    expect(PIECES.pastoral_horizon.title).toBe('Morning Mood');
    expect(PIECES.midnight_fantasia.title).toBe('Clair de Lune');

    const pieces16 = new Set(['morning_prelude', 'brandenburg_dialogue']);
    for (const pieceId of PIECE_ORDER) {
      const expectedSteps = pieces16.has(pieceId) ? 16 : 12;
      expect(getPieceStepCount(pieceId)).toBe(expectedSteps);
      const sectionLabels = new Set([
        getPieceSectionLabel(pieceId, 0),
        getPieceSectionLabel(pieceId, 4),
        getPieceSectionLabel(pieceId, 8),
        getPieceSectionLabel(pieceId, 12),
      ]);
      expect(sectionLabels.size).toBe(4);
    }

    const baseBusGains = createdGains.length;
    const baseBusFilters = createdFilters.length;
    const baseBusPanners = createdPanners.length;

    // 1. Minute-1 Chamber Piano only (metronome muted, zero orchestral voices hired) -> 8 distinct iconic pieces!
    const pianoOnlyFingerprints = new Map<string, string>();
    for (const pieceId of PIECE_ORDER) {
      const starterState = createInitialState();
      starterState.unlockedPieces = [...PIECE_ORDER];
      starterState.piece = pieceId;
      starterState.metronomeClickMuted = true;
      const stepsPerBar = getPieceStepCount(pieceId);
      const events: string[] = [];
      for (let m = 0; m < 16; m++) {
        for (let s = 0; s < stepsPerBar; s++) {
          const ev = getPiecePianoEvent(pieceId, m, s);
          if (ev) {
            expect(ev.midi).toBeGreaterThanOrEqual(28);
            expect(ev.midi).toBeLessThanOrEqual(96);
          }
          const before = createdOscillators.length;
          synth.triggerStep(s, m, starterState);
          const emitted = createdOscillators.slice(before);
          if (emitted.length > 0) {
            events.push(`${m}:${s}:${emitted.map((o) => Math.round(o.freq)).join(',')}`);
          }
        }
      }
      expect(events.length).toBeGreaterThan(25);
      pianoOnlyFingerprints.set(pieceId, events.join('|'));
    }
    expect(new Set(pianoOnlyFingerprints.values()).size).toBe(PIECE_ORDER.length);

    // 2. Full orchestra across all 8 pieces x 16 bars -> 8 distinct orchestral fingerprints + valid step bounds
    const fullFingerprints = new Map<string, string>();
    for (const pieceId of PIECE_ORDER) {
      const state = createInitialState();
      state.unlockedPieces = [...PIECE_ORDER];
      state.piece = pieceId;
      state.voices = {
        metronome: 1,
        cello: 1,
        violin: 1,
        flute: 1,
        horn: 1,
        harp: 1,
      };
      state.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
      state.activeChairs = ['contrabass', 'clarinet', 'celesta'];

      const stepsPerBar = getPieceStepCount(pieceId);
      const pieceEvents: string[] = [];

      for (let measure = 0; measure < 16; measure++) {
        for (const v of ['metronome', 'cello', 'violin', 'flute', 'horn', 'harp'] as const) {
          for (const s of getPieceVoiceSteps(pieceId, 'strophic', v, measure)) {
            expect(s).toBeGreaterThanOrEqual(0);
            expect(s).toBeLessThan(stepsPerBar);
          }
        }
        for (let step = 0; step < stepsPerBar; step++) {
          const before = createdOscillators.length;
          expect(() => synth.triggerStep(step, measure, state)).not.toThrow();
          const emitted = createdOscillators.slice(before);
          for (const osc of emitted) {
            expect(Number.isFinite(osc.freq)).toBe(true);
            expect(osc.freq).toBeGreaterThan(20);
            expect(osc.started).toBe(true);
            expect(osc.stopped).toBe(true);
          }
          if (emitted.length > 0) {
            pieceEvents.push(
              `${measure}:${step}:${emitted.map((o) => Math.round(o.freq)).join(',')}`
            );
          }
        }
      }

      expect(pieceEvents.length).toBeGreaterThan(30);
      fullFingerprints.set(pieceId, pieceEvents.join('|'));
    }

    expect(new Set(fullFingerprints.values()).size).toBe(PIECE_ORDER.length);

    // Zero leaked audio nodes
    for (const osc of createdOscNodes) {
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of createdGains.slice(baseBusGains)) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const f of createdFilters.slice(baseBusFilters)) {
      expect(f.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const p of createdPanners.slice(baseBusPanners)) {
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('silences woodblock click when metronomeClickMuted is true while keeping Chamber Piano & strings active', async () => {
    const { MockAudioContext, createdOscillators, createdGains } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // 1. Solo Metronome (unmuted) emits Chamber Piano (index 0) + full downbeat click (index 1)
    const soloMetro = createInitialState();
    const gainsBeforeSolo = createdGains.length;
    synth.triggerStep(0, 0, soloMetro);
    expect(createdOscillators).toHaveLength(2); // piano + metronome click
    const soloMetroGain = createdGains[gainsBeforeSolo + 1].gain.linearRampToValueAtTime.mock.calls[0][0];

    // 2. With Cello active (unmuted), Metronome click is automatically softened (0.35x)
    const ensembleMetro = createInitialState();
    ensembleMetro.voices.cello = 1;
    const gainsBeforeSoft = createdGains.length;
    const oscsBeforeSoft = createdOscillators.length;
    synth.triggerStep(0, 0, ensembleMetro);
    // 1 piano + 1 metronome + 2 cello oscillators = 4
    expect(createdOscillators.length - oscsBeforeSoft).toBe(4);
    const softenedMetroGain =
      createdGains[gainsBeforeSoft + 1].gain.linearRampToValueAtTime.mock.calls[0][0];
    expect(softenedMetroGain).toBeCloseTo(soloMetroGain * 0.35, 6);

    // 3. When metronomeClickMuted is true, woodblock click is completely silenced (Chamber Piano still plays!)
    const mutedMetro = createInitialState();
    mutedMetro.metronomeClickMuted = true;
    const oscsBeforeMuted = createdOscillators.length;
    synth.triggerStep(0, 0, mutedMetro);
    expect(createdOscillators.length - oscsBeforeMuted).toBe(1); // piano only, 0 metronome

    // Melodic voices still play normally while metronomeClickMuted is true
    mutedMetro.voices.cello = 1;
    const beforeCelloMuted = createdOscillators.length;
    synth.triggerStep(0, 0, mutedMetro);
    expect(createdOscillators.length - beforeCelloMuted).toBe(3); // piano(1) + cello(2), 0 metronome
  });
});

describe('Dual-Palette Routing (Acoustic Sampled vs Physical-Modeling Synth)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('skips MP3 sample fetching when enabled in synth palette and lazily loads only when switched to acoustic', async () => {
    const manifest = buildTestManifest();
    const fetchMock = stubSampleFetch(manifest);
    const { MockAudioContext } = createMockAudioContext({
      includeSpatial: true,
      includeSampler: true,
    });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const sampler = createOrchestraSampler({ baseUrl: './samples' });
    const synth = createOrchestraSynth({ sampler });

    // Synth-only user: enabling & resuming audio in 'synth' palette never fetches MP3s
    synth.setPalette('synth');
    await synth.setEnabled(true);
    await synth.suspend();
    await synth.resume();

    const state = createInitialState();
    state.soundPalette = 'synth';
    state.voices.cello = 1;
    synth.triggerStep(0, 0, state);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(synth.getSampleStatus()).toBe('idle');

    // Switching to 'acoustic' while enabled immediately kicks off lazy sample loading
    synth.setPalette('acoustic');
    await vi.waitFor(() => {
      expect(synth.getSampleStatus()).toBe('ready');
    });
    expect(fetchMock).toHaveBeenCalled();
  });

  it('switches cleanly between Acoustic samples and Physical-Modeling Synth without playing samples in Synth mode or leaking nodes', async () => {
    const manifest = buildTestManifest();
    stubSampleFetch(manifest);
    const {
      MockAudioContext,
      createdOscillators,
      createdOscNodes,
      createdBufferSources,
      createdGains,
      createdFilters,
      createdPanners,
    } = createMockAudioContext({ includeSpatial: true, includeSampler: true });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const sampler = createOrchestraSampler({ baseUrl: './samples' });
    const getZoneSpy = vi.spyOn(sampler, 'getZone');
    const synth = createOrchestraSynth({ sampler });

    await synth.setEnabled(true, 'acoustic');
    await vi.waitFor(() => {
      expect(synth.getSampleStatus()).toBe('ready');
    });

    const baseBusGains = createdGains.length;
    const baseBusFilters = createdFilters.length;
    const baseBusPanners = createdPanners.length;

    const state = createInitialState();
    state.hall = 'stone_vault';
    state.voices = {
      metronome: 1,
      cello: 1,
      violin: 1,
      flute: 1,
      horn: 1,
      harp: 1,
    };
    state.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
    state.activeChairs = ['contrabass', 'clarinet', 'celesta'];

    // 1. Acoustic mode uses loaded AudioBufferSourceNode MP3 samples and zero oscillators
    state.soundPalette = 'acoustic';
    synth.triggerStep(0, 0, state);
    expect(createdOscillators).toHaveLength(0);
    expect(createdBufferSources).toHaveLength(9);
    for (const src of createdBufferSources) {
      expect((src.buffer as unknown as { __tag?: string }).__tag).toMatch(/\.mp3$/);
    }

    // 2. Switch to Synth mode even while samples are loaded: MUST bypass sampler completely!
    getZoneSpy.mockClear();
    const buffersBeforeSynth = createdBufferSources.length;
    const oscsBeforeSynth = createdOscillators.length;
    const filtersBeforeSynth = createdFilters.length;

    state.soundPalette = 'synth';
    synth.triggerStep(0, 0, state);

    // Zero calls to sampler.getZone — zero MP3 samples played!
    expect(getZoneSpy).not.toHaveBeenCalled();

    // Only 1 BufferSource created in synth mode: Concert Flute's procedural 0.15s white-noise breath chiff!
    const synthBuffers = createdBufferSources.slice(buffersBeforeSynth);
    expect(synthBuffers).toHaveLength(1);
    expect((synthBuffers[0].buffer as unknown as { __tag?: string }).__tag).toBeUndefined();
    expect((synthBuffers[0].buffer as unknown as { __isBreathNoise?: boolean }).__isBreathNoise).toBe(
      true
    );
    expect(synthBuffers[0].buffer!.length).toBe(Math.floor(44100 * 0.15));

    // Verify physical-modeling topologies are active:
    const synthOscs = createdOscillators.slice(oscsBeforeSynth);
    const synthFilters = createdFilters.slice(filtersBeforeSynth);

    // - Vibrato LFOs: 5.4 Hz for Cello & Violin + 5.0 Hz for Concert Flute
    const lfo54 = synthOscs.filter((o) => Math.abs(o.freq - 5.4) < 1e-6);
    const lfo50 = synthOscs.filter((o) => Math.abs(o.freq - 5.0) < 1e-6);
    expect(lfo54).toHaveLength(2);
    expect(lfo50).toHaveLength(1);

    // - Wooden body peaking filters (440 Hz Cello, 950 Hz Violin) + Flute breath bandpass (Q=4.2)
    const peakingFilters = synthFilters.filter((f) => f.type === 'peaking');
    expect(peakingFilters).toHaveLength(2);
    expect(peakingFilters.map((f) => f.frequency.value)).toEqual([440, 950]);

    const breathBandpass = synthFilters.filter(
      (f) => f.type === 'bandpass' && Math.abs(f.Q.value - 4.2) < 1e-6
    );
    expect(breathBandpass).toHaveLength(1);

    // - French Horn 1:1 FM brass swell (2 identical-freq sine oscs: carrier + modulator)
    const hornMidi = 55; // Bach Prelude G3 horn
    const hornFreq = 440 * Math.pow(2, (hornMidi - 69) / 12);
    const hornSines = synthOscs.filter(
      (o) => o.type === 'sine' && Math.abs(o.freq - hornFreq) < 0.05
    );
    expect(hornSines.length).toBeGreaterThanOrEqual(2);

    // - Step 1 in Synth mode triggers Chamber Piano (4 oscs: 2 detuned triangles + 2nd/3rd harmonics)
    //   + Orchestral Harp (2 oscs: triangle + 2x sine shimmer) + Celesta (2 oscs)
    const oscsBeforeHarpStep = createdOscillators.length;
    synth.triggerStep(1, 0, state);
    const harpStepOscs = createdOscillators.slice(oscsBeforeHarpStep);
    expect(harpStepOscs).toHaveLength(8);
    expect(getZoneSpy).not.toHaveBeenCalled();

    // - Pizzicato & Con Sordino articulations in Synth mode
    state.articulation = 'pizzicato';
    synth.triggerStep(0, 0, state);
    state.articulation = 'con_sordino';
    const filtersBeforeSynthSord = createdFilters.length;
    synth.triggerStep(0, 0, state);
    const synthSordBandpass = createdFilters
      .slice(filtersBeforeSynthSord)
      .filter((f) => f.type === 'bandpass' && (Math.abs(f.Q.value - 2.4) < 1e-6 || Math.abs(f.Q.value - 2.6) < 1e-6));
    expect(synthSordBandpass).toHaveLength(2);

    // - Premiere chord & Etude cadence in Synth mode bypass sampler
    const buffersBeforeChords = createdBufferSources.length;
    synth.playPremiereChord('c_major', 'stone_vault');
    synth.playEtudeCadence('c_major', 'stone_vault');
    expect(createdBufferSources.length).toBe(buffersBeforeChords);
    expect(getZoneSpy).not.toHaveBeenCalled();

    // 3. Switch back to Acoustic mode -> resumes real sampled AudioBufferSourceNodes immediately!
    state.soundPalette = 'acoustic';
    state.articulation = 'arco';
    const buffersBeforeBack = createdBufferSources.length;
    const oscsBeforeBack = createdOscillators.length;
    synth.triggerStep(0, 0, state);
    expect(createdOscillators.length).toBe(oscsBeforeBack);
    expect(createdBufferSources.length - buffersBeforeBack).toBe(9);
    expect(getZoneSpy).toHaveBeenCalled();

    // 4. Zero leaked audio nodes across BOTH palettes
    for (const osc of createdOscNodes) {
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const rec of createdBufferSources) {
      expect(rec.started).toBe(true);
      expect(rec.stopped).toBe(true);
      expect(rec.node.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of createdGains.slice(baseBusGains)) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const f of createdFilters.slice(baseBusFilters)) {
      expect(f.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const p of createdPanners.slice(baseBusPanners)) {
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('plays all 8 classical masterpieces cleanly across 16 bars in BOTH Acoustic (sampled) and Synth (physical) palettes with 0 errors and 0 leaked nodes', async () => {
    const manifest = buildTestManifest();
    stubSampleFetch(manifest);
    const {
      MockAudioContext,
      createdOscillators,
      createdOscNodes,
      createdBufferSources,
      createdGains,
      createdFilters,
      createdPanners,
    } = createMockAudioContext({ includeSpatial: true, includeSampler: true });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const sampler = createOrchestraSampler({ baseUrl: './samples' });
    const synth = createOrchestraSynth({ sampler });
    await synth.setEnabled(true, 'acoustic');
    await vi.waitFor(() => {
      expect(synth.getSampleStatus()).toBe('ready');
    });

    const baseBusGains = createdGains.length;
    const baseBusFilters = createdFilters.length;
    const baseBusPanners = createdPanners.length;

    for (const palette of ['acoustic', 'synth'] as const) {
      const fingerprints = new Map<string, string>();
      for (const pieceId of PIECE_ORDER) {
        const state = createInitialState();
        state.soundPalette = palette;
        state.unlockedPieces = [...PIECE_ORDER];
        state.piece = pieceId;
        state.voices = {
          metronome: 1,
          cello: 1,
          violin: 1,
          flute: 1,
          horn: 1,
          harp: 1,
        };
        state.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
        state.activeChairs = ['contrabass', 'clarinet', 'celesta'];

        const stepsPerBar = getPieceStepCount(pieceId);
        const events: string[] = [];

        for (let m = 0; m < 16; m++) {
          for (let s = 0; s < stepsPerBar; s++) {
            const oscBefore = createdOscillators.length;
            const bufBefore = createdBufferSources.length;
            expect(() => synth.triggerStep(s, m, state)).not.toThrow();

            if (palette === 'acoustic') {
              expect(createdOscillators.length).toBe(oscBefore);
              const addedBufs = createdBufferSources.slice(bufBefore);
              if (addedBufs.length > 0) {
                for (const b of addedBufs) {
                  expect(Number.isFinite(b.playbackRate)).toBe(true);
                  expect(b.playbackRate).toBeGreaterThanOrEqual(0.125);
                  expect(b.playbackRate).toBeLessThanOrEqual(4.0);
                }
                events.push(
                  `${m}:${s}:${addedBufs.map((b) => `${(b.buffer as unknown as { __tag: string }).__tag}@${b.playbackRate.toFixed(2)}`).join(',')}`
                );
              }
            } else {
              const addedOscs = createdOscillators.slice(oscBefore);
              const addedBufs = createdBufferSources.slice(bufBefore);
              for (const b of addedBufs) {
                // Only procedural breath-noise buffers allowed in synth mode (never MP3 samples)
                expect((b.buffer as unknown as { __tag?: string }).__tag).toBeUndefined();
              }
              if (addedOscs.length > 0) {
                for (const o of addedOscs) {
                  expect(Number.isFinite(o.freq)).toBe(true);
                  expect(o.freq).toBeGreaterThan(0);
                }
                events.push(`${m}:${s}:${addedOscs.map((o) => Math.round(o.freq)).join(',')}`);
              }
            }
          }
        }

        expect(events.length).toBeGreaterThan(30);
        fingerprints.set(pieceId, events.join('|'));
      }
      expect(new Set(fingerprints.values()).size).toBe(PIECE_ORDER.length);
    }

    // Zero leaked nodes across the entire 8 pieces x 16 bars x 2 palettes run
    for (const osc of createdOscNodes) {
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const rec of createdBufferSources) {
      expect(rec.node.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of createdGains.slice(baseBusGains)) {
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const f of createdFilters.slice(baseBusFilters)) {
      expect(f.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const p of createdPanners.slice(baseBusPanners)) {
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('guards all physicalVoices helpers against NaN, Infinity, and non-positive AudioParam values and keeps FM bloom times strictly ordered', async () => {
    const {
      MockAudioContext,
      createdOscNodes,
      createdBufferSources,
      createdGains,
      createdFilters,
      createdPanners,
    } = createMockAudioContext({ includeSpatial: true, includeSampler: true });

    const ctx = new MockAudioContext();
    await ctx.resume();
    const audioCtx = ctx as unknown as AudioContext;
    const dryBus = audioCtx.createGain();
    const reverbSend = audioCtx.createGain();
    const breathNoiseBuffer = createBreathNoiseBuffer(audioCtx);
    const target = {
      ctx: audioCtx,
      dryBus,
      reverbSend,
      stereoWidth: Number.NaN,
      breathNoiseBuffer,
    };

    const baseGains = createdGains.length;
    const baseFilters = createdFilters.length;
    const basePanners = createdPanners.length;

    // 1. All 6 helpers called with pathological NaN / Infinity / <= 0 inputs
    expect(() =>
      playPhysicalTone(target, {
        freq: 440,
        type: 'triangle',
        gain: Number.NaN,
        attackSec: -5,
        decaySec: Number.POSITIVE_INFINITY,
        cutoffHz: Number.NaN,
        cutoffEndHz: -10,
        q: Number.POSITIVE_INFINITY,
        pan: Number.NaN,
        startOffsetSec: Number.NEGATIVE_INFINITY,
        pitchStartRatio: 1.05,
        pitchDropSec: Number.NaN,
      })
    ).not.toThrow();

    expect(() =>
      playPhysicalPiano(target, {
        freq: 261.63,
        gain: Number.NEGATIVE_INFINITY,
        decaySec: Number.NaN,
        cutoffMult: Number.POSITIVE_INFINITY,
        pan: Number.NaN,
        startOffsetSec: Number.NaN,
      })
    ).not.toThrow();

    for (const articulation of ['arco', 'pizzicato', 'con_sordino'] as const) {
      expect(() =>
        playPhysicalBowedString(target, {
          instrument: 'cello',
          freq: 130.81,
          gain: Number.NaN,
          attackSec: Number.NEGATIVE_INFINITY,
          decaySec: 0,
          cutoffHz: Number.NaN,
          pan: Number.POSITIVE_INFINITY,
          articulation,
        })
      ).not.toThrow();
    }

    expect(() =>
      playPhysicalFlute(target, {
        freq: 523.25,
        gain: -1,
        attackSec: Number.NaN,
        decaySec: Number.POSITIVE_INFINITY,
        cutoffHz: -500,
        cutoffEndHz: 0,
        pan: Number.NaN,
        articulation: 'arco',
      })
    ).not.toThrow();

    // French Horn with huge attack & tiny decay to verify bloomAt < endAt ordering and Q clamping
    const gainsBeforeHorn = createdGains.length;
    const filtersBeforeHorn = createdFilters.length;
    expect(() =>
      playPhysicalFrenchHorn(target, {
        freq: 220,
        gain: Number.NaN,
        attackSec: 2.5,
        decaySec: 0.08,
        cutoffHz: Number.NaN,
        cutoffEndHz: Number.NEGATIVE_INFINITY,
        q: Number.POSITIVE_INFINITY,
        pan: Number.NaN,
        articulation: 'arco',
      })
    ).not.toThrow();

    const hornFilter = createdFilters[filtersBeforeHorn];
    expect(hornFilter.Q.value).toBeGreaterThanOrEqual(0.5);
    expect(hornFilter.Q.value).toBeLessThanOrEqual(6.0);

    const hornModGain = createdGains[gainsBeforeHorn];
    const [[, modStartTime]] = hornModGain.gain.setValueAtTime.mock.calls as Array<[number, number]>;
    const [[, bloomTime]] = hornModGain.gain.linearRampToValueAtTime.mock.calls as Array<
      [number, number]
    >;
    const [[, tailTime]] = hornModGain.gain.exponentialRampToValueAtTime.mock.calls as Array<
      [number, number]
    >;
    expect(bloomTime).toBeGreaterThan(modStartTime);
    expect(bloomTime).toBeLessThan(tailTime);

    expect(() =>
      playPhysicalHarp(target, {
        freq: 392,
        gain: 0,
        decaySec: Number.NaN,
        cutoffMult: Number.NaN,
        pan: Number.NEGATIVE_INFINITY,
        articulation: 'arco',
      })
    ).not.toThrow();

    // Verify ZERO NaN/Infinity reached ANY AudioParam, and ZERO <= 0 reached exponentialRampToValueAtTime
    const checkParam = (
      param: {
        setValueAtTime: ReturnType<typeof vi.fn>;
        linearRampToValueAtTime: ReturnType<typeof vi.fn>;
        exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
      },
      allowNonPositive = true
    ) => {
      for (const [val, time] of param.setValueAtTime.mock.calls as Array<[number, number]>) {
        expect(Number.isFinite(val)).toBe(true);
        expect(Number.isFinite(time)).toBe(true);
        if (!allowNonPositive) expect(val).toBeGreaterThan(0);
      }
      for (const [val, time] of param.linearRampToValueAtTime.mock.calls as Array<
        [number, number]
      >) {
        expect(Number.isFinite(val)).toBe(true);
        expect(Number.isFinite(time)).toBe(true);
      }
      for (const [val, time] of param.exponentialRampToValueAtTime.mock.calls as Array<
        [number, number]
      >) {
        expect(Number.isFinite(val)).toBe(true);
        expect(Number.isFinite(time)).toBe(true);
        expect(val).toBeGreaterThan(0);
      }
    };

    for (const osc of createdOscNodes) {
      checkParam(osc.frequency, false);
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const g of createdGains.slice(baseGains)) {
      checkParam(g.gain);
      expect(g.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const f of createdFilters.slice(baseFilters)) {
      checkParam(f.frequency, false);
      checkParam(f.Q, false);
      checkParam(f.gain);
      expect(f.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const p of createdPanners.slice(basePanners)) {
      checkParam(p.pan);
      expect(p.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const src of createdBufferSources) {
      expect(src.node.disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('does not fetch acoustic MP3 samples when muting & resetting from active synth mode', async () => {
    const manifest = buildTestManifest();
    const fetchMock = stubSampleFetch(manifest);
    const { MockAudioContext } = createMockAudioContext({
      includeSpatial: true,
      includeSampler: true,
    });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const sampler = createOrchestraSampler({ baseUrl: './samples' });
    const synth = createOrchestraSynth({ sampler });

    // Start in active synth mode
    synth.setPalette('synth');
    await synth.setEnabled(true, 'synth');
    expect(fetchMock).not.toHaveBeenCalled();

    // Reset sequence: mute with fresh acoustic palette first, then sync palette
    await synth.setEnabled(false, 'acoustic');
    synth.setPalette('acoustic');
    expect(synth.isEnabled()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(synth.getSampleStatus()).toBe('idle');
  });
});
