import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../engine/sim';
import { createOrchestraSynth } from './synth';

function createMockAudioContext() {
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

    createGain = vi.fn(() => new MockGainNode());
    createBiquadFilter = vi.fn(() => new MockFilterNode());
    createDynamicsCompressor = vi.fn(() => new MockCompressorNode());
    createOscillator = vi.fn(() => new MockOscillatorNode());

    resume = vi.fn(async () => {
      this.state = 'running';
    });

    suspend = vi.fn(async () => {
      this.state = 'suspended';
    });
  }

  return { MockAudioContext, createdOscillators };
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
});
