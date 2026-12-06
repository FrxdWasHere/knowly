/**
 * iOS install sheet helpers (report item 149, part 1).
 *
 * iPhone users get no install hint: there is no beforeinstallprompt on
 * iOS, so the only route is the guided "Share → Add to Home Screen"
 * flow. The sheet itself lives in `src/components/ios-install-sheet.tsx`;
 * this module holds the pure, testable bits: when to show it, and the
 * per-device dismissal so it never nags twice.
 */
export const IOS_INSTALL_SHEET_DISMISSED_KEY = "knowly.ios-install-sheet.dismissed.v1";

/** True on iPhone/iPad (including iPadOS reporting as Macintosh). */
export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export function wasIosInstallSheetDismissed(): boolean {
  try {
    return localStorage.getItem(IOS_INSTALL_SHEET_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissIosInstallSheet(): void {
  try {
    localStorage.setItem(IOS_INSTALL_SHEET_DISMISSED_KEY, "1");
  } catch {
    /* storage disabled — the sheet may show again */
  }
}

/**
 * Whether the sheet should be offered: an iOS device, not already
 * installed (standalone / `navigator.standalone`), and not dismissed.
 */
export function shouldShowIosInstallSheet(input: {
  isIos: boolean;
  installed: boolean;
  dismissed: boolean;
}): boolean {
  return input.isIos && !input.installed && !input.dismissed;
}

/** The guided steps shown in the sheet. */
export const IOS_INSTALL_STEPS = [
  {
    step: 1,
    title: "Tap Share",
    detail: "In Safari, tap the Share button in the toolbar (the square with an arrow).",
  },
  {
    step: 2,
    title: "Add to Home Screen",
    detail: "Scroll down the share sheet and tap “Add to Home Screen”.",
  },
  {
    step: 3,
    title: "Tap Add",
    detail: "Tap Add in the top-right. Knowly appears on your home screen like any app.",
  },
] as const;
