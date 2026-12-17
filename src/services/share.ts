import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';

/** Opens the system share sheet with plain text. Falls back to the clipboard on the web. */
export async function shareText(text: string): Promise<void> {
  try {
    if (Capacitor.isNativePlatform()) {
      await Share.share({ text });
      return;
    }
    if (navigator.share) {
      await navigator.share({ text });
      return;
    }
    await navigator.clipboard?.writeText(text);
  } catch {
    /* the player closed the sheet */
  }
}
