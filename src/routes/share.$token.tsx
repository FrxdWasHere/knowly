import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BookOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NOINDEX_META } from "@/lib/site-metadata";
import { SharedResourceView } from "@/components/share/shared-resource-view";
import { isValidShareIdentifier, readSharedResource } from "@/lib/share-links";
import type { SharedResource } from "@/lib/share-content";
import { useAuth } from "@/store/auth-context";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; resource: SharedResource }
  | { status: "unavailable"; reason: "unconfigured" | "not-found" }
  | { status: "error" };

export const Route = createFileRoute("/share/$token")({
  head: () => ({
    meta: [
      { title: "Shared learning resource — Knowly" },
      {
        name: "description",
        content: "View a learning resource shared with you on Knowly.",
      },
      NOINDEX_META,
    ],
  }),
  component: SharedResourcePage,
});

function SharedResourcePage() {
  const { token } = Route.useParams();
  const { configured, loading: authLoading, user } = useAuth();
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    if (!isValidShareIdentifier(token)) {
      setState({ status: "unavailable", reason: "not-found" });
      return () => {
        active = false;
      };
    }
    if (authLoading) return;

    setState({ status: "loading" });
    void readSharedResource(token)
      .then((result) => {
        if (!active) return;
        if (result.status === "ready") {
          setState({ status: "ready", resource: result.resource });
        } else if (result.status === "unavailable") {
          setState({ status: "unavailable", reason: result.reason });
        } else {
          setState({ status: "error" });
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("[Sharing] Could not load shared resource:", error);
        setState({ status: "error" });
      });

    return () => {
      active = false;
    };
  }, [authLoading, token, user?.id]);

  if (state.status === "ready") {
    return <SharedResourceView resource={state.resource} shareId={token} />;
  }

  return (
    <main className="relative grid min-h-screen place-items-center bg-background px-5 py-10">
      <div aria-hidden className="dot-grid-soft pointer-events-none absolute inset-0" />
      <section
        aria-live="polite"
        className="panel anim-fade-up relative w-full max-w-md p-8 text-center shadow-float sm:p-10"
      >
        <p className="eyebrow">Shared with you</p>
        <div className="icon-tile mx-auto mt-5 size-14 bg-primary/10 text-primary">
          {state.status === "loading" ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <BookOpen className="size-5" />
          )}
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold tracking-tight">
          {state.status === "loading"
            ? "Opening shared resource…"
            : state.status === "error"
              ? "Could not open this resource"
              : state.status === "unavailable" && state.reason === "unconfigured"
                ? "Sharing isn’t set up here"
                : "This link isn’t available"}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {state.status === "loading"
            ? "Checking the link and its access settings."
            : state.status === "error"
              ? "There was a problem connecting to Knowly. Check your connection and try again."
              : state.status === "unavailable" && state.reason === "unconfigured"
                ? "This copy of Knowly doesn’t have sharing configured, so shared links can’t be opened. Ask the person who shared it to open it in a Knowly install with sharing set up."
                : "The link may have been removed, or access may be restricted to invited Knowly accounts. If you were invited, use the confirmed email address on your Knowly account."}
        </p>
        {state.status === "unavailable" &&
          state.reason !== "unconfigured" &&
          configured &&
          !user && (
            <Button asChild size="lg" className="press mt-6">
              <Link to="/login">Sign in to check access</Link>
            </Button>
          )}
        {state.status === "error" && (
          <Button
            size="lg"
            className="press mt-6"
            variant="outline"
            onClick={() => window.location.reload()}
          >
            Try again
          </Button>
        )}
      </section>
    </main>
  );
}
