import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REWARDED_BOOST_CHUNK_SEC } from '../engine/data';
import { createInitialState } from '../engine/sim';

const {
  isNativeMock,
  prefsGetMock,
  prefsSetMock,
  prefsRemoveMock,
  notifCheckMock,
  notifRequestMock,
  notifScheduleMock,
  notifCancelMock,
  hapticsImpactMock,
  hapticsNotificationMock,
} = vi.hoisted(() => ({
  isNativeMock: vi.fn(() => false),
  prefsGetMock: vi.fn(),
  prefsSetMock: vi.fn(),
  prefsRemoveMock: vi.fn(),
  notifCheckMock: vi.fn(),
  notifRequestMock: vi.fn(),
  notifScheduleMock: vi.fn(),
  notifCancelMock: vi.fn(),
  hapticsImpactMock: vi.fn(),
  hapticsNotificationMock: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: isNativeMock,
  },
}));

vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: prefsGetMock,
    set: prefsSetMock,
    remove: prefsRemoveMock,
  },
}));

vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: notifCheckMock,
    requestPermissions: notifRequestMock,
    schedule: notifScheduleMock,
    cancel: notifCancelMock,
  },
}));

vi.mock('@capacitor/haptics', () => ({
  Haptics: {
    impact: hapticsImpactMock,
    notification: hapticsNotificationMock,
  },
  ImpactStyle: { Light: 'LIGHT', Medium: 'MEDIUM', Heavy: 'HEAVY' },
  NotificationType: { Success: 'SUCCESS', Warning: 'WARNING', Error: 'ERROR' },
}));

import { successHaptic, tapHaptic } from './haptics';
import { createMonetizationService } from './monetization';
import {
  MASTERY_REMINDER_ID,
  cancelMasteryReminder,
  requestNotificationPermission,
  scheduleMasteryReminder,
} from './notifications';
import { STORAGE_KEY, clearGameState, loadGameState, saveGameState } from './storage';

describe('Opus Mobile Service Adapters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isNativeMock.mockReturnValue(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('storage.ts', () => {
    it('saves, loads, and clears via Capacitor Preferences when available', async () => {
      const store = new Map<string, string>();
      prefsSetMock.mockImplementation(async ({ key, value }: { key: string; value: string }) => {
        store.set(key, value);
      });
      prefsGetMock.mockImplementation(async ({ key }: { key: string }) => ({
        value: store.get(key) ?? null,
      }));
      prefsRemoveMock.mockImplementation(async ({ key }: { key: string }) => {
        store.delete(key);
      });

      const state = createInitialState(1000);
      state.resonance = 420;
      state.patronUnlocked = true;

      await saveGameState(state, 2000);
      expect(prefsSetMock).toHaveBeenCalledTimes(1);

      const loaded = await loadGameState(3000);
      expect(loaded.resonance).toBe(420);
      expect(loaded.patronUnlocked).toBe(true);
      expect(loaded.lastSavedAt).toBe(2000);

      await clearGameState();
      expect(prefsRemoveMock).toHaveBeenCalledWith({ key: STORAGE_KEY });

      const afterClear = await loadGameState(4000);
      expect(afterClear.resonance).toBe(0);
      expect(afterClear.lastSavedAt).toBe(4000);
    });

    it('falls back to localStorage and then in-memory store when Preferences fails', async () => {
      prefsGetMock.mockRejectedValue(new Error('Preferences unavailable'));
      prefsSetMock.mockRejectedValue(new Error('Preferences unavailable'));
      prefsRemoveMock.mockRejectedValue(new Error('Preferences unavailable'));

      // 1. localStorage fallback
      const lsMap = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => lsMap.get(k) ?? null,
        setItem: (k: string, v: string) => lsMap.set(k, v),
        removeItem: (k: string) => lsMap.delete(k),
      });

      const state = createInitialState(1000);
      state.acclaim = 7;
      await saveGameState(state, 2000);
      const fromLs = await loadGameState(3000);
      expect(fromLs.acclaim).toBe(7);

      await clearGameState();
      expect((await loadGameState(4000)).acclaim).toBe(0);

      // 2. Node in-memory fallback (no localStorage)
      vi.stubGlobal('localStorage', undefined);
      state.acclaim = 15;
      await saveGameState(state, 5000);
      const fromMem = await loadGameState(6000);
      expect(fromMem.acclaim).toBe(15);

      await clearGameState();
      expect((await loadGameState(7000)).acclaim).toBe(0);
    });
  });

  describe('notifications.ts', () => {
    it('no-ops safely on web platform', async () => {
      isNativeMock.mockReturnValue(false);
      expect(await requestNotificationPermission()).toBe(false);
      await scheduleMasteryReminder(300, true);
      await cancelMasteryReminder();
      expect(notifCheckMock).not.toHaveBeenCalled();
      expect(notifScheduleMock).not.toHaveBeenCalled();
      expect(notifCancelMock).not.toHaveBeenCalled();
    });

    it('requests permissions, schedules, and cancels on native platform', async () => {
      isNativeMock.mockReturnValue(true);
      notifCheckMock.mockResolvedValue({ display: 'prompt' });
      notifRequestMock.mockResolvedValue({ display: 'granted' });

      expect(await requestNotificationPermission()).toBe(true);
      expect(notifRequestMock).toHaveBeenCalledTimes(1);

      notifCheckMock.mockResolvedValue({ display: 'granted' });
      await scheduleMasteryReminder(120, true);
      expect(notifCancelMock).toHaveBeenCalledWith({
        notifications: [{ id: MASTERY_REMINDER_ID }],
      });
      expect(notifScheduleMock).toHaveBeenCalledTimes(1);

      // Disabled or non-positive/infinite duration cancels without scheduling
      notifScheduleMock.mockClear();
      await scheduleMasteryReminder(120, false);
      await scheduleMasteryReminder(0, true);
      await scheduleMasteryReminder(Infinity, true);
      expect(notifScheduleMock).not.toHaveBeenCalled();
    });
  });

  describe('haptics.ts', () => {
    it('no-ops on web or when disabled, and triggers on native when enabled', async () => {
      isNativeMock.mockReturnValue(false);
      await tapHaptic(true);
      await successHaptic(true);
      expect(hapticsImpactMock).not.toHaveBeenCalled();

      isNativeMock.mockReturnValue(true);
      await tapHaptic(false);
      await successHaptic(false);
      expect(hapticsImpactMock).not.toHaveBeenCalled();
      expect(hapticsNotificationMock).not.toHaveBeenCalled();

      await tapHaptic(true);
      await successHaptic(true);
      expect(hapticsImpactMock).toHaveBeenCalledWith({ style: 'LIGHT' });
      expect(hapticsNotificationMock).toHaveBeenCalledWith({ type: 'SUCCESS' });
    });
  });

  describe('monetization.ts', () => {
    it('provides ethical dev mock monetization service', async () => {
      const service = createMonetizationService();
      expect(service.isMock).toBe(true);
      expect(service.patronPriceLabel).toBe('$4.99');

      const boost = await service.watchRewardedBoost();
      expect(boost).toEqual({ granted: true, durationSec: REWARDED_BOOST_CHUNK_SEC });

      const purchase = await service.purchasePatronPass();
      expect(purchase).toEqual({ purchased: true });

      expect(await service.restorePurchases(false)).toEqual({ patronUnlocked: false });
      expect(await service.restorePurchases(true)).toEqual({ patronUnlocked: true });
    });
  });
});
