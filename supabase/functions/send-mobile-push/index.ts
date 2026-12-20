import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

import {
  buildMessages,
  chunk,
  deadTokens,
  type ExpoMessage,
  type ExpoTicket,
  type PendingNotification,
  type PushTokenRow,
} from "./messages.ts";

// Delivers new inbox notifications to the SprintRoom mobile app via Expo push.
//
// Invoked every minute by cron with `Authorization: Bearer <CRON_SECRET>`
// (verify_jwt is off in config.toml). Each run claims unpushed notifications
// from the last 30 minutes by stamping notifications.mobile_pushed_at, so an
// overlapping run can't push the same row twice, then sends one message per
// recipient device. Tokens Expo reports as DeviceNotRegistered are deleted.
//
// EXPO_ACCESS_TOKEN is optional: set it only if "Enhanced push security" is on
// for the Expo project.

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const WINDOW_MS = 30 * 60 * 1000;

function isAuthorized(req: Request) {
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!cronSecret) return false;
  return req.headers.get("Authorization") === `Bearer ${cronSecret}`;
}

async function sendBatch(messages: ExpoMessage[]): Promise<ExpoTicket[]> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(EXPO_PUSH_URL, { method: "POST", headers, body: JSON.stringify(messages) });
  if (!res.ok) {
    console.error("Expo push request failed:", res.status, await res.text());
    return [];
  }
  const json = (await res.json()) as { data?: ExpoTicket[] };
  return json.data ?? [];
}

serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!isAuthorized(req)) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const since = new Date(Date.now() - WINDOW_MS).toISOString();

    // Claim: stamp first and only push the rows this run actually stamped.
    const { data: claimed, error: claimError } = await supabase
      .from("notifications")
      .update({ mobile_pushed_at: new Date().toISOString() })
      .is("mobile_pushed_at", null)
      .gte("created_at", since)
      .select("id, user_id, type, body, task_id, actor_id");

    if (claimError) {
      console.error("Error claiming notifications:", claimError);
      return new Response(JSON.stringify({ error: claimError.message }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const pending = (claimed ?? []) as PendingNotification[];
    if (pending.length === 0) {
      return new Response(JSON.stringify({ sent: 0 }), { headers: { "Content-Type": "application/json" } });
    }

    const userIds = Array.from(new Set(pending.map((n) => n.user_id)));
    const actorIds = Array.from(new Set(pending.map((n) => n.actor_id).filter(Boolean))) as string[];
    const taskIds = Array.from(new Set(pending.map((n) => n.task_id).filter(Boolean))) as string[];

    const [tokensRes, actorsRes, tasksRes] = await Promise.all([
      supabase.from("mobile_push_tokens").select("user_id, token").in("user_id", userIds),
      actorIds.length
        ? supabase.from("profiles").select("id, full_name, email").in("id", actorIds)
        : Promise.resolve({ data: [], error: null }),
      taskIds.length
        ? supabase.from("tasks").select("id, title").in("id", taskIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (tokensRes.error) console.error("Error loading push tokens:", tokensRes.error);

    const actorNames = new Map<string, string>(
      ((actorsRes.data ?? []) as { id: string; full_name: string | null; email: string | null }[]).map((a) => [
        a.id,
        a.full_name || a.email || "Someone",
      ]),
    );
    const taskTitles = new Map<string, string>(
      ((tasksRes.data ?? []) as { id: string; title: string }[]).map((t) => [t.id, t.title]),
    );

    const messages = buildMessages(pending, (tokensRes.data ?? []) as PushTokenRow[], actorNames, taskTitles);

    let sent = 0;
    const dead: string[] = [];
    for (const batch of chunk(messages)) {
      const tickets = await sendBatch(batch);
      sent += tickets.filter((t) => t.status === "ok").length;
      dead.push(...deadTokens(batch, tickets));
    }

    if (dead.length > 0) {
      await supabase.from("mobile_push_tokens").delete().in("token", dead);
    }

    return new Response(JSON.stringify({ claimed: pending.length, sent, removedTokens: dead.length }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("send-mobile-push failed:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
