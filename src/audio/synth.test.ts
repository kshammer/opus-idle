import { afterEach, describe, expect, it, vi } from 'vitest';
import { HALLS } from '../engine/data';
import { createInitialState } from '../engine/sim';
import { createOrchestraSynth, isChairEngaged } from './synth';

function createMockAudioContext(options: { includeSpatial?: boolean } = {}) {
  const includeSpatial = options.includeSpatial ?? true;

  const createdOscillators: Array<{
    type: OscillatorType;
    freq: number;
    started: boolean;
    stopped: boolean;
  }> = [];

  class MockAudioParam {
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
    exponentialRampToValueAtTime = vi.fn((val: number) => {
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

  class MockOscillatorNode extends MockNode {
    type: OscillatorType = 'sine';
    frequency = new MockAudioParam();
    onended: (() => void) | null = null;
    private record = { type: 'sine' as OscillatorType, freq: 0, started: false, stopped: false };

    constructor() {
      super();
      createdOscillators.push(this.record);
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
    createdGains,
    createdFilters,
    createdPanners,
    createdDelays,
  };
}

describe('Orchestra Synthesizer', () => {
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
    await expect(synth.suspend()).resolves.toBeUndefined();
    await expect(synth.resume()).resolves.toBeUndefined();
  });

  it('triggers voice oscillators across steps and supports premiere chord & suspend/resume', async () => {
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

    // Step 0 triggers metronome, cello (2 osc), violin, flute, horn
    synth.triggerStep(0, 0, state);
    expect(createdOscillators.length).toBeGreaterThanOrEqual(5);

    const beforeHarpCount = createdOscillators.length;
    // Step 1 triggers harp offbeat
    synth.triggerStep(1, 0, state);
    expect(createdOscillators.length).toBe(beforeHarpCount + 1);

    // Step 6 triggers violin + flute polyrhythm accent
    const beforeStep6 = createdOscillators.length;
    synth.triggerStep(6, 0, state);
    expect(createdOscillators.length).toBe(beforeStep6 + 2);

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

    // Find reverbSend (initial gain = 0.14) and reverbDamping (Q = 0.5)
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

    // Trigger step 0 with all voices in Cedar Salon (width 0.75) vs Stone Vault (width 1.0)
    const state = createInitialState();
    state.voices.cello = 1;
    state.voices.violin = 1;
    state.voices.flute = 1;
    state.voices.horn = 1;
    state.hall = 'cedar_salon';

    const panCountBeforeCedar = createdPanners.length;
    synth.triggerStep(0, 0, state);
    // Metronome (0), Cello x2 (+0.50 * 0.75), Violin (-0.52 * 0.75), Flute (-0.22 * 0.75), Horn (+0.32 * 0.75)
    const cedarNotePans = createdPanners.slice(panCountBeforeCedar).map((p) => p.pan.value);
    expect(cedarNotePans).toHaveLength(6);
    expect(cedarNotePans[0]).toBeCloseTo(0, 6);
    expect(cedarNotePans[1]).toBeCloseTo(0.5 * 0.75, 6);
    expect(cedarNotePans[3]).toBeCloseTo(-0.52 * 0.75, 6);
    expect(cedarNotePans[4]).toBeCloseTo(-0.22 * 0.75, 6);
    expect(cedarNotePans[5]).toBeCloseTo(0.32 * 0.75, 6);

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
    expect(createdOscillators.length).toBe(7); // 1 metronome + 1 violin + 5 chord notes
  });

  it('plays Imitative Canon with Flute entering at step 4 an octave above Violin step 0', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    const state = createInitialState();
    state.form = 'canon';
    state.voices.metronome = 0; // isolate violin & flute (remember synth checks (voices.metronome ?? 0) >= 1)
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
    expect(createdOscillators).toHaveLength(beforeStep1); // silent on strophic step 1
    synth.triggerStep(3, 0, state);
    expect(createdOscillators).toHaveLength(beforeStep1 + 1);
  });

  it('plays Passacaglia descending tonic-anchored ground bass and evolving 4-bar Violin variations', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // 1. Descending tonic-anchored Cello ground bass on [0, 4, 8, 12], even in Era II (measure 1 chordRoot != 0)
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
      expect(added).toHaveLength(2); // triangle + sine layer
      bassFreqs.push(added[0].freq);
    }
    // Strictly descending across the bar and anchored at C3 (MIDI 48 = 130.81Hz)
    expect(bassFreqs[0]).toBeCloseTo(440 * Math.pow(2, (48 - 69) / 12), 4);
    expect(bassFreqs[0]).toBeGreaterThan(bassFreqs[1]);
    expect(bassFreqs[1]).toBeGreaterThan(bassFreqs[2]);
    expect(bassFreqs[2]).toBeGreaterThan(bassFreqs[3]);

    // 2. Violin evolves across bars 0..3 (2 notes -> 4 notes -> 8 notes -> 8 syncopated notes)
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

    // Measure 0: Flute [0,3,6,10,12] + Harp [1,5,9,13] + Horn [0]
    expect(m0Steps).toEqual([0, 1, 3, 5, 6, 9, 10, 12, 13]);
    // Measure 1: Flute [1,4,7,11,13] + Harp [3,7,11,15] + Horn [8]
    expect(m1Steps).toEqual([1, 3, 4, 7, 8, 11, 13, 15]);
    // Measure 2 shifts further
    expect(m2Steps).not.toEqual(m0Steps);
    expect(m2Steps).not.toEqual(m1Steps);
  });

  it('layers Contrabass sawtooth sub-octave, Clarinet square reed, and Celesta 2.756x shimmer only when engaged', async () => {
    const { MockAudioContext, createdOscillators } = createMockAudioContext();
    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = createOrchestraSynth();
    await synth.setEnabled(true);

    // 1. Contrabass 16' on Cello step 0 (Strophic and Minimalist Phase)
    const bassState = createInitialState();
    bassState.voices.metronome = 0;
    bassState.voices.cello = 1;

    // Locked / inactive -> 2 cello oscillators only (triangle + sine)
    synth.triggerStep(0, 0, bassState);
    expect(createdOscillators).toHaveLength(2);
    const celloFreq = createdOscillators[0].freq;

    // Unlocked but inactive -> still 2 oscillators
    bassState.unlockedChairs = ['contrabass'];
    bassState.activeChairs = [];
    expect(isChairEngaged(bassState, 'contrabass')).toBe(false);
    synth.triggerStep(0, 0, bassState);
    expect(createdOscillators).toHaveLength(4);

    // Engaged -> adds sawtooth sub-octave + sine sub-anchor at celloFreq / 2
    bassState.activeChairs = ['contrabass'];
    expect(isChairEngaged(bassState, 'contrabass')).toBe(true);
    const beforeBass = createdOscillators.length;
    synth.triggerStep(0, 0, bassState);
    const bassAdded = createdOscillators.slice(beforeBass);
    expect(bassAdded).toHaveLength(4);
    expect(bassAdded[2].type).toBe('sawtooth');
    expect(bassAdded[2].freq).toBeCloseTo(celloFreq / 2, 6);
    expect(bassAdded[3].type).toBe('sine');
    expect(bassAdded[3].freq).toBeCloseTo(celloFreq / 2, 6);

    // Minimalist Phase Cello also layers Contrabass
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
    expect(fluteOnlyOscs).toHaveLength(1);
    const fluteFreq = fluteOnlyOscs[0].freq;

    reedState.activeChairs = ['clarinet'];
    expect(isChairEngaged(reedState, 'clarinet')).toBe(true);
    const beforeClarinet = createdOscillators.length;
    synth.triggerStep(0, 0, reedState);
    const clarinetAdded = createdOscillators.slice(beforeClarinet);
    expect(clarinetAdded).toHaveLength(3);
    expect(clarinetAdded[1].type).toBe('square');
    expect(clarinetAdded[1].freq).toBeCloseTo(fluteFreq / 2, 6);
    expect(clarinetAdded[2].type).toBe('triangle');
    expect(clarinetAdded[2].freq).toBeCloseTo(fluteFreq / 2, 6);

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
    expect(celestaAdded).toHaveLength(3);
    const harpFreq = celestaAdded[0].freq;
    expect(celestaAdded[1].type).toBe('triangle');
    expect(celestaAdded[1].freq).toBeCloseTo(harpFreq, 6);
    expect(celestaAdded[2].type).toBe('sine');
    expect(celestaAdded[2].freq).toBeCloseTo(harpFreq * 2.756, 6);

    // 4. Zero extra oscillators when unlocked & active in state, but parent voice Lv === 0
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
});
