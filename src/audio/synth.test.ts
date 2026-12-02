import { afterEach, describe, expect, it, vi } from 'vitest';
import { FORM_ORDER, HALLS, PIECES, PIECE_ORDER } from '../engine/data';
import { createInitialState } from '../engine/sim';
import {
  getPiecePianoEvent,
  getPieceSectionLabel,
  getPieceStepCount,
  getPieceTonicMidi,
  getPieceVoiceEvent,
  getPieceVoiceSteps,
} from './repertoire';
import {
  createOrchestraSynth,
  getActiveArticulation,
  isChairEngaged,
  isMotifEngaged,
} from './synth';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createMockAudioContext(options: { includeSpatial?: boolean; includeBuffers?: boolean } = {}) {
  const includeSpatial = options.includeSpatial ?? true;
  const includeBuffers = options.includeBuffers ?? true;

  const createdOscillators: Array<{
    type: OscillatorType;
    freq: number;
    started: boolean;
    stopped: boolean;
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

  class MockAudioBuffer {
    private data: Float32Array;
    length: number;
    sampleRate: number;
    numberOfChannels: number;
    constructor(channels: number, length: number, sampleRate: number) {
      this.numberOfChannels = channels;
      this.length = length;
      this.sampleRate = sampleRate;
      this.data = new Float32Array(length);
    }
    getChannelData = vi.fn(() => this.data);
  }

  const createdGains: MockGainNode[] = [];
  const createdFilters: MockFilterNode[] = [];
  const createdPanners: MockStereoPannerNode[] = [];
  const createdDelays: MockDelayNode[] = [];
  const createdOscNodes: MockOscillatorNode[] = [];
  const createdBufferSources: MockBufferSourceNode[] = [];

  class MockBufferSourceNode extends MockNode {
    buffer: MockAudioBuffer | null = null;
    onended: (() => void) | null = null;
    started = false;
    stopped = false;
    constructor() {
      super();
      createdBufferSources.push(this);
    }
    start = vi.fn(() => {
      this.started = true;
    });
    stop = vi.fn(() => {
      this.stopped = true;
      this.onended?.();
    });
  }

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
    createStereoPanner?: () => MockStereoPannerNode;
    createDelay?: (maxDelayTime?: number) => MockDelayNode;
    createBuffer?: (channels: number, length: number, sr: number) => MockAudioBuffer;
    createBufferSource?: () => MockBufferSourceNode;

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
      if (includeBuffers) {
        this.createBuffer = vi.fn(
          (channels: number, length: number, sr: number) =>
            new MockAudioBuffer(channels, length, sr)
        );
        this.createBufferSource = vi.fn(() => new MockBufferSourceNode());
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
    createdGains,
    createdFilters,
    createdPanners,
    createdDelays,
    createdBufferSources,
  };
}

describe('Orchestra Synthesizer (Physical-Modeling Zero-Asset Engine)', () => {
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

  it('plays Chamber Piano accompaniment even with only Metronome hired and supports full orchestra, premiere chord & suspend/resume', async () => {
    const { MockAudioContext, createdOscillators, createdFilters, createdBufferSources } =
      createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    const state = createInitialState();

    // Muted initially: triggerStep emits nothing
    synth.triggerStep(0, 0, state);
    expect(createdOscillators).toHaveLength(0);

    // Enable on user interaction
    await synth.setEnabled(true);
    expect(synth.isEnabled()).toBe(true);

    // Minute 1: ONLY Metronome Lv.1 active -> Chamber Piano (4 osc: 2 detuned triangles + 2nd/3rd harm) + Metronome (1 osc)
    const filtersBeforePiano = createdFilters.length;
    synth.triggerStep(0, 0, state);
    expect(createdOscillators).toHaveLength(5);
    const pianoFilter = createdFilters[filtersBeforePiano];
    expect(pianoFilter.type).toBe('lowpass');
    expect(pianoFilter.frequency.setValueAtTime).toHaveBeenCalled();
    expect(pianoFilter.frequency.exponentialRampToValueAtTime).toHaveBeenCalled();

    // Full orchestra hired: Piano + Metronome + Bowed Cello (3+LFO) + Bowed Violin (3+LFO) + Flute (2+LFO+breath chiff) + FM Horn (2)
    state.voices.cello = 1;
    state.voices.violin = 1;
    state.voices.flute = 1;
    state.voices.horn = 1;
    state.voices.harp = 1;

    const beforeFull = createdOscillators.length;
    const beforeBreath = createdBufferSources.length;
    synth.triggerStep(0, 0, state);
    expect(createdOscillators.length - beforeFull).toBeGreaterThanOrEqual(16);
    // Concert Flute emitted filtered white-noise breath chiff
    expect(createdBufferSources.length).toBe(beforeBreath + 1);
    expect(createdBufferSources[beforeBreath].started).toBe(true);
    expect(createdBufferSources[beforeBreath].stopped).toBe(true);
    expect(createdBufferSources[beforeBreath].disconnect).toHaveBeenCalledTimes(1);

    // Step 1 triggers Piano + Harp (2 osc: triangle + 2nd harmonic shimmer)
    const beforeHarp = createdOscillators.length;
    synth.triggerStep(1, 0, state);
    expect(createdOscillators.length - beforeHarp).toBe(6); // 4 piano + 2 harp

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

  it('synthesizes distinct physical-modeling DSP topologies: Bowed Strings LFO+peaking, Flute breath chiff, FM Horn swell, Harp sweep', async () => {
    const {
      MockAudioContext,
      createdOscillators,
      createdOscNodes,
      createdFilters,
      createdBufferSources,
    } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // Isolate Bowed Cello on Canon step 0 (legacy form mode isolates individual voices without piano)
    const celloState = createInitialState();
    celloState.form = 'canon';
    celloState.voices.metronome = 0;
    celloState.voices.cello = 1;
    const oscBeforeCello = createdOscillators.length;
    const filtBeforeCello = createdFilters.length;
    synth.triggerStep(0, 0, celloState);
    const celloOscs = createdOscillators.slice(oscBeforeCello);
    const celloFilts = createdFilters.slice(filtBeforeCello);
    // 3 detuned ensemble oscs + 1 5.4 Hz vibrato LFO
    expect(celloOscs).toHaveLength(4);
    expect(celloOscs.some((o) => Math.abs(o.freq - 5.4) < 0.01)).toBe(true);
    // Wooden body peaking resonance at 440 Hz + warm lowpass
    const celloBody = celloFilts.find((f) => f.type === 'peaking');
    expect(celloBody).toBeDefined();
    expect(celloBody!.frequency.value).toBe(440);

    // Isolate Bowed Violin
    const violinState = createInitialState();
    violinState.form = 'canon';
    violinState.voices.metronome = 0;
    violinState.voices.violin = 1;
    const oscBeforeViolin = createdOscillators.length;
    const filtBeforeViolin = createdFilters.length;
    synth.triggerStep(0, 0, violinState);
    const violinOscs = createdOscillators.slice(oscBeforeViolin);
    const violinFilts = createdFilters.slice(filtBeforeViolin);
    expect(violinOscs).toHaveLength(4);
    expect(violinOscs.some((o) => Math.abs(o.freq - 5.4) < 0.01)).toBe(true);
    const violinBody = violinFilts.find((f) => f.type === 'peaking');
    expect(violinBody).toBeDefined();
    expect(violinBody!.frequency.value).toBe(950);

    // Isolate Concert Flute (step 4 in Canon)
    const fluteState = createInitialState();
    fluteState.form = 'canon';
    fluteState.voices.metronome = 0;
    fluteState.voices.flute = 1;
    const oscBeforeFlute = createdOscillators.length;
    const bufBeforeFlute = createdBufferSources.length;
    const filtBeforeFlute = createdFilters.length;
    synth.triggerStep(4, 0, fluteState);
    const fluteOscs = createdOscillators.slice(oscBeforeFlute);
    const fluteFilts = createdFilters.slice(filtBeforeFlute);
    // Fundamental sine + 2nd harmonic sine + 5.0 Hz vibrato LFO
    expect(fluteOscs).toHaveLength(3);
    expect(fluteOscs.some((o) => Math.abs(o.freq - 5.0) < 0.01)).toBe(true);
    expect(createdBufferSources.length).toBe(bufBeforeFlute + 1);
    expect(fluteFilts.some((f) => f.type === 'bandpass')).toBe(true);

    // Isolate French Horn (FM 1:1 brass swell)
    const hornState = createInitialState();
    hornState.form = 'canon';
    hornState.voices.metronome = 0;
    hornState.voices.horn = 1;
    const oscBeforeHorn = createdOscNodes.length;
    synth.triggerStep(0, 0, hornState);
    const hornNodes = createdOscNodes.slice(oscBeforeHorn);
    // Carrier + 1:1 modulator at identical frequency
    expect(hornNodes).toHaveLength(2);
    expect(hornNodes[0].frequency.value).toBeCloseTo(hornNodes[1].frequency.value, 5);

    // Isolate Orchestral Harp (Canon step 3): fundamental triangle + 2nd harmonic + 3600->500 Hz sweep
    const harpState = createInitialState();
    harpState.form = 'canon';
    harpState.voices.metronome = 0;
    harpState.voices.harp = 1;
    const oscBeforeHarp = createdOscillators.length;
    const filtBeforeHarp = createdFilters.length;
    synth.triggerStep(3, 0, harpState);
    const harpOscs = createdOscillators.slice(oscBeforeHarp);
    const harpFilts = createdFilters.slice(filtBeforeHarp);
    expect(harpOscs).toHaveLength(2);
    expect(harpOscs[1].freq).toBeCloseTo(harpOscs[0].freq * 2, 5);
    expect(harpFilts[0].frequency.setValueAtTime.mock.calls[0][0]).toBeCloseTo(3600, 1);
    expect(harpFilts[0].frequency.exponentialRampToValueAtTime.mock.calls[0][0]).toBeCloseTo(
      500,
      1
    );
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
    const cedarNotePans = createdPanners.slice(panCountBeforeCedar).map((p) => p.pan.value);
    // Piano (-0.08*0.75), Metronome (0), Cello (+0.50*0.75), Violin (-0.52*0.75), Flute+Chiff (-0.22*0.75), Horn (+0.32*0.75)
    expect(cedarNotePans.some((p) => Math.abs(p - -0.08 * 0.75) < 1e-5)).toBe(true);
    expect(cedarNotePans.some((p) => Math.abs(p - 0) < 1e-5)).toBe(true);
    expect(cedarNotePans.some((p) => Math.abs(p - 0.5 * 0.75) < 1e-5)).toBe(true);
    expect(cedarNotePans.some((p) => Math.abs(p - -0.52 * 0.75) < 1e-5)).toBe(true);
    expect(cedarNotePans.some((p) => Math.abs(p - -0.22 * 0.75) < 1e-5)).toBe(true);
    expect(cedarNotePans.some((p) => Math.abs(p - 0.32 * 0.75) < 1e-5)).toBe(true);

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

  it('degrades gracefully on minimal AudioContext without StereoPanner, DelayNode, or AudioBuffer', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext({
      includeSpatial: false,
      includeBuffers: false,
    });
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    synth.setHall('stone_vault');
    await synth.setEnabled(true);

    const state = createInitialState();
    state.hall = 'vienna_hall';
    state.voices.violin = 1;
    state.voices.flute = 1;
    expect(() => synth.triggerStep(0, 0, state)).not.toThrow();
    expect(() => synth.playPremiereChord('c_major', 'stone_vault')).not.toThrow();
    expect(createdOscillators.length).toBeGreaterThan(10);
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

    // Step 0: only Violin triggers (3 ensemble oscs + 1 LFO = 4; triangle is center freq)
    synth.triggerStep(0, 0, state);
    expect(createdOscillators).toHaveLength(4);
    const violinStep0Freq = createdOscillators.find((o) => o.type === 'triangle')!.freq;

    // Step 4: Violin (4 oscs) + Flute (3 oscs: fundamental sine + 2nd harm + LFO)
    const beforeStep4 = createdOscillators.length;
    synth.triggerStep(4, 0, state);
    const step4Oscs = createdOscillators.slice(beforeStep4);
    expect(step4Oscs).toHaveLength(7);
    const fluteFundamental = step4Oscs[4].freq;
    expect(fluteFundamental).toBeCloseTo(violinStep0Freq * 2, 4);

    // Harp enters on Canon off-steps [3, 7, 11, 15]
    state.voices.violin = 0;
    state.voices.flute = 0;
    state.voices.harp = 1;
    const beforeStep1 = createdOscillators.length;
    synth.triggerStep(1, 0, state);
    expect(createdOscillators).toHaveLength(beforeStep1);
    synth.triggerStep(3, 0, state);
    expect(createdOscillators).toHaveLength(beforeStep1 + 2);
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
      expect(added).toHaveLength(4); // 3 cello ensemble + 1 LFO
      // sawtooth osc is exact center freq (1.0x)
      bassFreqs.push(added.find((o) => o.type === 'sawtooth')!.freq);
    }
    expect(bassFreqs[0]).toBeCloseTo(midiToFreq(48), 4);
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
      barNoteCounts.push((createdOscillators.length - before) / 4);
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

    // 1. Contrabass 16' on Cello step 0 (using legacy canon form to isolate cello cleanly)
    const bassState = createInitialState();
    bassState.form = 'canon';
    bassState.voices.metronome = 0;
    bassState.voices.cello = 1;

    synth.triggerStep(0, 0, bassState);
    expect(createdOscillators).toHaveLength(4);
    const celloFreq = createdOscillators.find((o) => o.type === 'sawtooth')!.freq;

    bassState.unlockedChairs = ['contrabass'];
    bassState.activeChairs = [];
    expect(isChairEngaged(bassState, 'contrabass')).toBe(false);
    synth.triggerStep(0, 0, bassState);
    expect(createdOscillators).toHaveLength(8);

    bassState.activeChairs = ['contrabass'];
    expect(isChairEngaged(bassState, 'contrabass')).toBe(true);
    const beforeBass = createdOscillators.length;
    synth.triggerStep(0, 0, bassState);
    const bassAdded = createdOscillators.slice(beforeBass);
    expect(bassAdded).toHaveLength(6); // 4 cello + 2 contrabass (sawtooth + sine at /2)
    expect(bassAdded[4].type).toBe('sawtooth');
    expect(bassAdded[4].freq).toBeCloseTo(celloFreq / 2, 5);
    expect(bassAdded[5].type).toBe('sine');
    expect(bassAdded[5].freq).toBeCloseTo(celloFreq / 2, 5);

    // 2. Chalumeau Clarinet on Flute step 4 (Canon): octave-below square + triangle
    const reedState = createInitialState();
    reedState.form = 'canon';
    reedState.voices.metronome = 0;
    reedState.voices.flute = 1;
    reedState.unlockedChairs = ['clarinet'];
    reedState.activeChairs = [];

    const beforeFluteOnly = createdOscillators.length;
    synth.triggerStep(4, 0, reedState);
    const fluteOnlyOscs = createdOscillators.slice(beforeFluteOnly);
    expect(fluteOnlyOscs).toHaveLength(3);
    const fluteFreq = fluteOnlyOscs[0].freq;

    reedState.activeChairs = ['clarinet'];
    expect(isChairEngaged(reedState, 'clarinet')).toBe(true);
    const beforeClarinet = createdOscillators.length;
    synth.triggerStep(4, 0, reedState);
    const clarinetAdded = createdOscillators.slice(beforeClarinet);
    expect(clarinetAdded).toHaveLength(5); // 3 flute + 2 clarinet
    expect(clarinetAdded[3].type).toBe('square');
    expect(clarinetAdded[3].freq).toBeCloseTo(fluteFreq / 2, 5);
    expect(clarinetAdded[4].type).toBe('triangle');
    expect(clarinetAdded[4].freq).toBeCloseTo(fluteFreq / 2, 5);

    // 3. Celesta Bell-Plate on Harp step 3 (Canon): triangle fundamental + 2.756x sine overtone
    const celestaState = createInitialState();
    celestaState.form = 'canon';
    celestaState.voices.metronome = 0;
    celestaState.voices.harp = 1;
    celestaState.unlockedChairs = ['celesta'];
    celestaState.activeChairs = ['celesta'];
    expect(isChairEngaged(celestaState, 'celesta')).toBe(true);

    const beforeCelesta = createdOscillators.length;
    synth.triggerStep(3, 0, celestaState);
    const celestaAdded = createdOscillators.slice(beforeCelesta);
    expect(celestaAdded).toHaveLength(4); // 2 harp + 2 celesta
    const harpFreq = celestaAdded[0].freq;
    expect(celestaAdded[2].type).toBe('triangle');
    expect(celestaAdded[2].freq).toBeCloseTo(harpFreq, 5);
    expect(celestaAdded[3].type).toBe('sine');
    expect(celestaAdded[3].freq).toBeCloseTo(harpFreq * 2.756, 4);

    // 4. Zero oscillators when all voices Lv === 0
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

    // 1. Hemiola Spark (Canon form isolates motif on step 3 cleanly)
    const hemiolaState = createInitialState();
    hemiolaState.form = 'canon';
    hemiolaState.completedEtudes = ['chamber_balance'];
    hemiolaState.activeMotif = 'hemiola_spark';
    hemiolaState.voices.metronome = 1;
    hemiolaState.voices.cello = 0;
    const beforeSingleVoice = createdOscillators.length;
    synth.triggerStep(3, 0, hemiolaState);
    expect(createdOscillators).toHaveLength(beforeSingleVoice);

    hemiolaState.voices.violin = 1;
    const beforeHemiolaStep3 = createdOscillators.length;
    synth.triggerStep(3, 0, hemiolaState);
    const hemiolaStep3Oscs = createdOscillators.slice(beforeHemiolaStep3);
    expect(hemiolaStep3Oscs).toHaveLength(2);
    expect(hemiolaStep3Oscs[0].type).toBe('triangle');
    expect(hemiolaStep3Oscs[1].type).toBe('sine');
    expect(hemiolaStep3Oscs[1].freq).toBeCloseTo(hemiolaStep3Oscs[0].freq * 2, 5);

    // 2. Stopped Horn Echo
    const hornEchoState = createInitialState();
    hornEchoState.form = 'canon';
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
    // 2 FM horn oscs + 2 muted echo oscs (sawtooth + triangle)
    expect(hornEchoOscs).toHaveLength(4);
    expect(hornEchoOscs[2].type).toBe('sawtooth');
    expect(hornEchoOscs[3].type).toBe('triangle');

    const hornEchoFilters = createdFilters.slice(filterBeforeHornEcho);
    expect(hornEchoFilters[1].Q.value).toBeCloseTo(2.6, 5);
    expect(hornEchoFilters[2].Q.value).toBeCloseTo(1.8, 5);

    const hornEchoPans = createdPanners.slice(panBeforeHornEcho);
    expect(hornEchoPans[1].pan.value).toBeCloseTo(-0.38, 5);
    expect(hornEchoPans[2].pan.value).toBeCloseTo(-0.38, 5);

    // 3. Baroque Ornament (3-note mordent)
    const trillState = createInitialState();
    trillState.form = 'canon';
    trillState.completedEtudes = ['allegro_precision'];
    trillState.activeMotif = 'baroque_trill';
    trillState.voices.metronome = 0;
    trillState.voices.cello = 1;
    trillState.voices.harp = 1;

    const beforeTrillBar1 = createdOscillators.length;
    synth.triggerStep(12, 1, trillState);
    const trillOscs = createdOscillators.slice(beforeTrillBar1);
    expect(trillOscs).toHaveLength(3);
    expect(trillOscs[1].freq).toBeGreaterThan(trillOscs[0].freq);
    expect(trillOscs[2].freq).toBeCloseTo(trillOscs[0].freq, 5);

    // 4. Contrapuntal Inversion (descending contour [7,5,4,2])
    const mirrorState = createInitialState();
    mirrorState.form = 'canon';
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
      const added = createdOscillators.slice(beforeMirror);
      expect(added).toHaveLength(2);
      const mirrorPans = createdPanners.slice(panBeforeMirror);
      expect(mirrorPans[0].pan.value).toBeCloseTo(0.22, 5);
      mirrorFreqs.push(added[0].freq);
    }
    expect(mirrorFreqs[0]).toBeGreaterThan(mirrorFreqs[1]);
    expect(mirrorFreqs[1]).toBeGreaterThan(mirrorFreqs[2]);
    expect(mirrorFreqs[2]).toBeGreaterThan(mirrorFreqs[3]);

    // 5. playEtudeCadence
    const beforeCadence = createdOscillators.length;
    const panBeforeCadence = createdPanners.length;
    synth.playEtudeCadence('c_major', 'stone_vault');
    const cadenceOscs = createdOscillators.slice(beforeCadence);
    expect(cadenceOscs).toHaveLength(3);
    expect(cadenceOscs[1].freq).toBeGreaterThan(cadenceOscs[0].freq);
    expect(cadenceOscs[2].freq).toBeGreaterThan(cadenceOscs[1].freq);
    const cadencePans = createdPanners.slice(panBeforeCadence).map((p) => p.pan.value);
    expect(cadencePans).toEqual([-0.25, 0, 0.25]);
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

    const { MockAudioContext, createdOscNodes, createdFilters } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // 1. Pizzicato on Canon step 0 (Cello + Contrabass + Violin + Horn)
    const pizzState = createInitialState();
    pizzState.form = 'canon';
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
    synth.triggerStep(0, 0, pizzState);
    const pizzOscNodes = createdOscNodes.slice(oscBeforePizz);
    const pizzFilters = createdFilters.slice(filtersBeforePizz);

    // First 5 oscillators (Cello x2, Contrabass x2, Violin x1) have downward pitch drop ramps
    for (let i = 0; i < 5; i++) {
      const osc = pizzOscNodes[i];
      expect(osc.frequency.exponentialRampToValueAtTime).toHaveBeenCalledTimes(1);
      const [startFreq] = osc.frequency.setValueAtTime.mock.calls[0] as [number, number];
      const [targetFreq] = osc.frequency.exponentialRampToValueAtTime.mock.calls[0] as [
        number,
        number,
      ];
      expect(startFreq).toBeGreaterThan(targetFreq);
    }

    // All pizzicato filters sweep downward cleanly
    for (const filter of pizzFilters) {
      expect(filter.type).toBe('lowpass');
      expect(filter.frequency.exponentialRampToValueAtTime).toHaveBeenCalledTimes(1);
    }

    // 2. Con Sordino: Cello & Violin emit 'bandpass' wooden bridge-mute formant layers
    const sordState = createInitialState();
    sordState.form = 'canon';
    sordState.articulation = 'con_sordino';
    sordState.voices = {
      metronome: 0,
      cello: 1,
      violin: 1,
      flute: 1,
      horn: 1,
      harp: 1,
    };
    const filtersBeforeSord = createdFilters.length;
    synth.triggerStep(0, 0, sordState);
    const sordFilters = createdFilters.slice(filtersBeforeSord);
    const bandpassFilters = sordFilters.filter((f) => f.type === 'bandpass');
    expect(bandpassFilters).toHaveLength(2);
    expect(bandpassFilters[0].Q.value).toBeCloseTo(2.4, 5);
    expect(bandpassFilters[1].Q.value).toBeCloseTo(2.6, 5);

    // 3. All musical forms x articulations trigger cleanly without throwing
    for (const form of FORM_ORDER) {
      for (const articulation of ['arco', 'pizzicato', 'con_sordino'] as const) {
        const combo = createInitialState();
        combo.form = form;
        combo.articulation = articulation;
        combo.voices = { metronome: 1, cello: 1, violin: 1, flute: 1, horn: 1, harp: 1 };
        for (let step = 0; step < 16; step++) {
          expect(() => synth.triggerStep(step, 1, combo)).not.toThrow();
        }
      }
    }
  });

  it('degrades gracefully on minimal AudioParams without exponentialRampToValueAtTime or filter.gain', async () => {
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

    for (const articulation of ['arco', 'pizzicato', 'con_sordino'] as const) {
      state.articulation = articulation;
      expect(() => synth.triggerStep(0, 0, state)).not.toThrow();
      expect(() => synth.triggerStep(1, 0, state)).not.toThrow();
    }
  });

  it('scores all 8 iconic classical masterpieces in authentic keys with Piano tracks, distinct MIDI pitch profiles, and zero leaked nodes', async () => {
    const {
      MockAudioContext,
      createdOscillators,
      createdOscNodes,
      createdGains,
      createdFilters,
      createdPanners,
      createdBufferSources,
    } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // 1. Verify authentic titles, meters, and keys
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

    // Verify signature authentic MIDI motifs across all 8 classical scores
    // Bach BWV 846: C4-E4-G4-C5-E5
    expect(getPieceTonicMidi('morning_prelude')).toBe(60);
    expect([0, 1, 2, 3, 4].map((s) => getPiecePianoEvent('morning_prelude', 0, s)?.midi)).toEqual([
      60, 64, 67, 72, 76,
    ]);
    // Satie Gymnopédie No. 1 in D major: G2/D2 pendulum + F#5-A5-G5-F#5-C#5 melody
    expect(getPieceTonicMidi('gymnopedie_drift')).toBe(62);
    expect(getPieceVoiceEvent('gymnopedie_drift', 'cello', 0, 0)?.midi).toBe(43);
    expect(getPieceVoiceEvent('gymnopedie_drift', 'cello', 1, 0)?.midi).toBe(38);
    expect(getPieceVoiceEvent('gymnopedie_drift', 'violin', 4, 4)?.midi).toBe(78); // F#5
    expect(getPieceVoiceEvent('gymnopedie_drift', 'violin', 4, 8)?.midi).toBe(81); // A5
    // Chopin Nocturne Op.9 No.2 in Eb major: Bb4 -> G5
    expect(getPieceTonicMidi('nocturne_velvet')).toBe(63);
    expect(getPieceVoiceEvent('nocturne_velvet', 'violin', 0, 0)?.midi).toBe(70); // Bb4
    expect(getPieceVoiceEvent('nocturne_velvet', 'violin', 0, 3)?.midi).toBe(79); // G5
    // Pachelbel Canon in D: D-A-Bm-F#m bass + F#5-E5-D5-C#5 melody
    expect(getPieceTonicMidi('brandenburg_dialogue')).toBe(62);
    expect(getPieceVoiceEvent('brandenburg_dialogue', 'violin', 0, 0)?.midi).toBe(78); // F#5
    expect(getPieceVoiceEvent('brandenburg_dialogue', 'violin', 0, 8)?.midi).toBe(76); // E5
    expect(getPieceVoiceEvent('brandenburg_dialogue', 'violin', 1, 0)?.midi).toBe(74); // D5
    expect(getPieceVoiceEvent('brandenburg_dialogue', 'violin', 1, 8)?.midi).toBe(73); // C#5
    // Tchaikovsky Swan Lake Waltz in A minor
    expect(getPieceTonicMidi('valse_triste')).toBe(57);
    expect(getPieceVoiceEvent('valse_triste', 'cello', 0, 0)?.midi).toBe(45); // A2
    // Beethoven Moonlight Sonata in C# minor: rolling G#3-C#4-E4 triplets + G#4 dotted melody
    expect(getPieceTonicMidi('glassworks_pulse')).toBe(61);
    expect([0, 1, 2].map((s) => getPiecePianoEvent('glassworks_pulse', 0, s)?.midi)).toEqual([
      56, 61, 64,
    ]);
    expect(getPieceVoiceEvent('glassworks_pulse', 'violin', 4, 9)?.midi).toBe(68); // G#4
    // Grieg Morning Mood in E major: B5-G#5-F#5-E5-F#5-G#5
    expect(getPieceTonicMidi('pastoral_horizon')).toBe(64);
    expect(
      [0, 2, 4, 6, 8, 10].map((s) => getPieceVoiceEvent('pastoral_horizon', 'flute', 0, s)?.midi)
    ).toEqual([83, 80, 78, 76, 78, 80]);
    // Debussy Clair de Lune in Db major: F5-Db5 -> Db5-Bb4 -> C5
    expect(getPieceTonicMidi('midnight_fantasia')).toBe(61);
    expect(getPiecePianoEvent('midnight_fantasia', 0, 4)?.midi).toBe(77); // F5
    expect(getPiecePianoEvent('midnight_fantasia', 0, 8)?.midi).toBe(73); // Db5

    const fingerprints = new Map<string, string>();
    const pianoOnlyFingerprints = new Map<string, string>();
    const baseBusGains = createdGains.length;
    const baseBusFilters = createdFilters.length;
    const baseBusPanners = createdPanners.length;

    for (const pieceId of PIECE_ORDER) {
      // Every piece has 4 distinct section labels across bars 0, 4, 8, 12
      const sectionLabels = new Set([
        getPieceSectionLabel(pieceId, 0),
        getPieceSectionLabel(pieceId, 4),
        getPieceSectionLabel(pieceId, 8),
        getPieceSectionLabel(pieceId, 12),
      ]);
      expect(sectionLabels.size).toBe(4);

      const stepsPerBar = getPieceStepCount(pieceId);

      // A) Minute-1 test (ONLY Metronome Lv.1, click muted) -> Chamber Piano plays distinct music immediately!
      const pianoOnlyState = createInitialState();
      pianoOnlyState.unlockedPieces = [...PIECE_ORDER];
      pianoOnlyState.piece = pieceId;
      pianoOnlyState.metronomeClickMuted = true;
      const pianoPitches: number[] = [];
      for (let measure = 0; measure < 4; measure++) {
        for (let step = 0; step < stepsPerBar; step++) {
          const before = createdOscillators.length;
          synth.triggerStep(step, measure, pianoOnlyState);
          const emitted = createdOscillators.slice(before);
          if (emitted.length > 0) {
            pianoPitches.push(Math.round(emitted[0].freq));
          }
        }
      }
      expect(pianoPitches.length).toBeGreaterThanOrEqual(8);
      pianoOnlyFingerprints.set(pieceId, pianoPitches.join(','));

      // B) Full orchestra 16-bar walkthrough
      const state = createInitialState();
      state.unlockedPieces = [...PIECE_ORDER];
      state.piece = pieceId;
      state.voices = { metronome: 1, cello: 1, violin: 1, flute: 1, horn: 1, harp: 1 };
      state.unlockedChairs = ['contrabass', 'clarinet', 'celesta'];
      state.activeChairs = ['contrabass', 'clarinet', 'celesta'];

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
            expect(osc.freq).toBeGreaterThan(4); // allows 5.0/5.4 Hz LFOs and >20 Hz audio oscs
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
      fingerprints.set(pieceId, pieceEvents.join('|'));
    }

    // All 8 pieces produce 8 pairwise-distinct fingerprints (both piano-only and full orchestra!)
    expect(new Set(pianoOnlyFingerprints.values()).size).toBe(PIECE_ORDER.length);
    expect(new Set(fingerprints.values()).size).toBe(PIECE_ORDER.length);

    // Zero leaked audio nodes: every per-note oscillator, buffer source, filter, gain, and panner disconnected exactly once
    expect(createdBufferSources.length).toBeGreaterThan(0);
    for (const src of createdBufferSources) {
      expect(src.started).toBe(true);
      expect(src.stopped).toBe(true);
      expect(src.disconnect).toHaveBeenCalledTimes(1);
    }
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

  it('silences woodblock click when metronomeClickMuted is true and softens click once strings enter', async () => {
    const { MockAudioContext, createdOscillators, createdGains } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // Use Canon form to isolate Metronome click gain without Chamber Piano overlay
    const soloMetro = createInitialState();
    soloMetro.form = 'canon';
    const gainsBeforeSolo = createdGains.length;
    synth.triggerStep(0, 0, soloMetro);
    expect(createdOscillators).toHaveLength(1);
    const soloPeakGain = createdGains[gainsBeforeSolo].gain.linearRampToValueAtTime.mock.calls[0][0];

    // With Cello active, Metronome click is automatically softened (0.35x)
    const ensembleMetro = createInitialState();
    ensembleMetro.form = 'canon';
    ensembleMetro.voices.cello = 1;
    const gainsBeforeSoft = createdGains.length;
    synth.triggerStep(0, 0, ensembleMetro);
    const softenedPeakGain =
      createdGains[gainsBeforeSoft].gain.linearRampToValueAtTime.mock.calls[0][0];
    expect(softenedPeakGain).toBeCloseTo(soloPeakGain * 0.35, 6);

    // When metronomeClickMuted is true in Canon (solo metro), woodblock click is completely silenced
    const mutedMetro = createInitialState();
    mutedMetro.form = 'canon';
    mutedMetro.metronomeClickMuted = true;
    const oscsBeforeMuted = createdOscillators.length;
    for (let step = 0; step < 16; step++) {
      synth.triggerStep(step, 0, mutedMetro);
    }
    expect(createdOscillators).toHaveLength(oscsBeforeMuted);

    // In strophic Bach Prelude with metronomeClickMuted = true, woodblock is silenced while Chamber Piano still plays!
    const mutedBach = createInitialState();
    mutedBach.metronomeClickMuted = true;
    const oscsBeforeBach = createdOscillators.length;
    synth.triggerStep(0, 0, mutedBach);
    expect(createdOscillators.length - oscsBeforeBach).toBe(4); // Chamber Piano only, 0 woodblock
  });
});
