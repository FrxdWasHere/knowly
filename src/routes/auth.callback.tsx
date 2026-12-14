import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAuth } from "@/store/auth-context";
import { useCloudSync } from "@/store/cloud-sync-context";
import { useKnowly } from "@/store/knowly";
import { CloudLoadErrorPanel } from "@/components/cloud-load-error-panel";
import { isCloudOnboardingStateSettled, resolveOnboardingRoute } from "@/lib/post-signin-redirect";
import { NOINDEX_META } from "@/lib/site-metadata";

export const Route = createFileRoute("/auth/callback")({
  ssr: false,
  head: () => ({
    meta: [{ title: "Signing you in — Knowly" }, NOINDEX_META],
  }),
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const { configured, loading, user } = useAuth();
  const { state, hydrated } = useKnowly();
  const { status: cloudStatus, error: cloudError, retry: retryCloudLoad } = useCloudSync();
  const navigate = useNavigate();
  const isAuthenticated = Boolean(user);
  // Item 99: a failed cloud load is not settled — routing on the local
  // flag would guess. "Continue offline" is the explicit opt-in to route
  // on the local flag anyway.
  const [continueOffline, setContinueOffline] = useState(false);
  const cloudSettled =
    isCloudOnboardingStateSettled({
      configured,
      userId: user?.id,
      status: cloudStatus,
    }) || continueOffline;
  // Where this account goes after sign-in. Null while the account's own
  // cloud state is still loading — routing on the local flag before then
  // would send a returning account to onboarding (or a new one past it).
  const postSignInDestination = resolveOnboardingRoute({
    hydrated,
    authenticated: isAuthenticated,
    cloudConfigured: configured,
    cloudSettled,
    onboardingComplete: state.onboardingComplete,
  });
  // SEC-18: never reflect the error_description query param as page
  // text (phishing-text vector); presence only, fixed wording below.
  const callbackError =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("error_description");

  useEffect(() => {
    if (!loading && isAuthenticated && postSignInDestination) {
      void navigate({ to: postSignInDestination, replace: true });
    }
  }, [loading, isAuthenticated, postSignInDestination, navigate]);

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="panel w-full max-w-md space-y-3 p-6 text-center">
        <h1 className="font-display text-xl font-bold">Finishing sign-in</h1>
        {loading || (user && !hydrated) ? (
          <div className="mx-auto size-7 animate-spin rounded-full border-2 border-border border-t-primary" />
        ) : !configured ? (
          <p className="text-sm text-muted-foreground">Supabase isn’t configured for this build.</p>
        ) : callbackError ? (
          <p role="alert" className="text-sm text-destructive">
            The sign-in link could not be verified. Request a new one and try again.
          </p>
        ) : user && cloudStatus === "error" && !continueOffline ? (
          <CloudLoadErrorPanel
            error={cloudError}
            onRetry={retryCloudLoad}
            onContinueOffline={() => setContinueOffline(true)}
          />
        ) : user ? (
          <p className="text-sm text-muted-foreground">Redirecting to Knowly…</p>
        ) : (
          <>
            <p role="alert" className="text-sm text-muted-foreground">
              The sign-in link may have expired or could not be verified.
            </p>
            <Link to="/login" className="font-bold text-primary hover:underline">
              Return to sign in
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
