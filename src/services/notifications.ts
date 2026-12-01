import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export const MASTERY_REMINDER_ID = 1001;

export async function requestNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    return false;
  }

  try {
    const current = await LocalNotifications.checkPermissions();
    if (current.display === 'granted') {
      return true;
    }
    const requested = await LocalNotifications.requestPermissions();
    return requested.display === 'granted';
  } catch {
    return false;
  }
}

export async function cancelMasteryReminder(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    await LocalNotifications.cancel({
      notifications: [{ id: MASTERY_REMINDER_ID }],
    });
  } catch {
    // Ignore cancellation failures on unsupported platforms
  }
}

export async function scheduleMasteryReminder(
  secondsUntilFull: number,
  enabled: boolean
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  await cancelMasteryReminder();

  if (!enabled || !Number.isFinite(secondsUntilFull) || secondsUntilFull <= 0) {
    return;
  }

  try {
    const permissions = await LocalNotifications.checkPermissions();
    if (permissions.display !== 'granted') {
      return;
    }

    const triggerAt = new Date(Date.now() + Math.ceil(secondsUntilFull) * 1000);
    await LocalNotifications.schedule({
      notifications: [
        {
          id: MASTERY_REMINDER_ID,
          title: 'Opus — Movement Ready',
          body: 'Your orchestra has reached 100% Mastery and is ready for Premiere.',
          schedule: {
            at: triggerAt,
            allowWhileIdle: true,
          },
          autoCancel: true,
        },
      ],
    });
  } catch {
    // Ignore scheduling failures gracefully
  }
}
