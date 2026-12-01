import { Preferences } from '@capacitor/preferences';
import { deserializeState, serializeState } from '../engine/sim';
import type { GameState } from '../engine/types';

export const STORAGE_KEY = 'opus_save_v1';

const memoryStore = new Map<string, string>();

function getLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Access to localStorage can throw in restricted environments
  }
  return null;
}

async function readRaw(key: string): Promise<string | null> {
  try {
    const result = await Preferences.get({ key });
    return result.value ?? null;
  } catch {
    const ls = getLocalStorage();
    if (ls) {
      try {
        return ls.getItem(key);
      } catch {
        // Fall through to in-memory store
      }
    }
    return memoryStore.get(key) ?? null;
  }
}

async function writeRaw(key: string, value: string): Promise<void> {
  try {
    await Preferences.set({ key, value });
    return;
  } catch {
    const ls = getLocalStorage();
    if (ls) {
      try {
        ls.setItem(key, value);
        return;
      } catch {
        // Fall through to in-memory store
      }
    }
    memoryStore.set(key, value);
  }
}

async function removeRaw(key: string): Promise<void> {
  try {
    await Preferences.remove({ key });
    return;
  } catch {
    const ls = getLocalStorage();
    if (ls) {
      try {
        ls.removeItem(key);
        return;
      } catch {
        // Fall through to in-memory store
      }
    }
    memoryStore.delete(key);
  }
}

export async function loadGameState(nowMs = Date.now()): Promise<GameState> {
  const raw = await readRaw(STORAGE_KEY);
  return deserializeState(raw, nowMs);
}

export async function saveGameState(state: GameState, nowMs = Date.now()): Promise<void> {
  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  state.lastSavedAt = safeNow;
  const serialized = serializeState(state, safeNow);
  await writeRaw(STORAGE_KEY, serialized);
}

export async function clearGameState(): Promise<void> {
  await removeRaw(STORAGE_KEY);
}
