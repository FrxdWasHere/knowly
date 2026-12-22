import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Knowly 6.0 second-pass audit fixes (22 Dec 2026). Static checks in the
 * same style as the app-shell a11y tests: they pin the exact regressions
 * the audit reproduced, not general style.
 */

const root = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("second-pass audit: onboarding daily-goal slider", () => {
  it("has an accessible name (the visible Label is not associated)", () => {
    const onboarding = read("src/routes/_authenticated/onboarding.tsx");
    const slider = onboarding.match(/<input\s+type="range"[^>]*>/s)?.[0] ?? "";
    expect(slider).toContain("aria-label=");
    expect(slider).toContain("Daily goal");
  });
});

describe("second-pass audit: voice-note unmount cleanup", () => {
  it("revokes the preview object URL via a ref, not stale state", () => {
    const voice = read("src/components/social/chat-voice-note.tsx");
    // The unmount effect runs once; reading previewUrl state there always
    // saw the initial null and leaked the URL.
    expect(voice).toContain("previewUrlRef.current");
    expect(voice).not.toMatch(/useEffect\(\s*\(\) => \(\) => \{[^}]*if \(previewUrl\)/s);
    expect(voice).toContain('recorderRef.current?.state === "recording"');
  });
});

describe("second-pass audit: supabase inventory script", () => {
  it("reports the baseline gap without any database access", () => {
    const out = execFileSync("node", [join(root, "scripts/supabase-inventory.mjs"), "--json"], {
      encoding: "utf8",
    });
    const inventory = JSON.parse(out) as Record<string, string[]>;
    expect(inventory.createdTables).toEqual([
      "share_links",
      "user_app_state",
      "user_app_state_chunks",
    ]);
    expect(inventory.gapTables).toContain("profiles");
    expect(inventory.gapTables).toContain("chat_messages");
    expect(inventory.gapTables).not.toContain("share_links");
    expect(inventory.gapRpcs).toContain("latest_chat_messages_for_threads");
    expect(inventory.realtimeTables).toHaveLength(8);
  });
});
