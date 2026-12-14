/**
 * Chat presence + typing (Knowly chat features, theme A).
 *
 * Presence and typing ride on Supabase Realtime channels following
 * the live-room pattern in `rooms.ts` (`subscribeToRoom`): presence
 * `track` for who is around, broadcast for the ephemeral typing
 * signal. Two channels: one per open thread
 * (`chat-presence:<threadId>`, presence + typing for that thread)
 * and one global channel (`chat-presence:global`, presence only, so
 * DM rows can show whether a friend has chat open anywhere). There
 * is NO table: presence is live-only by design (Supabase Realtime
 * presence), and last-seen for offline members is a per-device
 * localStorage note (see `recordSeenOnline` / `readLastSeenOnline`)
 * — never presented as a server fact.
 *
 * Graceful degradation (mandatory): when Realtime is unavailable —
 * no client, demo mode, channel error/timeout — every function degrades
 * to "no presence data" (the v1 behaviour: no dots, no typing line)
 * and never throws. The UI hides presence entirely in that state.
 *
 * Typing is rate-limited so the channel is never spammed: a broadcast
 * goes out only on a typing start/stop transition, plus at most one
 * refresh per TYPING_BROADCAST_MIN_INTERVAL_MS while typing continues.
 * A typing entry expires TYPING_IDLE_MS after its last refresh, so a
 * tab that closes mid-sentence stops showing as typing on its own.
 */
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getSocialClient } from "./social-client";
import { getDemoMyId, hasDemoSocial, isDemoSocialActive } from "./demo-social";
import {
  getPrivacyPreferences,
  subscribePrivacyPreferences,
} from "./privacy-preferences";

/** Realtime channel name for one thread's presence + typing. */
export function presenceChannelName(threadId: string): string {
  return `chat-presence:${threadId}`;
}

/**
 * Realtime channel every chat page tracks on, so DM rows can show
 * whether a friend has chat open anywhere — not just in the thread
 * currently on screen. Typing stays on the per-thread channel only;
 * this channel carries presence (online/offline) and nothing else.
 */
export const GLOBAL_PRESENCE_CHANNEL = "chat-presence:global";

/** Broadcast event name for typing state on the presence channel. */
export const TYPING_EVENT = "typing";

/** A typing entry older than this is treated as "stopped typing". */
export const TYPING_IDLE_MS = 5000;

/** Minimum gap between typing broadcasts while typing continues. */
export const TYPING_BROADCAST_MIN_INTERVAL_MS = 2000;

/** One tracked presence entry in a thread (from `channel.presenceState()`). */
export interface PresenceEntry {
  user_id: string;
  display_name?: string;
  /** True while the user is typing in this thread's composer. */
  typing?: boolean;
  /** When this client started tracking (ISO). */
  online_at?: string;
}

/** Presence state keyed by user id. */
export type PresenceMap = Record<string, PresenceEntry>;

/** A user currently typing (broadcast + presence agree on this shape). */
export interface TypingUser {
  user_id: string;
  display_name: string;
}

/**
 * Parse a raw `channel.presenceState()` value into a map keyed by user
 * id. The raw shape is `Record<presenceKey, PresenceEntry[]>` — one
 * array per tracked client (a user with two tabs tracks twice). The
 * last entry per key wins; entries without a string user_id are dropped.
 * Unknown / malformed input parses to an empty map, never throws.
 */
export function parsePresenceState(state: unknown): PresenceMap {
  const out: PresenceMap = {};
  if (!state || typeof state !== "object") return out;
  for (const entries of Object.values(state as Record<string, unknown>)) {
    if (!Array.isArray(entries)) continue;
    for (const raw of entries) {
      if (!raw || typeof raw !== "object") continue;
      const entry = raw as Partial<PresenceEntry>;
      if (typeof entry.user_id !== "string" || entry.user_id.length === 0) continue;
      out[entry.user_id] = {
        user_id: entry.user_id,
        ...(typeof entry.display_name === "string" ? { display_name: entry.display_name } : {}),
        ...(typeof entry.typing === "boolean" ? { typing: entry.typing } : {}),
        ...(typeof entry.online_at === "string" ? { online_at: entry.online_at } : {}),
      };
    }
  }
  return out;
}

/** User ids currently tracked in the thread, in first-seen order. */
export function onlineUserIds(state: PresenceMap): string[] {
  return Object.keys(state);
}

/** True when the user is tracked in this thread's presence channel. */
export function isUserOnline(state: PresenceMap, userId: string): boolean {
  return Object.prototype.hasOwnProperty.call(state, userId);
}

/**
 * Users typing right now from a presence map (entries whose tracked
 * payload says `typing: true`), excluding me. Sorted by user id so the
 * label is stable across syncs.
 */
export function typingUsersFromPresence(state: PresenceMap, myId: string): TypingUser[] {
  return Object.values(state)
    .filter((entry) => entry.typing === true && entry.user_id !== myId)
    .map((entry) => ({
      user_id: entry.user_id,
      display_name: entry.display_name ?? "Someone",
    }))
    .sort((a, b) => a.user_id.localeCompare(b.user_id));
}

/**
 * "Alex is typing…", "Alex and Sam are typing…", "Alex, Sam and 2
 * others are typing…". Null when nobody is typing (render nothing).
 * Names are display names already resolved by the caller.
 */
export function formatTypingLabel(names: string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  const rest = names.length - 2;
  return `${names[0]}, ${names[1]} and ${rest} other${rest === 1 ? "" : "s"} are typing…`;
}

/**
 * Members ordered for the member list: online first, then offline,
 * keeping the caller's order inside each group (stable — the list does
 * not reshuffle on every sync).
 */
export function sortMembersByPresence(
  memberIds: string[],
  onlineIds: ReadonlySet<string> | readonly string[],
): string[] {
  const online = new Set(onlineIds);
  const on: string[] = [];
  const off: string[] = [];
  for (const id of memberIds) (online.has(id) ? on : off).push(id);
  return [...on, ...off];
}

/**
 * Should a typing broadcast go out now? Always on a start/stop
 * transition; while typing continues, at most once per
 * TYPING_BROADCAST_MIN_INTERVAL_MS; while idle after an idle broadcast,
 * never. `lastSent` is the previous broadcast (null = none sent yet).
 * Pure so the debounce rule is unit-tested.
 */
export function shouldSendTypingUpdate(
  isTyping: boolean,
  lastSent: { at: number; typing: boolean } | null,
  now: number,
): boolean {
  if (!lastSent) return isTyping;
  if (isTyping !== lastSent.typing) return true;
  if (!isTyping) return false;
  return now - lastSent.at >= TYPING_BROADCAST_MIN_INTERVAL_MS;
}

/**
 * Drop typing entries older than TYPING_IDLE_MS. Returns the pruned map
 * (a new Map — the input is untouched) so a sweep can tell whether
 * anything expired by comparing sizes.
 */
export function pruneTypingStates(
  typing: ReadonlyMap<string, { user_id: string; display_name: string; at: number }>,
  now: number,
): Map<string, { user_id: string; display_name: string; at: number }> {
  const next = new Map<string, { user_id: string; display_name: string; at: number }>();
  for (const [userId, entry] of typing) {
    if (now - entry.at <= TYPING_IDLE_MS) next.set(userId, entry);
  }
  return next;
}

/* ------------------------------------------------------------------ */
/* Per-device last-seen (localStorage, best-effort — never a server    */
/* fact: Realtime presence only knows who is online right now).        */
/* ------------------------------------------------------------------ */

const LAST_SEEN_KEY_PREFIX = "knowly:chat:last-seen:";

function lastSeenKey(userId: string): string {
  return `${LAST_SEEN_KEY_PREFIX}${userId}`;
}

function storage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Note that I saw this user online (call on presence sync). */
export function recordSeenOnline(userId: string, atIso: string = new Date().toISOString()): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(lastSeenKey(userId), atIso);
  } catch {
    // Private mode / storage blocked: last-seen just stays unknown.
  }
}

/** ISO timestamp of the last time this device saw the user online, if any. */
export function readLastSeenOnline(userId: string): string | null {
  const store = storage();
  if (!store) return null;
  try {
    return store.getItem(lastSeenKey(userId));
  } catch {
    return null;
  }
}

/** "last seen 5m ago" / "last seen yesterday" / "last seen Dec 3". */
export function formatLastSeen(iso: string | null, now = new Date()): string | null {
  if (!iso) return null;
  const seen = new Date(iso);
  if (Number.isNaN(seen.getTime())) return null;
  const diffMs = now.getTime() - seen.getTime();
  if (diffMs < 0) return "last seen just now";
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "last seen just now";
  if (minutes < 60) return `last seen ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24 && seen.toDateString() === now.toDateString()) {
    return `last seen ${hours}h ago`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (seen.toDateString() === yesterday.toDateString()) return "last seen yesterday";
  return `last seen ${seen.toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

/* ------------------------------------------------------------------ */
/* Channel wiring (same shape as rooms.ts `subscribeToRoom`).          */
/* ------------------------------------------------------------------ */

export interface ChatPresenceCallbacks {
  /** Presence sync: the full tracked map for the thread. */
  onPresenceSync?: (state: PresenceMap) => void;
  /** Typing set changed (broadcast + presence agree on this list). */
  onTypingChange?: (typing: TypingUser[]) => void;
  /**
   * The channel errored / timed out: presence is unavailable, so the
   * UI should hide dots and typing (v1 behaviour) rather than show
   * stale state.
   */
  onPresenceUnavailable?: () => void;
}

export interface ChatPresenceSubscription {
  /** Leave the channel (also clears the typing sweep). */
  unsubscribe: () => void;
  /**
   * Report my typing state. Debounced internally (see
   * `shouldSendTypingUpdate`): transitions broadcast at once, steady
   * typing refreshes at most every TYPING_BROADCAST_MIN_INTERVAL_MS.
   * Safe to call on every keystroke.
   */
  setTyping: (isTyping: boolean) => void;
}

function noopSubscription(): ChatPresenceSubscription {
  return { unsubscribe: () => {}, setTyping: () => {} };
}

/**
 * Subscribe to one thread's presence + typing channel. Returns
 * `{ unsubscribe, setTyping }`. The caller owns subscribe/unsubscribe
 * (one channel per open thread, like `subscribeToThread`).
 *
 * Never throws and never crashes the page: demo mode, an unconfigured
 * client, a channel that cannot be created, or a channel error all
 * degrade to the no-op subscription (optionally reporting
 * `onPresenceUnavailable` so the UI hides presence).
 */
export function subscribeToChatPresence(
  threadId: string,
  myId: string,
  displayName: string,
  callbacks: ChatPresenceCallbacks,
): ChatPresenceSubscription {
  // Demo mode must never touch the network (same guard as chat.ts).
  if (hasDemoSocial()) return noopSubscription();
  const client = getSocialClient();
  if (!client) return noopSubscription();
  let channel: RealtimeChannel;
  try {
    channel = client.channel(presenceChannelName(threadId));
  } catch {
    callbacks.onPresenceUnavailable?.();
    return noopSubscription();
  }

  // Typing state, merged from presence payloads and broadcasts. The
  // map holds the last refresh per user; the sweep below expires
  // entries whose owner went quiet (tab closed mid-sentence).
  let typing = new Map<string, { user_id: string; display_name: string; at: number }>();
  let lastSent: { at: number; typing: boolean } | null = null;
  let myTyping = false;

  const emitTyping = () => {
    const users = [...typing.values()]
      .map((entry) => ({ user_id: entry.user_id, display_name: entry.display_name }))
      .sort((a, b) => a.user_id.localeCompare(b.user_id));
    callbacks.onTypingChange?.(users);
  };

  const handleSync = () => {
    let state: PresenceMap = {};
    try {
      state = parsePresenceState(channel.presenceState());
    } catch {
      state = {};
    }
    const now = Date.now();
    let changed = false;
    // Presence payloads carry the typing flag too, so a user who
    // joined after my typing broadcast still sees me typing.
    for (const entry of Object.values(state)) {
      if (entry.user_id === myId) continue;
      if (entry.typing === true) {
        const prev = typing.get(entry.user_id);
        if (!prev || prev.at !== now) {
          typing.set(entry.user_id, {
            user_id: entry.user_id,
            display_name: entry.display_name ?? "Someone",
            at: now,
          });
          changed = true;
        }
      } else if (typing.has(entry.user_id)) {
        typing.delete(entry.user_id);
        changed = true;
      }
    }
    callbacks.onPresenceSync?.(state);
    if (changed) emitTyping();
  };

  const handleTypingBroadcast = (payload: unknown) => {
    if (!payload || typeof payload !== "object") return;
    const event = payload as { user_id?: unknown; display_name?: unknown; typing?: unknown };
    if (typeof event.user_id !== "string" || event.user_id === myId) return;
    if (event.typing === true) {
      typing.set(event.user_id, {
        user_id: event.user_id,
        display_name: typeof event.display_name === "string" ? event.display_name : "Someone",
        at: Date.now(),
      });
    } else if (event.typing === false) {
      typing.delete(event.user_id);
    } else {
      return;
    }
    emitTyping();
  };

  // Reconcile tracking with the showPresence preference, including
  // changes made after subscribing (this tab or another): untrack
  // when it turns off, track when it turns back on — no reconnect.
  let subscribed = false;
  let tracking = false;
  const reconcilePresence = () => {
    if (!subscribed) return;
    const show = getPrivacyPreferences().showPresence;
    try {
      if (show && !tracking) {
        tracking = true;
        void channel.track({
          user_id: myId,
          display_name: displayName,
          typing: myTyping,
          online_at: new Date().toISOString(),
        });
      } else if (!show && tracking) {
        tracking = false;
        void channel.untrack();
      }
    } catch {
      // Tracking failed: presence just stays as it was.
    }
  };
  const unsubscribePrefs = subscribePrivacyPreferences(reconcilePresence);

  try {
    channel
      .on("presence", { event: "sync" }, handleSync)
      .on("presence", { event: "join" }, handleSync)
      .on("presence", { event: "leave" }, handleSync)
      .on("broadcast", { event: TYPING_EVENT }, ({ payload }) => {
        handleTypingBroadcast(payload);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          subscribed = true;
          // Privacy opt-out (audit item 6): appear offline — subscribe
          // to see friends, but never track my own presence.
          reconcilePresence();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          subscribed = false;
          tracking = false;
          callbacks.onPresenceUnavailable?.();
        }
      });
  } catch {
    unsubscribePrefs();
    callbacks.onPresenceUnavailable?.();
    return noopSubscription();
  }

  // Expire typing entries whose owner went quiet without a stop event.
  const sweepTimer =
    typeof setInterval === "function"
      ? setInterval(() => {
          const pruned = pruneTypingStates(typing, Date.now());
          if (pruned.size !== typing.size) {
            typing = pruned;
            emitTyping();
          }
        }, 1000)
      : null;

  const setTyping = (isTyping: boolean) => {
    // Privacy opt-out (audit item 6): never broadcast typing state.
    // (A stop event for an already-sent start is covered by the
    // typing expiry on receivers.)
    if (!getPrivacyPreferences().sendTyping) return;
    const now = Date.now();
    if (!shouldSendTypingUpdate(isTyping, lastSent, now)) return;
    lastSent = { at: now, typing: isTyping };
    // A transition also re-tracks presence, so a user who joins
    // mid-burst sees the typing flag in the presence payload itself.
    // Steady-typing refreshes stay broadcast-only (no track spam).
    const transition = myTyping !== isTyping;
    myTyping = isTyping;
    try {
      void channel.send({
        type: "broadcast",
        event: TYPING_EVENT,
        payload: { user_id: myId, display_name: displayName, typing: isTyping, at: now },
      });
      if (transition && tracking && getPrivacyPreferences().showPresence) {
        void channel.track({
          user_id: myId,
          display_name: displayName,
          typing: isTyping,
          online_at: new Date().toISOString(),
        });
      }
    } catch {
      // Broadcast failed: the indicator just stays stale until expiry.
    }
  };

  return {
    unsubscribe: () => {
      unsubscribePrefs();
      if (sweepTimer !== null) clearInterval(sweepTimer);
      try {
        if (myTyping) {
          void channel.send({
            type: "broadcast",
            event: TYPING_EVENT,
            payload: { user_id: myId, display_name: displayName, typing: false, at: Date.now() },
          });
        }
        void client.removeChannel(channel);
      } catch {
        // Leaving must never throw.
      }
    },
    setTyping,
  };
}

/**
 * Demo mirror for "who is online": the demo has no Realtime, so there
 * is no presence data — the caller renders the v1 member list. Kept as
 * an explicit function (rather than a silent empty map) so the demo
 * path is a deliberate decision, not an accident. Returns the demo
 * user's id when demo data is loaded, else null.
 */
export function demoPresenceMyId(): string | null {
  return getDemoMyId();
}

/** Re-exported for callers that need the demo-active check. */
export async function isPresenceDemoActive(): Promise<boolean> {
  return isDemoSocialActive();
}

export interface GlobalPresenceCallbacks {
  /** Presence sync: the full tracked map for the global channel. */
  onPresenceSync?: (state: PresenceMap) => void;
  /** The channel errored / timed out: hide presence (v1 behaviour). */
  onPresenceUnavailable?: () => void;
}

/**
 * Subscribe to the global presence channel (one per chat page, for
 * the lifetime of the page). Every open chat page tracks here, so the
 * DM list can show online dots for friends with chat open anywhere.
 * No typing on this channel — typing lives on the per-thread channel.
 * Returns an unsubscribe function. Same degradation rules as
 * `subscribeToChatPresence`: demo / no client / channel error all
 * degrade to "no presence data", never throw.
 */
export function subscribeToGlobalChatPresence(
  myId: string,
  displayName: string,
  callbacks: GlobalPresenceCallbacks,
): () => void {
  if (hasDemoSocial()) return () => {};
  const client = getSocialClient();
  if (!client) return () => {};
  let channel: RealtimeChannel;
  try {
    channel = client.channel(GLOBAL_PRESENCE_CHANNEL);
  } catch {
    callbacks.onPresenceUnavailable?.();
    return () => {};
  }

  const emitSync = () => {
    let state: PresenceMap = {};
    try {
      state = parsePresenceState(channel.presenceState());
    } catch {
      state = {};
    }
    callbacks.onPresenceSync?.(state);
  };

  // Same reconciliation as the thread channel: preference changes
  // (this tab or another) untrack/track without a reconnect.
  let subscribed = false;
  let tracking = false;
  const reconcilePresence = () => {
    if (!subscribed) return;
    const show = getPrivacyPreferences().showPresence;
    try {
      if (show && !tracking) {
        tracking = true;
        void channel.track({
          user_id: myId,
          display_name: displayName,
          typing: false,
          online_at: new Date().toISOString(),
        });
      } else if (!show && tracking) {
        tracking = false;
        void channel.untrack();
      }
    } catch {
      // Tracking failed: presence just stays as it was.
    }
  };
  const unsubscribePrefs = subscribePrivacyPreferences(reconcilePresence);

  try {
    channel
      .on("presence", { event: "sync" }, emitSync)
      .on("presence", { event: "join" }, emitSync)
      .on("presence", { event: "leave" }, emitSync)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          subscribed = true;
          // Privacy opt-out (audit item 6): appear offline globally.
          reconcilePresence();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          subscribed = false;
          tracking = false;
          callbacks.onPresenceUnavailable?.();
        }
      });
  } catch {
    unsubscribePrefs();
    callbacks.onPresenceUnavailable?.();
    return () => {};
  }

  return () => {
    unsubscribePrefs();
    try {
      void client.removeChannel(channel);
    } catch {
      // Leaving must never throw.
    }
  };
}
