export type SampleInstrumentId =
  | 'piano'
  | 'cello'
  | 'violin'
  | 'pizzicato'
  | 'contrabass'
  | 'flute'
  | 'clarinet'
  | 'horn'
  | 'harp'
  | 'celesta'
  | 'timpani'
  | 'woodblock';

export const SAMPLE_INSTRUMENT_IDS: readonly SampleInstrumentId[] = [
  'piano',
  'cello',
  'violin',
  'pizzicato',
  'contrabass',
  'flute',
  'clarinet',
  'horn',
  'harp',
  'celesta',
  'timpani',
  'woodblock',
];

export interface SampleZoneMeta {
  file: string;
  rootMidi: number;
  loopStartSec: number;
  loopEndSec: number;
  isLooping: boolean;
}

export type SampleManifest = Partial<Record<SampleInstrumentId, SampleZoneMeta[]>>;

export interface LoadedSampleZone extends SampleZoneMeta {
  buffer: AudioBuffer;
}

export type SamplerLoadState = 'idle' | 'loading' | 'ready' | 'fallback';

export interface OrchestraSampler {
  load(ctx: AudioContext): Promise<boolean>;
  getZone(instrument: SampleInstrumentId, targetMidi: number): LoadedSampleZone | null;
  getStatus(): SamplerLoadState;
  isReady(): boolean;
  onStatusChange(listener: (status: SamplerLoadState) => void): () => void;
  reset(): void;
}

export interface SamplerOptions {
  baseUrl?: string;
  concurrency?: number;
}

/**
 * Pick the zone whose rootMidi is closest to targetMidi.
 * On equal distance, prefers the higher rootMidi zone so playback pitches slightly
 * down rather than up, preserving natural acoustic warmth.
 */
export function selectNearestZone<T extends { rootMidi: number }>(
  zones: readonly T[],
  targetMidi: number
): T | null {
  if (!zones || zones.length === 0) return null;
  const safeTarget = Number.isFinite(targetMidi) ? targetMidi : 60;
  let best = zones[0];
  let bestDist = Math.abs(safeTarget - best.rootMidi);

  for (let i = 1; i < zones.length; i++) {
    const candidate = zones[i];
    const dist = Math.abs(safeTarget - candidate.rootMidi);
    if (dist < bestDist || (dist === bestDist && candidate.rootMidi > best.rootMidi)) {
      best = candidate;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Exact equal-temperament playbackRate multiplier for pitching a recorded zone
 * from rootMidi to targetMidi, clamped to safe Web Audio bounds [0.125, 4.0].
 */
export function computePlaybackRate(targetMidi: number, rootMidi: number): number {
  if (!Number.isFinite(targetMidi) || !Number.isFinite(rootMidi)) return 1.0;
  const semitones = targetMidi - rootMidi;
  const rate = Math.pow(2, semitones / 12);
  if (!Number.isFinite(rate) || rate <= 0) return 1.0;
  return Math.max(0.125, Math.min(4.0, rate));
}

function isValidZoneMeta(raw: unknown): raw is SampleZoneMeta {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.file === 'string' &&
    obj.file.length > 0 &&
    typeof obj.rootMidi === 'number' &&
    Number.isFinite(obj.rootMidi)
  );
}

function normalizeZoneMeta(raw: SampleZoneMeta): SampleZoneMeta {
  return {
    file: raw.file,
    rootMidi: raw.rootMidi,
    loopStartSec:
      typeof raw.loopStartSec === 'number' && Number.isFinite(raw.loopStartSec)
        ? Math.max(0, raw.loopStartSec)
        : 0,
    loopEndSec:
      typeof raw.loopEndSec === 'number' && Number.isFinite(raw.loopEndSec)
        ? Math.max(0, raw.loopEndSec)
        : 0,
    isLooping: Boolean(raw.isLooping),
  };
}

export function createOrchestraSampler(options: SamplerOptions = {}): OrchestraSampler {
  const baseUrl = (options.baseUrl ?? './samples').replace(/\/+$/, '');
  const concurrency = Math.max(1, Math.min(12, options.concurrency ?? 6));

  let status: SamplerLoadState = 'idle';
  let loadPromise: Promise<boolean> | null = null;
  let loadedByInstrument = new Map<SampleInstrumentId, LoadedSampleZone[]>();
  const listeners = new Set<(next: SamplerLoadState) => void>();

  function setStatus(next: SamplerLoadState): void {
    if (status === next) return;
    status = next;
    for (const listener of listeners) {
      try {
        listener(next);
      } catch {
        // Ignore UI listener errors
      }
    }
  }

  async function decodeFile(ctx: AudioContext, filename: string): Promise<AudioBuffer | null> {
    if (typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
      return null;
    }
    try {
      const response = await fetch(`${baseUrl}/${filename}`);
      if (!response || !response.ok) return null;
      const arrayBuf = await response.arrayBuffer();
      if (!arrayBuf || arrayBuf.byteLength === 0) return null;
      // Slice copy to prevent detached ArrayBuffer issues on older WebView engines
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      return decoded ?? null;
    } catch {
      return null;
    }
  }

  async function loadInternal(ctx: AudioContext): Promise<boolean> {
    if (typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
      setStatus('fallback');
      return false;
    }

    setStatus('loading');

    let manifest: SampleManifest | null = null;
    try {
      const res = await fetch(`${baseUrl}/manifest.json`);
      if (!res || !res.ok) {
        setStatus('fallback');
        return false;
      }
      const parsed: unknown = await res.json();
      if (!parsed || typeof parsed !== 'object') {
        setStatus('fallback');
        return false;
      }
      manifest = parsed as SampleManifest;
    } catch {
      setStatus('fallback');
      return false;
    }

    // Collect all (instrument, zone) tasks cleanly
    const tasks: Array<{ instrument: SampleInstrumentId; zone: SampleZoneMeta }> = [];
    for (const inst of SAMPLE_INSTRUMENT_IDS) {
      const rawZones = manifest[inst];
      if (!Array.isArray(rawZones)) continue;
      for (const z of rawZones) {
        if (isValidZoneMeta(z)) {
          tasks.push({ instrument: inst, zone: normalizeZoneMeta(z) });
        }
      }
    }

    if (tasks.length === 0) {
      setStatus('fallback');
      return false;
    }

    const decodedCache = new Map<string, Promise<AudioBuffer | null>>();
    let decodedCount = 0;
    let cursor = 0;

    async function worker(): Promise<void> {
      while (cursor < tasks.length) {
        const idx = cursor++;
        const task = tasks[idx];
        let bufferPromise = decodedCache.get(task.zone.file);
        if (!bufferPromise) {
          bufferPromise = decodeFile(ctx, task.zone.file);
          decodedCache.set(task.zone.file, bufferPromise);
        }
        const buffer = await bufferPromise;
        if (buffer) {
          decodedCount += 1;
          const existing = loadedByInstrument.get(task.instrument) ?? [];
          existing.push({ ...task.zone, buffer });
          existing.sort((a, b) => a.rootMidi - b.rootMidi);
          loadedByInstrument.set(task.instrument, existing);
        }
      }
    }

    const workerCount = Math.min(concurrency, tasks.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (decodedCount > 0) {
      setStatus('ready');
      return true;
    }

    setStatus('fallback');
    return false;
  }

  return {
    async load(ctx: AudioContext): Promise<boolean> {
      if (status === 'ready') return true;
      if (loadPromise) return loadPromise;

      const current = loadInternal(ctx).finally(() => {
        if (loadPromise === current && status !== 'ready') {
          loadPromise = null;
        }
      });
      loadPromise = current;
      return current;
    },

    getZone(instrument: SampleInstrumentId, targetMidi: number): LoadedSampleZone | null {
      const zones = loadedByInstrument.get(instrument);
      if (!zones || zones.length === 0) return null;
      return selectNearestZone(zones, targetMidi);
    },

    getStatus(): SamplerLoadState {
      return status;
    },

    isReady(): boolean {
      return status === 'ready';
    },

    onStatusChange(listener: (next: SamplerLoadState) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reset(): void {
      loadedByInstrument = new Map();
      loadPromise = null;
      setStatus('idle');
    },
  };
}
