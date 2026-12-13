/**
 * Privacy preferences (FOSS compliance audit, item 6 — data minimization).
 *
 * The social layer used to broadcast presence, typing, read receipts,
 * activity-feed events and league XP with no user control. These toggles
 * are the opt-outs. They live in localStorage (per device, like the chat
 * notification preferences) because the settings that must be honoured
 * before any network call cannot wait for the app-state store to hydrate,
 * and because they describe this device's behaviour, not the account.
 *
 * Defaults preserve the previous behaviour (everything on) so nobody's
 * social features silently change; turning one off stops this device
 * sending that signal. Read receipts are reciprocal in effect: with
 * receipts off, this device never tells the server a thread was read, so
 * friends stop seeing "Seen" from you (your own unread counts still work
 * from the local marker).
 */

export const PRIVACY_PREFS_KEY = "knowly.privacy.v1";

export interface PrivacyPreferences {
  /** Broadcast online presence to friends. Default true. */
  showPresence: boolean;
  /** Broadcast "typing…" in chat. Default true. */
  sendTyping: boolean;
  /** Send read receipts ("Seen") to the server. Default true. */
  sendReadReceipts: boolean;
  /** Log study milestones to the friends activity feed. Default true. */
  shareActivity: boolean;
  /** Sync weekly XP into the friends league. Default true. */
  joinLeagues: boolean;
}

export const DEFAULT_PRIVACY_PREFERENCES: PrivacyPreferences = {
  showPresence: true,
  sendTyping: true,
  sendReadReceipts: true,
  shareActivity: true,
  joinLeagues: true,
};

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Reads the stored preferences, defensively — a bad blob repairs to defaults. */
export function getPrivacyPreferences(): PrivacyPreferences {
  try {
    if (typeof window === "undefined") return { ...DEFAULT_PRIVACY_PREFERENCES };
    const raw = window.localStorage.getItem(PRIVACY_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PRIVACY_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<PrivacyPreferences>;
    return {
      showPresence: boolOr(parsed.showPresence, true),
      sendTyping: boolOr(parsed.sendTyping, true),
      sendReadReceipts: boolOr(parsed.sendReadReceipts, true),
      shareActivity: boolOr(parsed.shareActivity, true),
      joinLeagues: boolOr(parsed.joinLeagues, true),
    };
  } catch {
    return { ...DEFAULT_PRIVACY_PREFERENCES };
  }
}

/**
 * Persists preferences and reports whether the write landed.
 * Never throws (a full localStorage must not break chat), but a
 * failed write returns false so callers do not display an opt-out
 * as saved when the effective preference never changed. On success
 * same-tab listeners are notified; other tabs hear the storage
 * event.
 */
export function savePrivacyPreferences(prefs: PrivacyPreferences): boolean {
  try {
    if (typeof window === "undefined") return false;
    window.localStorage.setItem(PRIVACY_PREFS_KEY, JSON.stringify(prefs));
  } catch (err) {
    console.warn("[Privacy preferences] Could not save preferences:", err);
    return false;
  }
  notifyPrivacyPreferencesChanged();
  return true;
}

const PRIVACY_PREFS_EVENT = "knowly:privacy-preferences-changed";

function notifyPrivacyPreferencesChanged(): void {
  try {
    window.dispatchEvent(new Event(PRIVACY_PREFS_EVENT));
  } catch {
    // Notification is best-effort; storage remains the source of truth.
  }
}

/**
 * Subscribe to preference changes from this tab (save) and other
 * tabs (storage event). The callback receives the freshly read
 * preferences. Returns an unsubscribe function.
 */
export function subscribePrivacyPreferences(
  callback: (prefs: PrivacyPreferences) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const onLocal = () => callback(getPrivacyPreferences());
  const onStorage = (event: StorageEvent) => {
    if (event.key === PRIVACY_PREFS_KEY || event.key === null) {
      callback(getPrivacyPreferences());
    }
  };
  window.addEventListener(PRIVACY_PREFS_EVENT, onLocal);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(PRIVACY_PREFS_EVENT, onLocal);
    window.removeEventListener("storage", onStorage);
  };
}
