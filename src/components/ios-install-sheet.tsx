/**
 * iOS install sheet (report item 149).
 *
 * iOS has no beforeinstallprompt, so iPhone users never discover the
 * install path. This is the guided "Share → Add to Home Screen" sheet,
 * shown once on iOS devices that haven't installed the app and haven't
 * dismissed it. It is a dismissible card, not a modal — it never
 * blocks studying — and the dismissal persists per device.
 */
import { useEffect, useState } from "react";
import { Share, Smartphone, X } from "lucide-react";
import { useAppInstall } from "@/lib/app-install-context";
import {
  IOS_INSTALL_STEPS,
  dismissIosInstallSheet,
  shouldShowIosInstallSheet,
  wasIosInstallSheetDismissed,
} from "@/lib/ios-install";
import { Button } from "@/components/ui/button";

export function IosInstallSheet() {
  const { isIos, installed } = useAppInstall();
  const [dismissed, setDismissed] = useState(() => wasIosInstallSheetDismissed());
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(shouldShowIosInstallSheet({ isIos, installed, dismissed }));
  }, [isIos, installed, dismissed]);

  if (!visible) return null;

  const dismiss = () => {
    dismissIosInstallSheet();
    setDismissed(true);
  };

  return (
    <div
      role="dialog"
      aria-label="Install Knowly on your iPhone"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md rounded-2xl border-[3px] border-border bg-surface p-4 shadow-[6px_6px_0_0_var(--shadow-ink)] sm:inset-x-auto sm:right-4 sm:w-[26rem]"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/25">
          <Smartphone className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-bold">Install Knowly on your iPhone</p>
          <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
            Add it to your home screen — it opens full-screen, works offline, and your library stays
            on your device.
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install help"
          className="hit-44 grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"
        >
          <X className="size-4" />
        </button>
      </div>
      <ol className="mt-3 space-y-2">
        {IOS_INSTALL_STEPS.map((item) => (
          <li key={item.step} className="flex items-start gap-3 text-[13px] leading-5">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
              {item.step}
            </span>
            <span>
              <span className="font-semibold">{item.title} — </span>
              {item.detail}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Share className="size-3.5" aria-hidden />
        In Safari, the Share button is in the toolbar at the bottom.
      </p>
      <div className="mt-3 flex justify-end">
        <Button size="sm" variant="outline" onClick={dismiss}>
          Got it
        </Button>
      </div>
    </div>
  );
}
