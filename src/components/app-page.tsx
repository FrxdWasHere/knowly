import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, type ReactNode } from "react";
import { useAuth } from "@/store/auth-context";
import { useCloudSync } from "@/store/cloud-sync-context";
import { useKnowly } from "@/store/knowly";
import { isCloudOnboardingStateSettled, resolveOnboardingRoute } from "@/lib/post-signin-redirect";
import { downloadModuleJson, markModuleComplete } from "@/lib/module-actions";
import type { SharedModuleTool } from "@/lib/shared-view-tools";
import { AppShell, type SharedDeckTool } from "./app-shell";
import { toast } from "sonner";

export function AppPage({ children }: { children: ReactNode }) {
  const { state, hydrated, updateModuleProgress, recordSession } = useKnowly();
  const { configured, user, isDemoSession } = useAuth();
  const { status: cloudStatus } = useCloudSync();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (router) => router.location.pathname });
  const search = useRouterState({ select: (router) => router.location.searchStr });
  const sharedDeckId = useMemo(() => {
    const pathDeckId = pathname.match(/^\/(?:study|arena|decks)\/([^/]+)/)?.[1];
    const searchParams = new URLSearchParams(search);
    const deckId = pathDeckId ?? searchParams.get("deckId") ?? searchParams.get("deck");
    return deckId?.startsWith("shared-") ? deckId : undefined;
  }, [pathname, search]);

  const sharedModuleId = useMemo(() => {
    const moduleId = pathname.match(/^\/modules\/([^/]+)(?:\/print)?\/?$/)?.[1];
    return moduleId?.startsWith("shared-") ? moduleId : undefined;
  }, [pathname]);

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
    if (destination === "/onboarding" && !sharedDeckId && !sharedModuleId) {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      navigate({ to: "/onboarding", search: { returnTo }, replace: true });
    }
  }, [hydrated, user, isDemoSession, configured, cloudStatus, state.onboardingComplete, sharedDeckId, sharedModuleId, navigate]);

  if (!hydrated) {
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="size-8 animate-spin rounded-full border-2 border-border border-t-primary" />
      </div>
    );
  }

  if (!sharedDeckId && !sharedModuleId) return <AppShell>{children}</AppShell>;

  if (sharedModuleId) {
    const openModuleTool = (tool: SharedModuleTool) => {
      switch (tool) {
        case "details":
          void navigate({ to: "/modules/$moduleId", params: { moduleId: sharedModuleId } });
          break;
        case "print":
          void navigate({
            to: "/modules/$moduleId/print",
            params: { moduleId: sharedModuleId },
          });
          break;
        case "export": {
          const module = state.modules.find((m) => m.id === sharedModuleId);
          if (!module) {
            toast.error("This module isn't in your library yet.");
            return;
          }
          void downloadModuleJson(module);
          break;
        }
        case "complete": {
          const module = state.modules.find((m) => m.id === sharedModuleId);
          if (!module) {
            toast.error("This module isn't in your library yet.");
            return;
          }
          markModuleComplete(module, { updateModuleProgress, recordSession });
          break;
        }
      }
    };

    return (
      <AppShell sharedView={{ kind: "module", moduleId: sharedModuleId, onNavigate: openModuleTool }}>
        {children}
      </AppShell>
    );
  }

  // Reached only when sharedModuleId is unset, so the combined guard above
  // means sharedDeckId is set here; the explicit check narrows it for TS.
  if (!sharedDeckId) return <AppShell>{children}</AppShell>;

  const openTool = (tool: SharedDeckTool) => {
    switch (tool) {
      case "details":
        void navigate({ to: "/decks/$deckId", params: { deckId: sharedDeckId } });
        break;
      case "study":
        void navigate({
          to: "/study/$deckId",
          params: { deckId: sharedDeckId },
          search: { part: undefined, stageId: undefined, activityId: undefined },
        });
        break;
      case "arena":
        void navigate({ to: "/arena/$deckId", params: { deckId: sharedDeckId } });
        break;
      case "review":
        void navigate({ to: "/review", search: { deck: sharedDeckId } });
        break;
      case "weak-spots":
        void navigate({ to: "/review", search: { deck: sharedDeckId, mode: "weak" } });
        break;
      case "cram":
        void navigate({ to: "/cram", search: { deckId: sharedDeckId } });
        break;
      case "quiz":
        void navigate({ to: "/quiz", search: { deckId: sharedDeckId } });
        break;
      case "exam":
        void navigate({ to: "/exam", search: { deckId: sharedDeckId } });
        break;
      case "print":
        void navigate({ to: "/print", search: { deckId: sharedDeckId } });
        break;
      case "cards":
        void navigate({ to: "/cards", search: { deckId: sharedDeckId } });
        break;
    }
  };

  return (
    <AppShell sharedView={{ kind: "deck", deckId: sharedDeckId, onNavigate: openTool }}>
      {children}
    </AppShell>
  );
}
