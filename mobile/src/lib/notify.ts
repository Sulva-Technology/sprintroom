import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import { focusAlarms } from '@/core/focus';
import { rhythmReminders, type Rhythm } from '@/core/rhythms';
import { supabase } from '@/lib/supabase';

const FOCUS_CHANNEL = 'focus';
const DEFAULT_CHANNEL = 'default';
const RHYTHM_CHANNEL = 'rhythms';
const RHYTHM_ID_PREFIX = 'rhythm-';
const FOCUS_IDS_KEY = 'sprintroom.focusAlarmIds';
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
      description: 'Alarms when a focus session is about to end and when it ends',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
    });
    await Notifications.setNotificationChannelAsync(DEFAULT_CHANNEL, {
      name: 'Inbox',
      description: 'Assignments, comments and blockers from your team',
      importance: AndroidImportance.DEFAULT,
    });
    await Notifications.setNotificationChannelAsync(RHYTHM_CHANNEL, {
      name: 'Rhythm reminders',
      description: 'Weekly reminders for the habits you set a time for',
      importance: AndroidImportance.HIGH,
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
 * Hand the focus alarms to the OS. iOS and Android both suspend JavaScript in
 * the background, so this is what makes "time's up" fire on a locked phone.
 * Always clears the previous alarms first, so pause/resume never double-fires.
 */
export async function scheduleFocusAlarms(endsAtMs: number | null, taskTitle: string) {
  await cancelFocusAlarms();
  if (Platform.OS === 'web' || endsAtMs === null) return;
  if (!(await ensureNotificationPermission())) return;

  const ids: string[] = [];
  for (const alarm of focusAlarms(endsAtMs, Date.now())) {
    const id = await Notifications.scheduleNotificationAsync({
      content:
        alarm.kind === 'end'
          ? { title: 'Focus block finished', body: `${taskTitle}: log your progress.`, sound: true, data: { url: '/focus' } }
          : { title: 'One minute left', body: `Almost done with ${taskTitle}`, sound: true, data: { url: '/focus' } },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: alarm.atMs,
        channelId: FOCUS_CHANNEL,
      },
    });
    ids.push(id);
  }
  localStorage.setItem(FOCUS_IDS_KEY, JSON.stringify(ids));
}

export async function cancelFocusAlarms() {
  if (Platform.OS === 'web') return;
  const raw = localStorage.getItem(FOCUS_IDS_KEY);
  localStorage.removeItem(FOCUS_IDS_KEY);
  if (!raw) return;
  try {
    for (const id of JSON.parse(raw) as string[]) {
      await Notifications.cancelScheduledNotificationAsync(id);
    }
  } catch {
    // A corrupt entry just means there is nothing valid to cancel.
  }
}

async function replaceRhythmReminders(rhythms: Rhythm[], askPermission: boolean) {
  const wanted = rhythmReminders(rhythms);
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of pending) {
    if (n.identifier.startsWith(RHYTHM_ID_PREFIX)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  if (wanted.length === 0) return;
  const allowed = askPermission
    ? await ensureNotificationPermission()
    : (await Notifications.getPermissionsAsync()).granted;
  if (!allowed) return;
  for (const r of wanted) {
    await Notifications.scheduleNotificationAsync({
      identifier: `${RHYTHM_ID_PREFIX}${r.weekday}-${r.hour}-${r.minute}`,
      content: { title: 'Rhythm reminder', body: r.body, sound: true, data: { url: '/rhythms' } },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: r.weekday,
        hour: r.hour,
        minute: r.minute,
        channelId: RHYTHM_CHANNEL,
      },
    });
  }
}

let rhythmQueue: Promise<void> = Promise.resolve();

/**
 * Hand every rhythm reminder to the OS as a weekly notification, so they fire
 * with the app closed and no server involved. Calls queue up: two overlapping
 * syncs could otherwise cancel each other's reminders.
 */
export function syncRhythmReminders(rhythms: Rhythm[], { askPermission = false } = {}): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  rhythmQueue = rhythmQueue.then(() => replaceRhythmReminders(rhythms, askPermission)).catch(() => undefined);
  return rhythmQueue;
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
export async function registerForPush(userId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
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
    const { error } = await supabase.rpc('register_mobile_push_token', {
      p_token: token,
      p_platform: Platform.OS,
    });
    if (error) return { ok: false, reason: error.message };
    localStorage.setItem(PUSH_TOKEN_KEY, token);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : 'Could not get a push token. Try again when online.' };
  }
}

/** Stop pushing to this phone (on sign-out), so the next account here doesn't get your inbox. */
export async function unregisterPush() {
  const token = localStorage.getItem(PUSH_TOKEN_KEY);
  localStorage.removeItem(PUSH_TOKEN_KEY);
  if (token) await supabase.from('mobile_push_tokens').delete().eq('token', token);
}

export function isPushRegistered(): boolean {
  return Boolean(localStorage.getItem(PUSH_TOKEN_KEY));
}
