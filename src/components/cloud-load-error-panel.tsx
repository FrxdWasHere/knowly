/**
 * Item 99: shown after sign-in when the account's cloud copy failed to
 * load. Routing on the local onboarding flag here would guess — the flag
 * on this device may belong to the previous account — so the app waits
 * and asks instead:
 *
 * - Retry re-runs the initial cloud load.
 * - Continue offline routes on the local flag as an explicit choice:
 *   the user keeps working with this device's library, and the cloud
 *   copy can still be loaded later from Account & sync.
 */
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CloudLoadErrorPanel({
  error,
  onRetry,
  onContinueOffline,
}: {
  /** The cloud-sync error message, when one was reported. */
  error: string | null;
  onRetry: () => void;
  onContinueOffline: () => void;
}) {
  return (
    <div role="alert" className="space-y-3 text-left">
      <p className="flex items-center gap-3 font-display text-base font-semibold">
        <span className="icon-tile size-10 shrink-0 rounded-xl bg-destructive/10 text-destructive">
          <AlertTriangle className="size-5" aria-hidden />
        </span>
        Couldn&apos;t load your account
      </p>
      <p className="text-sm leading-6 text-muted-foreground">
        Knowly couldn&apos;t reach your cloud copy, so it doesn&apos;t know yet whether you&apos;ve
        finished onboarding. Nothing is lost — your library on this device is untouched.
        {error ? ` (${error})` : ""}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={onRetry}>
          <RefreshCw className="size-4" /> Retry
        </Button>
        <Button variant="ghost" onClick={onContinueOffline}>
          Continue offline
        </Button>
      </div>
    </div>
  );
}
