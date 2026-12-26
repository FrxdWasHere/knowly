/**
 * Multi-tab awareness for the main library state (`studyforge.state.v1`).
 *
 * The state blob lives in IndexedDB (see `src/lib/storage.ts`), so the
 * `storage` event — which only fires for `localStorage` writes — can never
 * tell a tab that another tab saved. A `BroadcastChannel` works regardless
 * of the backing store, and it follows the pattern already used for
 * notebooks in `src/lib/notes/tab-sync.ts` (channel `knowly-notes`).
 *
 * One channel per app tab. Every message names the tab that sent it, so a
 * tab never reacts to its own saves. Each autosave carries a strictly
 * increasing stamp; a tab that sees a stamp newer than the one it last
 * wrote (or loaded) knows its in-memory library is stale and can warn the
 * user instead of silently overwriting the other tab's work on its next
 * autosave.
 *
 * Nothing in here reads or writes state: a receiver is only told that
 * another tab saved, and the store decides what to do with that.
 */

/** Channel name for main-state save announcements. */
export const STATE_SYNC_CHANNEL = "knowly-state";

/**
 * Companion key to the state blob: the stamp of the last save. The blob
 * itself carries no version, so a freshly loaded tab reads this key to
 * learn the stamp its copy already includes. It must stay in sync with
 * `STORAGE_KEY` in `src/store/knowly.tsx` (`studyforge.state.v1`).
 */
export const STATE_STAMP_KEY = "studyforge.state.v1.stamp";

export type StateSyncMessage =
  | { type: "ping"; tabId: string }
  | { type: "state-saved"; tabId: string; stamp: number; savedAt: number };

const TAB_ID = Math.random().toString(36).slice(2, 10);

let channel: BroadcastChannel | null = null;
const listeners = new Set<(message: StateSyncMessage) => void>();

function supported(): boolean {
  return typeof window !== "undefined" && typeof window.BroadcastChannel !== "undefined";
}

function handleMessage(event: MessageEvent): void {
  const message = event.data as StateSyncMessage | null;
  if (!message || typeof message !== "object") return;
  // Own writes come back over the channel; ignore them.
  if (message.tabId === TAB_ID) return;
  if (message.type === "ping") return;
  if (message.type !== "state-saved") return;
  if (typeof message.stamp !== "number" || !Number.isFinite(message.stamp)) return;

  for (const listener of listeners) listener(message);
}

function ensureChannel(): BroadcastChannel | null {
  if (!supported()) return null;
  if (!channel) {
    try {
      channel = new window.BroadcastChannel(STATE_SYNC_CHANNEL);
    } catch {
      // WKWebView on the tauri:// origin can throw synchronously from
      // the constructor even when the API exists; tab sync is an
      // enhancement, never a boot dependency.
      return null;
    }
    channel.addEventListener("message", handleMessage);
  }
  return channel;
}

/**
 * Next stamp after `lastStamp` at wall-clock time `now`. Strictly
 * increasing even when two saves land in the same millisecond, and never
 * goes backwards if the clock jumps back — so a newer save is always
 * recognisable as newer. Pure, so the rule is unit-testable.
 */
export function nextStamp(now: number, lastStamp: number): number {
  return Math.max(now, lastStamp + 1);
}

/** True when `incoming` is a save this tab has not seen yet. Pure. */
export function isNewerStamp(incoming: number, known: number): boolean {
  return Number.isFinite(incoming) && incoming > known;
}

/**
 * Reads the persisted stamp key: a finite non-negative integer, or 0 when
 * there is no key yet (a library last saved before stamps existed) or the
 * stored value is garbage. Pure.
 */
export function parseStamp(raw: string | null): number {
  if (raw == null) return 0;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) return 0;
  return value;
}

/** Announce this tab and start listening for other tabs' saves. */
export function initStateTabSync(): void {
  const bus = ensureChannel();
  if (!bus) return;
  bus.postMessage({ type: "ping", tabId: TAB_ID } satisfies StateSyncMessage);
}

/** Another tab saved — handed to the store. Returns an unsubscribe. */
export function subscribeToStateSync(listener: (message: StateSyncMessage) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Broadcast that this tab just saved the library, at the given stamp. */
export function broadcastStateSaved(stamp: number): void {
  ensureChannel()?.postMessage({
    type: "state-saved",
    tabId: TAB_ID,
    stamp,
    savedAt: Date.now(),
  } satisfies StateSyncMessage);
}

/** Stop listening. The channel lives for the tab's lifetime otherwise. */
export function closeStateTabSync(): void {
  listeners.clear();
  channel?.close();
  channel = null;
}
