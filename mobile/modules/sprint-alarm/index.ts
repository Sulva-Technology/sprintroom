import { requireOptionalNativeModule, type NativeModule } from 'expo';

export type AlarmAccess = {
  /** `clock` rings like the phone's own clock app. `notifications` is iOS before 26, which can't. */
  engine: 'clock' | 'notifications';
  authorized: boolean;
  /** iOS: the permission prompt hasn't been shown yet. */
  canAsk?: boolean;
  /** Android only. */
  exact?: boolean;
  notifications?: boolean;
  fullScreen?: boolean;
  audible?: boolean;
};
export type AlarmSetting = 'exact' | 'notifications' | 'fullScreen' | 'audible';

declare class SprintAlarmModule extends NativeModule<{ onChange: () => void }> {
  access(): AlarmAccess;
  requestAccess(): Promise<boolean>;
  /** Make `group` exactly these alarms. `items` is JSON; see AlarmItem in src/core/alarms.ts. */
  sync(group: string, items: string): Promise<void>;
  /** Silence `id` if it is ringing and forget its snooze. The alarm itself stays. */
  dismiss(id: string): Promise<void>;
  ringing(): { id: string; title: string } | null;
  snoozed(): Promise<{ id: string; title: string; at: number }[]>;
  /** Android only. */
  openSettings(kind: AlarmSetting): void;
}

/** Null in the browser, where nothing can ring once the tab is closed. */
export default requireOptionalNativeModule<SprintAlarmModule>('SprintAlarm');
