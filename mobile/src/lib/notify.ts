import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import { focusWarningAt } from '@/core/focus';
import { notificationTitle, notificationUrl, toAnnounce, type InboxNotification } from '@/core/notifications';
import { explainOnlineError } from '@/core/online';
import { db } from '@/lib/supabase';

const FOCUS_CHANNEL = 'focus';
const DEFAULT_CHANNEL = 'default';
const FOCUS_WARNING_KEY = 'sprintroom.focusWarningId';
const ANNOUNCED_KEY = 'sprintroom.announcedInbox';
const PUSH_TOKEN_KEY = 'sprintroom.expoPushToken';

let configured = false;

/** Call once at startup: foreground display rules and Android channels. */
export async function configureNotifications() {
  if (configured || Platform.OS === 'web') return;
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(FOCUS_CHANNEL, {
      name: 'Focus timer',
      description: 'A heads-up one minute before a focus session ends',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
    });
    await Notifications.setNotificationChannelAsync(DEFAULT_CHANNEL, {
      name: 'Inbox',
      description: 'Assignments, comments and blockers from your team, cheers and nudges from friends',
      importance: AndroidImportance.DEFAULT,
    });
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || current.ios?.status === IosAuthorizationStatus.PROVISIONAL) return true;
  if (!current.canAskAgain) return false;
  const next = await Notifications.requestPermissionsAsync();
  return next.granted || next.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

/**
 * The quiet "one minute left" heads-up. The end itself is a real alarm
 * (src/lib/alarms.ts). Clears the previous one first, so pause/resume never
 * double-fires.
 */
export async function scheduleFocusWarning(endsAtMs: number | null, taskTitle: string, durationMinutes: number) {
  await cancelFocusWarning();
  const at = endsAtMs === null ? null : focusWarningAt(endsAtMs, Date.now(), durationMinutes);
  if (Platform.OS === 'web' || at === null) return;
  if (!(await ensureNotificationPermission())) return;
  const id = await Notifications.scheduleNotificationAsync({
    content: { title: 'One minute left', body: `Almost done with ${taskTitle}`, sound: true, data: { url: '/focus' } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: FOCUS_CHANNEL },
  });
  localStorage.setItem(FOCUS_WARNING_KEY, id);
}

export async function cancelFocusWarning() {
  const id = localStorage.getItem(FOCUS_WARNING_KEY);
  localStorage.removeItem(FOCUS_WARNING_KEY);
  if (id && Platform.OS !== 'web') await Notifications.cancelScheduledNotificationAsync(id);
}

function easProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return Constants.easConfig?.projectId ?? extra?.eas?.projectId;
}

/**
 * Register this device for inbox push. Stores the Expo push token in
 * mobile_push_tokens through register_mobile_push_token(); the
 * send-mobile-push edge function delivers new inbox items to it.
 * Returns a reason string when push is unavailable, so Settings can say why.
 */
export async function registerForPush(): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (Platform.OS === 'web') return { ok: false, reason: 'Push is only available in the iOS and Android apps.' };
  if (!Device.isDevice) return { ok: false, reason: 'Push needs a physical device, not a simulator.' };
  await configureNotifications();
  if (!(await ensureNotificationPermission())) {
    return { ok: false, reason: 'Notifications are turned off for SprintRoom in your phone settings.' };
  }
  const projectId = easProjectId();
  if (!projectId) return { ok: false, reason: 'This build has no EAS project id yet (run `eas init`).' };

  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    // The RPC also moves the token off any previous account on this phone.
    const { error } = await db.rpc('register_mobile_push_token', {
      p_token: token,
      p_platform: Platform.OS,
    });
    if (error) return { ok: false, reason: explainOnlineError(error.message) };
    localStorage.setItem(PUSH_TOKEN_KEY, token);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: explainOnlineError(e instanceof Error ? e.message : 'Could not get a push token.') };
  }
}

/** Stop pushing to this phone (on sign-out), so the next account here doesn't get your inbox. */
export async function unregisterPush() {
  const token = localStorage.getItem(PUSH_TOKEN_KEY);
  localStorage.removeItem(PUSH_TOKEN_KEY);
  if (token) await db.from('mobile_push_tokens').delete().eq('token', token);
}

export function isPushRegistered(): boolean {
  return Boolean(localStorage.getItem(PUSH_TOKEN_KEY));
}

/**
 * Show inbox items that have just reached this phone. Needs no push service:
 * it runs when a sync brings something new, with the app open or closed. Quiet
 * when real push is on, which would say it twice.
 */
export async function announceInbox(userId: string, items: (InboxNotification & { actor_name: string | null })[]) {
  if (Platform.OS === 'web') return;
  // Per account: someone else signing in here starts from their own newest item.
  const [who, since] = (localStorage.getItem(ANNOUNCED_KEY) ?? '').split('|');
  const next = toAnnounce(items, who === userId && since ? since : null, Date.now());
  const marker = `${userId}|${next.since}`;
  if (localStorage.getItem(ANNOUNCED_KEY) === marker) return;
  // Before any await, so two syncs in a row can't both announce it.
  localStorage.setItem(ANNOUNCED_KEY, marker);
  if (isPushRegistered() || next.announce.length === 0) return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  await configureNotifications();
  for (const n of next.announce) {
    await Notifications.scheduleNotificationAsync({
      content: { title: notificationTitle(n.type, n.actor_name), body: n.body ?? '', sound: true, data: { url: notificationUrl(n) ?? '/inbox' } },
      trigger: { channelId: DEFAULT_CHANNEL },
    });
  }
}
