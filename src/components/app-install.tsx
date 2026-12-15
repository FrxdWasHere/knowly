import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AppInstallContext,
  useAppInstall,
  type AppInstallContextValue,
} from "@/lib/app-install-context";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function isAppInstalled() {
  const tauriWindow = window as Window & { __TAURI_INTERNALS__?: unknown };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone) ||
    Boolean(tauriWindow.__TAURI_INTERNALS__)
  );
}

export function AppInstallProvider({ children }: { children: ReactNode }) {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    const updateInstalled = () => setInstalled(isAppInstalled());
    const userAgent = navigator.userAgent;
    setIsIos(
      /iPad|iPhone|iPod/.test(userAgent) ||
        (/Macintosh/.test(userAgent) && navigator.maxTouchPoints > 1),
    );
    updateInstalled();

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    const displayMode = window.matchMedia("(display-mode: standalone)");
    displayMode.addEventListener("change", updateInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      displayMode.removeEventListener("change", updateInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    setInstallPrompt(null);
    if (choice.outcome === "accepted") setInstalled(true);
  }, [installPrompt]);

  const value = useMemo(
    () => ({ canInstall: Boolean(installPrompt), installed, isIos, install }),
    [installPrompt, installed, isIos, install],
  );

  return <AppInstallContext.Provider value={value}>{children}</AppInstallContext.Provider>;
}

/**
 * The instruction copy itself, without the Dialog wrapper: Radix
 * portals render nothing under renderToStaticMarkup (they wait for
 * mount), so the copy lives here to stay render-testable.
 */
export function IosInstallInstructions() {
  return (
    <>
      <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-6">
        <li>
          Tap the <strong>Share</strong> button in Safari&apos;s toolbar (the square with an arrow
          pointing up).
        </li>
        <li>
          Scroll down and tap <strong>Add to Home Screen</strong>.
        </li>
        <li>
          Tap <strong>Add</strong>. Knowly then opens like an app, full screen and offline.
        </li>
      </ol>
      <p className="text-sm text-muted-foreground">
        Tip: open Knowly in Safari first — the Share button is not available from in-app browsers
        (for example links opened inside another app).
      </p>
    </>
  );
}

/**
 * iOS install instructions (#112): iOS has no beforeinstallprompt, so
 * the only install path is Safari's Share → Add to Home Screen. Kept
 * as its own component so the copy is render-testable without the
 * provider.
 */
export function IosInstallDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add Knowly to your Home Screen</DialogTitle>
          <DialogDescription>
            iPhones install web apps from Safari — there is no install prompt, so it takes three
            taps:
          </DialogDescription>
        </DialogHeader>
        <IosInstallInstructions />
      </DialogContent>
    </Dialog>
  );
}

export function InstallAppButton({ className }: { className?: string }) {
  const { canInstall, installed, isIos, install } = useAppInstall();
  // iOS has no beforeinstallprompt, so the button below opens a
  // "Share → Add to Home Screen" sheet instead (#112).
  const [iosHelpOpen, setIosHelpOpen] = useState(false);

  if (installed) return null;

  if (!canInstall) {
    // iOS never fires beforeinstallprompt — without this branch the
    // button silently never appears on iPhones/iPads (#112).
    if (!isIos) return null;
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={className}
          onClick={() => setIosHelpOpen(true)}
        >
          <Download className="size-4" />
          Install app
        </Button>
        <IosInstallDialog open={iosHelpOpen} onOpenChange={setIosHelpOpen} />
      </>
    );
  }

  const handleInstall = () => {
    void install().catch((error: unknown) => {
      console.error("[PWA] Could not open the install prompt:", error);
      toast.error("Could not open the install prompt", {
        description: "Try the install option in your browser menu instead.",
      });
    });
  };

  return (
    <Button type="button" variant="outline" size="sm" className={className} onClick={handleInstall}>
      <Download className="size-4" />
      Install app
    </Button>
  );
}
