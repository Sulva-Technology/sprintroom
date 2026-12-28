/**
 * Lets the phone sync now and then while the app is closed, so changes made with
 * no signal don't wait for the next time it is opened. The system picks when.
 * Import once at startup: the task must exist before the system asks for it.
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { unreadItems } from '@/api/inbox';
import { announceInbox } from '@/lib/notify';
import { storedUser } from '@/lib/supabase';

import { startOffline, syncNow } from './index';

const TASK = 'sprintroom.sync';

if (Platform.OS !== 'web') {
  TaskManager.defineTask(TASK, async () => {
    const user = storedUser();
    if (!user) return BackgroundTask.BackgroundTaskResult.Success;
    startOffline(user.id);
    const { ok } = await syncNow();
    if (ok) await announceInbox(user.id, unreadItems()).catch(() => undefined);
    return ok ? BackgroundTask.BackgroundTaskResult.Success : BackgroundTask.BackgroundTaskResult.Failed;
  });
}

export async function registerBackgroundSync() {
  if (Platform.OS === 'web') return;
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 30 }).catch(() => undefined);
}
