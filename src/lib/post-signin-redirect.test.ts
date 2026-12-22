import { describe, expect, it } from "vitest";
import {
  hasStoredAuthHint,
  isCloudOnboardingStateSettled,
  resolveLandingRedirect,
  resolveOnboardingRoute,
} from "./post-signin-redirect";

describe("hasStoredAuthHint (splash-vs-marketing hint while auth restores)", () => {
  it("detects a stored Supabase session token key", () => {
    expect(hasStoredAuthHint(["knowly.state.v1", "sb-abc123-auth-token"])).toBe(true);
  });

  it("is false for signed-out storage, so marketing renders immediately", () => {
    expect(hasStoredAuthHint(["knowly.state.v1", "knowly.demo-social.v1"])).toBe(false);
    expect(hasStoredAuthHint([])).toBe(false);
    expect(hasStoredAuthHint(["sb-auth-token", "other-auth-token"])).toBe(false);
  });
});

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

  it("is settled once the initial load synced", () => {
    expect(
      isCloudOnboardingStateSettled({ configured: true, userId: "user-b", status: "synced" }),
    ).toBe(true);
  });

  it("is NOT settled when the initial load failed (item 99: a failed load must not route on the local flag)", () => {
    // A failed load used to count as settled, so routing fell back to the
    // local onboarding flag — the previous account's flag on this device —
    // sending a returning account to onboarding or a new account past it.
    // On error the callers wait and show Retry / Continue offline instead.
    expect(
      isCloudOnboardingStateSettled({ configured: true, userId: "user-b", status: "error" }),
    ).toBe(false);
  });
});

describe("resolveLandingRedirect (signed-in visitor skips the landing page)", () => {
  const settledSignedIn = {
    authLoading: false,
    hydrated: true,
    authenticated: true,
    cloudConfigured: true,
    cloudSettled: true,
    cloudFailed: false,
  };

  it("sends a signed-in account that completed onboarding straight to the dashboard", () => {
    expect(resolveLandingRedirect({ ...settledSignedIn, onboardingComplete: true })).toBe(
      "/dashboard",
    );
  });

  it("sends a signed-in account that has not onboarded to onboarding", () => {
    expect(resolveLandingRedirect({ ...settledSignedIn, onboardingComplete: false })).toBe(
      "/onboarding",
    );
  });

  it("waits while auth is still loading — we do not know yet if anyone is signed in", () => {
    expect(
      resolveLandingRedirect({ ...settledSignedIn, authLoading: true, onboardingComplete: true }),
    ).toBeNull();
  });

  it("waits while local state is hydrating", () => {
    expect(
      resolveLandingRedirect({ ...settledSignedIn, hydrated: false, onboardingComplete: true }),
    ).toBeNull();
  });

  it("goes straight to the dashboard while sync is still running when onboarding is complete locally (Fred, 22 Dec 2026)", () => {
    // The old rule waited for status "synced", so a slow, offline, or
    // failed cloud load trapped a signed-in user on the marketing page.
    // Sync continues in the background and AppPage re-checks onboarding
    // once the account state lands.
    expect(
      resolveLandingRedirect({ ...settledSignedIn, cloudSettled: false, onboardingComplete: true }),
    ).toBe("/dashboard");
    expect(
      resolveLandingRedirect({
        ...settledSignedIn,
        cloudSettled: false,
        cloudFailed: true,
        onboardingComplete: true,
      }),
    ).toBe("/dashboard");
  });

  it("waits only when onboarding is incomplete locally and the cloud state is still loading (bug 2)", () => {
    expect(
      resolveLandingRedirect({
        ...settledSignedIn,
        cloudSettled: false,
        onboardingComplete: false,
      }),
    ).toBeNull();
  });

  it("sends a signed-in account to /login when the cloud load failed and onboarding is incomplete locally", () => {
    // /login owns the Retry / Continue-offline panel; the landing page
    // must not strand a signed-in user in front of a "Sign in" button.
    expect(
      resolveLandingRedirect({
        ...settledSignedIn,
        cloudSettled: false,
        cloudFailed: true,
        onboardingComplete: false,
      }),
    ).toBe("/login");
  });

  it("routes a demo session (no cloud copy to wait for) straight to the dashboard", () => {
    expect(
      resolveLandingRedirect({
        authLoading: false,
        hydrated: true,
        authenticated: true,
        cloudConfigured: true,
        // isCloudOnboardingStateSettled is true with no user id.
        cloudSettled: true,
        cloudFailed: false,
        onboardingComplete: true,
      }),
    ).toBe("/dashboard");
  });

  it("keeps a logged-out visitor on the landing page", () => {
    expect(
      resolveLandingRedirect({
        ...settledSignedIn,
        authenticated: false,
        onboardingComplete: false,
      }),
    ).toBeNull();
  });

  it("keeps a just-signed-out user on the landing page even though the local workspace is complete", () => {
    // Sign-out clears the session but not the local workspace, so the local
    // flag stays true. Bouncing on it would send the user straight back
    // into the dashboard and make sign-out look broken.
    expect(
      resolveLandingRedirect({
        ...settledSignedIn,
        authenticated: false,
        onboardingComplete: true,
      }),
    ).toBeNull();
  });
});
