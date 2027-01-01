import { AppPreferences } from '../types/opencode';

export type NotificationEventKind = 'agent_done' | 'permission' | 'question' | 'error';

let sharedAudioCtx: AudioContext | null = null;

export function triggerHapticFeedback(enabled: boolean, pattern: number | number[] = 50): void {
  if (!enabled || typeof navigator === 'undefined') return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore unsupported vibration errors
  }
}

export function playNotificationChime(
  enabled: boolean,
  kind: 'done' | 'prompt' | 'error' = 'done'
): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    const ctx = sharedAudioCtx;
    const now = ctx.currentTime;

    const notes =
      kind === 'error'
        ? [330, 240]
        : kind === 'prompt'
          ? [523.25, 659.25]
          : [587.33, 880];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.09 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.18);
    });
  } catch {
    // ignore WebAudio restrictions
  }
}

export function notifyUserEvent(
  preferences: AppPreferences,
  event: {
    kind: NotificationEventKind;
    title: string;
    body: string;
  }
): void {
  const isEnabled =
    (event.kind === 'agent_done' && preferences.notifyAgentDone) ||
    (event.kind === 'permission' && preferences.notifyPermissions) ||
    (event.kind === 'question' && preferences.notifyQuestions) ||
    (event.kind === 'error' && preferences.notifyErrors);

  if (!isEnabled) return;

  const vibePattern =
    event.kind === 'error' ? [60, 50, 80] : event.kind === 'permission' ? [45, 35, 45] : 50;
  triggerHapticFeedback(preferences.hapticEnabled !== false, vibePattern);

  const chimeKind =
    event.kind === 'error' ? 'error' : event.kind === 'agent_done' ? 'done' : 'prompt';
  playNotificationChime(Boolean(preferences.soundEnabled), chimeKind);

  if (typeof Notification === 'undefined') return;
  const resolvedBody = preferences.messagePreviews
    ? event.body
    : event.kind === 'agent_done'
      ? 'Görev tamamlandı.'
      : event.kind === 'permission'
        ? 'Onayınız bekleniyor.'
        : event.kind === 'question'
          ? 'Yanıtınız bekleniyor.'
          : 'Bir işlem hatası oluştu.';

  try {
    if (Notification.permission === 'granted') {
      new Notification(event.title, { body: resolvedBody });
    }
  } catch {
    // ignore Notification errors inside WebView/iframe
  }
}
