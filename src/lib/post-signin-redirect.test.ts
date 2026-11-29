import { describe, expect, it } from "vitest";
import { isCloudOnboardingStateSettled, resolveOnboardingRoute } from "./post-signin-redirect";

describe("post-sign-in routing (bug 2: completed account sent to onboarding)", () => {
  it("waits instead of sending a returning account to onboarding while its cloud state is still loading", () => {
    // Bug 2 counterexample: account B completed onboarding in its cloud
    // copy, but this device still holds the default local flag (false) —
    // or the previous account's flag — because the cloud load has not
    // finished. Routing now would send B to /onboarding.
    expect(
      resolveOnboardingRoute({
        hydrated: true,
        authenticated: true,
        cloudConfigured: true,
        cloudSettled: false,
        onboardingComplete: false,
      }),
    ).toBeNull();
  });

  it("waits instead of sending a brand-new account to the dashboard on a stale local flag", () => {
    // Mirror image: a new account signing in on a device whose local flag
    // is still true from the previous account must not skip onboarding.
    expect(
      resolveOnboardingRoute({
        hydrated: true,
        authenticated: true,
        cloudConfigured: true,
        cloudSettled: false,
        onboardingComplete: true,
      }),
    ).toBeNull();
  });

  it("sends a settled account that completed onboarding to the dashboard", () => {
    expect(
      resolveOnboardingRoute({
        hydrated: true,
        authenticated: true,
        cloudConfigured: true,
        cloudSettled: true,
        onboardingComplete: true,
      }),
    ).toBe("/dashboard");
  });

  it("sends a settled new account to onboarding (preservation 3.1)", () => {
    expect(
      resolveOnboardingRoute({
        hydrated: true,
        authenticated: true,
        cloudConfigured: true,
        cloudSettled: true,
        onboardingComplete: false,
      }),
    ).toBe("/onboarding");
  });

  it("routes a local-only user from the local flag — no cloud copy to wait for", () => {
    expect(
      resolveOnboardingRoute({
        hydrated: true,
        authenticated: false,
        cloudConfigured: true,
        cloudSettled: false,
        onboardingComplete: false,
      }),
    ).toBe("/onboarding");
    expect(
      resolveOnboardingRoute({
        hydrated: true,
        authenticated: false,
        cloudConfigured: true,
        cloudSettled: false,
        onboardingComplete: true,
      }),
    ).toBe("/dashboard");
  });

  it("waits while local state is still hydrating", () => {
    expect(
      resolveOnboardingRoute({
        hydrated: false,
        authenticated: true,
        cloudConfigured: true,
        cloudSettled: true,
        onboardingComplete: true,
      }),
    ).toBeNull();
  });

  it("does not wait when Supabase is not configured", () => {
    expect(
      resolveOnboardingRoute({
        hydrated: true,
        authenticated: true,
        cloudConfigured: false,
        cloudSettled: false,
        onboardingComplete: true,
      }),
    ).toBe("/dashboard");
  });
});

describe("isCloudOnboardingStateSettled", () => {
  it("is settled when Supabase is not configured or nobody is signed in", () => {
    expect(
      isCloudOnboardingStateSettled({ configured: false, userId: "user-b", status: "checking" }),
    ).toBe(true);
    expect(
      isCloudOnboardingStateSettled({ configured: true, userId: null, status: "signed-out" }),
    ).toBe(true);
  });

  it("is not settled while the initial cloud load is pending for the signed-in user", () => {
    for (const status of ["signed-out", "checking", "syncing"] as const) {
      expect(isCloudOnboardingStateSettled({ configured: true, userId: "user-b", status })).toBe(
        false,
      );
    }
  });

  it("is settled once the initial load synced or failed (local fallback)", () => {
    for (const status of ["synced", "error"] as const) {
      expect(isCloudOnboardingStateSettled({ configured: true, userId: "user-b", status })).toBe(
        true,
      );
    }
  });
});
