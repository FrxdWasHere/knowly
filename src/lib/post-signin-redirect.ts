import type { CloudSyncStatus } from "@/store/cloud-sync-context";

/**
 * Where a signed-in (or local-only) account goes after sign-in, once the
 * account's own onboarding state is known. Returns null while the decision
 * cannot be made yet — the caller waits instead of guessing.
 */
export type OnboardingRoute = "/dashboard" | "/onboarding";

export function resolveOnboardingRoute(input: {
  /** Local state has hydrated from this device's storage. */
  hydrated: boolean;
  /**
   * A Supabase session exists for the account — or a demo session is
   * active (Alex's demo profile loaded; it counts as signed in, with no
   * cloud copy to wait for).
   */
  authenticated: boolean;
  /** Supabase is configured, so a cloud copy may exist for this account. */
  cloudConfigured: boolean;
  /** The initial cloud load for this account has synced. */
  cloudSettled: boolean;
  /** The local onboarding flag — only trustworthy once the cloud load settled. */
  onboardingComplete: boolean;
}): OnboardingRoute | null {
  if (!input.hydrated) return null;
  // A signed-in account's local flag is the previous account's flag (or the
  // default) until that account's cloud state has loaded. Routing on it
  // would send a returning account to /onboarding, or a new account to the
  // dashboard — so wait for the cloud load to settle first.
  if (input.authenticated && input.cloudConfigured && !input.cloudSettled) return null;
  return input.onboardingComplete ? "/dashboard" : "/onboarding";
}

/**
 * Whether the landing page (/) should bounce an already-signed-in visitor
 * straight into the app, and where. Logged-out visitors stay on the landing
 * page — including a signed-out user whose local workspace is still
 * complete, so signing out never bounces straight back into the dashboard.
 * Returns null while the decision cannot be made yet (auth still loading,
 * local state hydrating, or the signed-in account's cloud state unsettled);
 * the caller waits instead of guessing.
 */
export function resolveLandingRedirect(input: {
  /** The auth session is still loading — we do not know yet if anyone is signed in. */
  authLoading: boolean;
  /** Local state has hydrated from this device's storage. */
  hydrated: boolean;
  /** A Supabase session exists for the account, or a demo session is active. */
  authenticated: boolean;
  /** Supabase is configured, so a cloud copy may exist for this account. */
  cloudConfigured: boolean;
  /** The initial cloud load for this account has synced. */
  cloudSettled: boolean;
  /** The local onboarding flag — only trustworthy once the cloud load settled. */
  onboardingComplete: boolean;
}): OnboardingRoute | null {
  if (input.authLoading || !input.authenticated) return null;
  return resolveOnboardingRoute({
    hydrated: input.hydrated,
    authenticated: input.authenticated,
    cloudConfigured: input.cloudConfigured,
    cloudSettled: input.cloudSettled,
    onboardingComplete: input.onboardingComplete,
  });
}

/**
 * Whether the signing-in account's onboarding state may be read from local
 * state yet. While Supabase is configured and a user is signed in, local
 * state is only trustworthy after the initial cloud load for that user
 * has synced. Local-only users and unconfigured builds have no cloud copy
 * to wait for.
 *
 * Item 99: a FAILED load is NOT settled. The old code counted `error` as
 * settled, so routing fell back to the local onboarding flag — which is
 * the previous account's flag (or the default) on this device — and sent
 * a returning user into onboarding or a new user past it. On error the
 * callers wait and show a Retry / Continue-offline panel instead; only
 * an explicit "continue offline" choice routes on the local flag.
 */
export function isCloudOnboardingStateSettled(input: {
  configured: boolean;
  userId: string | null | undefined;
  status: CloudSyncStatus;
}): boolean {
  if (!input.configured || !input.userId) return true;
  return input.status === "synced";
}
