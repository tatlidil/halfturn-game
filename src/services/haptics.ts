import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { settings } from '../meta/profile.ts';

const native = Capacitor.isNativePlatform();
let lastTick = 0;

export const haptic = {
  /** One per painted tile, rate-limited so a fast drag doesn't buzz. */
  tick() {
    if (!settings.haptics || !native) return;
    const now = performance.now();
    if (now - lastTick < 40) return;
    lastTick = now;
    void Haptics.impact({ style: ImpactStyle.Light });
  },
  select() {
    if (!settings.haptics || !native) return;
    void Haptics.selectionChanged();
  },
  nope() {
    if (!settings.haptics || !native) return;
    void Haptics.notification({ type: NotificationType.Warning });
  },
  land() {
    if (!settings.haptics || !native) return;
    void Haptics.impact({ style: ImpactStyle.Medium });
  },
  success() {
    if (!settings.haptics || !native) return;
    void Haptics.notification({ type: NotificationType.Success });
  },
};
