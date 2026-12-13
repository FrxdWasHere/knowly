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

/** Persists preferences. Never throws (a full localStorage must not break chat). */
export function savePrivacyPreferences(prefs: PrivacyPreferences): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(PRIVACY_PREFS_KEY, JSON.stringify(prefs));
  } catch (err) {
    console.warn("[Privacy preferences] Could not save preferences:", err);
  }
}
