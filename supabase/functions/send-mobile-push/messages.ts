// Pure helpers for send-mobile-push. No Deno or network imports, so the web
// app's Vitest suite can exercise them directly (__tests__/mobile-push.test.ts).

export type PendingNotification = {
  id: string;
  user_id: string;
  type: string;
  body: string | null;
  task_id: string | null;
  actor_id: string | null;
};

export type PushTokenRow = { user_id: string; token: string };

export type ExpoMessage = {
  to: string;
  title: string;
  body: string;
  sound: "default";
  channelId: "default";
  data: { url: string; notificationId: string };
};

export type ExpoTicket =
  | { status: "ok"; id: string }
  | { status: "error"; message?: string; details?: { error?: string } };

/** Same copy as the app's inbox (mobile/src/core/notifications.ts). */
export function notificationTitle(type: string, actorName: string | null | undefined): string {
  const who = actorName?.trim() || "Someone";
  switch (type) {
    case "assigned":
      return `${who} assigned you a task`;
    case "comment":
      return `${who} commented on your task`;
    case "blocked":
      return `${who} marked a task blocked`;
    case "cheer":
      return `${who} cheered you on`;
    case "nudge":
      return `${who} nudged you`;
    case "friend_joined":
      return `${who} is now your accountability friend`;
    default:
      return `${who} updated a task`;
  }
}

/** Same places as the app's inbox (mobile/src/core/notifications.ts). */
function url(n: PendingNotification): string {
  if (["cheer", "nudge", "friend_joined"].includes(n.type)) return "/friends";
  return n.task_id ? `/task/${n.task_id}` : "/inbox";
}

/**
 * One Expo message per (notification, device of its recipient). Tapping it
 * opens the task in the app, or the inbox when the notification has no task.
 */
export function buildMessages(
  notifications: PendingNotification[],
  tokens: PushTokenRow[],
  actorNames: Map<string, string>,
  taskTitles: Map<string, string>,
): ExpoMessage[] {
  const tokensByUser = new Map<string, string[]>();
  for (const t of tokens) {
    const list = tokensByUser.get(t.user_id) ?? [];
    list.push(t.token);
    tokensByUser.set(t.user_id, list);
  }

  const messages: ExpoMessage[] = [];
  for (const n of notifications) {
    const deviceTokens = tokensByUser.get(n.user_id);
    if (!deviceTokens?.length) continue;
    const title = notificationTitle(n.type, n.actor_id ? actorNames.get(n.actor_id) : null);
    const taskTitle = n.task_id ? taskTitles.get(n.task_id) : undefined;
    const detail = n.body && n.body !== taskTitle ? n.body : null;
    const body = [taskTitle, detail].filter(Boolean).join(" · ").slice(0, 180) || "Open SprintRoom to see it.";
    for (const to of deviceTokens) {
      messages.push({
        to,
        title,
        body,
        sound: "default",
        channelId: "default",
        data: { url: url(n), notificationId: n.id },
      });
    }
  }
  return messages;
}

/** Expo accepts at most 100 messages per request. */
export function chunk<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Tokens Expo says are dead (the app was uninstalled or the token rotated).
 * Tickets come back in the same order as the messages sent.
 */
export function deadTokens(sent: ExpoMessage[], tickets: ExpoTicket[]): string[] {
  const dead = new Set<string>();
  tickets.forEach((ticket, i) => {
    if (ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered" && sent[i]) {
      dead.add(sent[i].to);
    }
  });
  return Array.from(dead);
}
