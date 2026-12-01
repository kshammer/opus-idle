import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

export async function tapHaptic(enabled: boolean): Promise<void> {
  if (!enabled || !Capacitor.isNativePlatform()) {
    return;
  }

  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // Ignore haptic errors on unsupported hardware
  }
}

export async function successHaptic(enabled: boolean): Promise<void> {
  if (!enabled || !Capacitor.isNativePlatform()) {
    return;
  }

  try {
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    // Ignore haptic errors on unsupported hardware
  }
}
