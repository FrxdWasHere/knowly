import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearOnboardingStep, readOnboardingStep, saveOnboardingStep } from "./onboarding-resume";
import {
  hasPendingProfileSync,
  listPendingProfileSyncs,
  queueProfileSync,
  retryQueuedProfileSyncs,
  type QueuedProfileSync,
} from "./profile-sync-queue";
import { installFakeLocalStorage } from "./test-helpers";

let cleanup: () => void;
beforeEach(() => {
  cleanup = installFakeLocalStorage();
});
afterEach(() => cleanup());

describe("onboarding resume", () => {
  it("persists the step, restores it, and clears it on finish", () => {
    expect(readOnboardingStep()).toBeNull();
    saveOnboardingStep(4);
    expect(readOnboardingStep()).toBe(4);
    saveOnboardingStep(7);
    expect(readOnboardingStep()).toBe(7);
    clearOnboardingStep();
    expect(readOnboardingStep()).toBeNull();
  });

  it("ignores garbage instead of resuming to a nonsense step", () => {
    localStorage.setItem("knowly.onboarding-step.v1", "banana");
    expect(readOnboardingStep()).toBeNull();
    localStorage.setItem("knowly.onboarding-step.v1", "-1");
    expect(readOnboardingStep()).toBeNull();
  });
});

function queuedEntry(userId = "user-1"): QueuedProfileSync {
  return {
    userId,
    queuedAt: 1000,
    fields: { display_name: "Fred", avatar_emoji: "📚" },
  };
}

describe("profile-sync queue", () => {
  it("queues a failed sync and reports it pending", () => {
    expect(hasPendingProfileSync()).toBe(false);
    queueProfileSync(queuedEntry());
    expect(hasPendingProfileSync()).toBe(true);
    expect(listPendingProfileSyncs()).toHaveLength(1);
  });

  it("a newer sync for the same user supersedes the older one", () => {
    queueProfileSync(queuedEntry());
    queueProfileSync({
      ...queuedEntry(),
      queuedAt: 2000,
      fields: { display_name: "Freddie", avatar_emoji: "📚" },
    });
    const pending = listPendingProfileSyncs();
    expect(pending).toHaveLength(1);
    expect(pending[0].fields.display_name).toBe("Freddie");
  });

  it("retry drops successes and keeps failures queued", async () => {
    queueProfileSync(queuedEntry("user-1"));
    queueProfileSync(queuedEntry("user-2"));
    const remaining = await retryQueuedProfileSyncs(async (entry) => entry.userId === "user-1");
    expect(remaining).toBe(1);
    expect(listPendingProfileSyncs()[0].userId).toBe("user-2");
  });

  it("an empty queue retries to zero", async () => {
    expect(await retryQueuedProfileSyncs(async () => true)).toBe(0);
  });
});
