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
      // Non-modal by design (it never blocks studying and must not
      // steal focus when it appears), so it is a labelled region,
      // not a dialog: claiming dialog semantics without focus
      // management misleads assistive tech about what Tab will do.
      role="region"
      aria-label="Install Knowly on your iPhone"
      className="panel fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md p-6 shadow-float sm:inset-x-auto sm:right-4 sm:w-[26rem]"
    >
      <div className="flex items-start gap-3">
        <span className="icon-tile size-11 shrink-0 rounded-2xl bg-primary/10 text-primary">
          <Smartphone className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-semibold tracking-[-0.01em]">
            Install Knowly on your iPhone
          </p>
          <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
            Add it to your home screen — it opens full-screen, works offline, and your library stays
            on your device.
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install help"
          className="hit-44 grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-paper hover:bg-surface-2"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <ol className="mt-3 space-y-2">
        {IOS_INSTALL_STEPS.map((item) => (
          <li key={item.step} className="flex items-start gap-3 text-[13px] leading-5">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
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
