import { afterEach, describe, expect, it, vi } from 'vitest';
import { HALLS } from '../engine/data';
import { createInitialState } from '../engine/sim';
import { createOrchestraSynth } from './synth';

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
});
