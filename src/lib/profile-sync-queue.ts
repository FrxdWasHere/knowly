/**
 * Profile-sync queue (report item 144, part 2).
 *
 * Finishing onboarding offline used to leave no server profile row
 * with no retry: the learner stayed blank to friends and leagues.
 * A failed `upsertMyProfile` is now queued in localStorage (the same
 * fields onboarding would have sent) and retried when the user is back
 * online — from the Account page, which shows a visible "profile sync
 * pending" state while anything is queued.
 *
 * The queue holds at most one entry per user: a newer profile sync
 * supersedes an older one, since the fields are a full mirror of local
 * Settings, not a delta.
 */
export const PROFILE_SYNC_QUEUE_KEY = "knowly.profile-sync-queue.v1";

export interface QueuedProfileSync {
  userId: string;
  queuedAt: number;
  fields: {
    display_name: string;
    avatar_emoji: string;
    avatar_image?: string | null;
    grade_level?: string;
    school?: string;
    study_reason?: string;
    focus_subjects?: string[];
    daily_goal?: number;
    onboarding_complete?: boolean;
  };
}

function readQueue(): QueuedProfileSync[] {
  try {
    const raw = localStorage.getItem(PROFILE_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedProfileSync[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedProfileSync[]): void {
  try {
    if (queue.length === 0) localStorage.removeItem(PROFILE_SYNC_QUEUE_KEY);
    else localStorage.setItem(PROFILE_SYNC_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    /* storage disabled — the sync just won't be queued */
  }
}

/** Queues a failed profile sync, replacing any older entry for the same user. */
export function queueProfileSync(entry: QueuedProfileSync): void {
  const queue = readQueue().filter((item) => item.userId !== entry.userId);
  queue.push(entry);
  writeQueue(queue);
}

/** True when any profile sync is waiting for a retry. */
export function hasPendingProfileSync(): boolean {
  return readQueue().length > 0;
}

/** All queued syncs, oldest first. */
export function listPendingProfileSyncs(): QueuedProfileSync[] {
  return readQueue().sort((a, b) => a.queuedAt - b.queuedAt);
}

/**
 * Retries every queued sync with the caller's sync function (which
 * returns true on success). Entries that succeed are dropped; entries
 * that fail stay queued. Returns how many are still pending.
 */
export async function retryQueuedProfileSyncs(
  sync: (entry: QueuedProfileSync) => Promise<boolean>,
): Promise<number> {
  const queue = readQueue();
  const remaining: QueuedProfileSync[] = [];
  for (const entry of queue) {
    let ok = false;
    try {
      ok = await sync(entry);
    } catch {
      ok = false;
    }
    if (!ok) remaining.push(entry);
  }
  writeQueue(remaining);
  return remaining.length;
}
