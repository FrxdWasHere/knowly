/**
 * Chat notifications (report item #82) — opt-in OS notifications for DMs
 * and @mentions.
 *
 * Chat used to be in-app toasts only: close the tab or switch apps and a
 * friend's message arrived in total silence. This module adds the OS side:
 * when the tab is in the background, a granted notification shows the
 * message as a system notification (via the Notification API) alongside
 * the in-app toast. Opt-in, and mentions-only by default, so it never
 * spams.
 *
 * Scope note: the Notification API only fires while the app is open (even
 * backgrounded). Reaching a fully closed tab needs a service worker plus a
 * push subscription and a server-side sender — that is the remaining half
 * of feature #137, not built here: it needs VAPID keys and an edge
 * function, which cannot be provisioned from this repo alone. What this
 * module builds is the client-side delivery + preference half, which the
 * `subscribeToNewMessages` path feeds while the app is open.
 */
import { useCallback, useState } from "react";

export const CHAT_NOTIFICATION_PREFS_KEY = "knowly.chat-notifications.v1";

export interface ChatNotificationPreferences {
  /** The user opted in to OS notifications for chat. Default false. */
  enabled: boolean;
  /** Only @mentions notify, not every DM/group message. Default true. */
  mentionsOnly: boolean;
}

export const DEFAULT_CHAT_NOTIFICATION_PREFERENCES: ChatNotificationPreferences = {
  enabled: false,
  mentionsOnly: true,
};

/** Reads the stored preferences, defensively — a bad blob repairs to defaults. */
export function getChatNotificationPreferences(): ChatNotificationPreferences {
  try {
    if (typeof window === "undefined") return { ...DEFAULT_CHAT_NOTIFICATION_PREFERENCES };
    const raw = window.localStorage.getItem(CHAT_NOTIFICATION_PREFS_KEY);
    if (!raw) return { ...DEFAULT_CHAT_NOTIFICATION_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<ChatNotificationPreferences>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : false,
      mentionsOnly: typeof parsed.mentionsOnly === "boolean" ? parsed.mentionsOnly : true,
    };
  } catch {
    return { ...DEFAULT_CHAT_NOTIFICATION_PREFERENCES };
  }
}

/** Persists preferences. Never throws (a full localStorage must not break chat). */
export function saveChatNotificationPreferences(prefs: ChatNotificationPreferences): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(CHAT_NOTIFICATION_PREFS_KEY, JSON.stringify(prefs));
  } catch (err) {
    console.warn("[Chat notifications] Could not save preferences:", err);
  }
}

/** True when this browser can show OS notifications at all. */
export function isChatNotificationSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    typeof window.Notification !== "undefined"
  );
}

export type ChatNotificationPermission = NotificationPermission | "unsupported";

/** Current permission, or "unsupported" when the browser has no Notification API. */
export function getChatNotificationPermission(): ChatNotificationPermission {
  if (!isChatNotificationSupported()) return "unsupported";
  return window.Notification.permission;
}

/**
 * Asks the browser for notification permission. Returns "unsupported"
 * when the browser has no Notification API. Never throws.
 */
export async function requestChatNotificationPermission(): Promise<ChatNotificationPermission> {
  if (!isChatNotificationSupported()) return "unsupported";
  try {
    return await window.Notification.requestPermission();
  } catch (err) {
    console.warn("[Chat notifications] Permission request failed:", err);
    return window.Notification.permission;
  }
}

/**
 * The pure gate: should this message become an OS notification? The
 * foreground case is covered by the in-app toast, so notifications only
 * fire while the tab is hidden; mentions-only mode suppresses
 * non-mentions. Kept pure so the rule is unit-testable.
 */
export function shouldShowChatNotification(input: {
  prefs: ChatNotificationPreferences;
  permission: ChatNotificationPermission;
  mentioned: boolean;
  documentHidden: boolean;
}): boolean {
  if (!input.prefs.enabled) return false;
  if (input.permission !== "granted") return false;
  if (!input.documentHidden) return false;
  if (input.prefs.mentionsOnly && !input.mentioned) return false;
  return true;
}

/**
 * Shows one OS notification. Clicking it focuses the window and runs
 * `onClick` (the chat page opens the thread). Returns false when nothing
 * was shown (unsupported, or the constructor threw).
 */
export function showChatNotification(input: {
  title: string;
  body: string;
  tag: string;
  onClick?: () => void;
}): boolean {
  if (!isChatNotificationSupported()) return false;
  try {
    const notification = new window.Notification(input.title, {
      body: input.body,
      tag: input.tag,
    });
    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // Focusing is best-effort.
      }
      input.onClick?.();
      notification.close();
    };
    return true;
  } catch (err) {
    console.warn("[Chat notifications] Could not show notification:", err);
    return false;
  }
}

/**
 * The one-call entry point for the chat page: reads the stored
 * preferences and the live permission/tab state, applies the gate, and
 * shows the OS notification when it passes. Returns true when a
 * notification was shown.
 */
export function notifyChatMessage(input: {
  title: string;
  body: string;
  threadId: string;
  mentioned: boolean;
  onClick?: () => void;
}): boolean {
  const prefs = getChatNotificationPreferences();
  const permission = getChatNotificationPermission();
  const documentHidden = typeof document !== "undefined" ? document.hidden : false;
  if (
    !shouldShowChatNotification({ prefs, permission, mentioned: input.mentioned, documentHidden })
  ) {
    return false;
  }
  return showChatNotification({
    title: input.title,
    body: input.body,
    tag: `knowly-chat:${input.threadId}`,
    onClick: input.onClick,
  });
}

/**
 * Reactive preferences for the Settings page. Writes through to storage
 * on every change.
 */
export function useChatNotificationPreferences(): [
  ChatNotificationPreferences,
  (patch: Partial<ChatNotificationPreferences>) => void,
] {
  const [prefs, setPrefs] = useState<ChatNotificationPreferences>(getChatNotificationPreferences);
  const update = useCallback((patch: Partial<ChatNotificationPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveChatNotificationPreferences(next);
      return next;
    });
  }, []);
  return [prefs, update];
}
