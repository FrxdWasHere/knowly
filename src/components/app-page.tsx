import { useNavigate } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/store/auth-context";
import { useCloudSync } from "@/store/cloud-sync-context";
import { useKnowly } from "@/store/knowly";
import { isCloudOnboardingStateSettled, resolveOnboardingRoute } from "@/lib/post-signin-redirect";
import { isPopupWindow } from "@/lib/popout";
import { AppShell } from "./app-shell";

export function AppPage({ children }: { children: ReactNode }) {
  const { state, hydrated } = useKnowly();
  const { configured, user, isDemoSession } = useAuth();
  const { status: cloudStatus } = useCloudSync();
  const navigate = useNavigate();

  useEffect(() => {
    // For a signed-in account, the local flag is the previous account's (or
    // the default) until that account's cloud state has loaded. Wait for it
    // instead of pushing a returning account into onboarding — or a new
    // account past it. Local-only users have no cloud copy to wait for.
    const destination = resolveOnboardingRoute({
      hydrated,
      authenticated: Boolean(user) || isDemoSession,
      cloudConfigured: configured,
      cloudSettled: isCloudOnboardingStateSettled({
        configured,
        userId: user?.id,
        status: cloudStatus,
      }),
      onboardingComplete: state.onboardingComplete,
    });
    if (destination === "/onboarding") {
      // A pop-out window inherits the main window's already-completed
      // onboarding; never redirect it away from its content (a redirect
      // loop if the popup itself can't complete onboarding). If the user
      // is genuinely not onboarded, the popup shows the normal page.
      if (!isPopupWindow()) {
        const returnTo = `${window.location.pathname}${window.location.search}`;
        navigate({ to: "/onboarding", search: { returnTo }, replace: true });
      }
    }
  }, [hydrated, user, isDemoSession, configured, cloudStatus, state.onboardingComplete, navigate]);

  if (!hydrated) {
    return (
      <div
        className="grid min-h-screen place-items-center"
        role="status"
        aria-busy="true"
        aria-label="Loading your study space"
      >
        <div className="flex flex-col items-center gap-4">
          <div
            aria-hidden="true"
            className="size-8 animate-spin rounded-full border-2 border-border border-t-primary"
          />
          <p className="text-sm text-muted-foreground">Loading your study space…</p>
        </div>
      </div>
    );
  }

  // Authenticated routes always render the full shell. A `shared-<token>`
  // id in the URL is a viewer copy already saved in the user's library
  // (see ensureModuleCopy / ensureDeckCopy in
  // src/components/share/shared-resource-view.tsx) — opening it from the
  // library must not show the limited shared view. The limited view is
  // only ever rendered by the share route itself, which passes its own
  // `sharedView` prop to AppShell.
  return <AppShell>{children}</AppShell>;
}
