import { describe, expect, it } from "vitest";
import {
  INITIAL_APP_STATUS,
  appStatusReducer,
  offlineBannerText,
  shouldShowUpdateToast,
} from "./app-status";
import {
  IOS_INSTALL_STEPS,
  dismissIosInstallSheet,
  isIosDevice,
  shouldShowIosInstallSheet,
  wasIosInstallSheetDismissed,
} from "./ios-install";
import { installFakeLocalStorage } from "./test-helpers";

describe("app status (update prompt + offline banner)", () => {
  it("starts online with no update ready", () => {
    expect(INITIAL_APP_STATUS.offline).toBe(false);
    expect(shouldShowUpdateToast(INITIAL_APP_STATUS)).toBe(false);
    expect(offlineBannerText(INITIAL_APP_STATUS)).toBeNull();
  });

  it("going offline shows the banner; coming back clears it", () => {
    const offline = appStatusReducer(INITIAL_APP_STATUS, { type: "went-offline" });
    expect(offlineBannerText(offline)).toBe("You're offline — changes will sync when you're back.");
    const online = appStatusReducer(offline, { type: "went-online" });
    expect(offlineBannerText(online)).toBeNull();
  });

  it("an update shows the toast until dismissed", () => {
    const ready = appStatusReducer(INITIAL_APP_STATUS, { type: "update-ready" });
    expect(shouldShowUpdateToast(ready)).toBe(true);
    const dismissed = appStatusReducer(ready, { type: "update-dismissed" });
    expect(shouldShowUpdateToast(dismissed)).toBe(false);
  });

  it("a newer update re-shows the toast after a dismissal", () => {
    const dismissed = appStatusReducer(
      appStatusReducer(INITIAL_APP_STATUS, { type: "update-ready" }),
      { type: "update-dismissed" },
    );
    const again = appStatusReducer(dismissed, { type: "update-ready" });
    expect(shouldShowUpdateToast(again)).toBe(true);
  });
});

describe("iOS install sheet", () => {
  it("detects iPhones and iPadOS-as-Mac", () => {
    expect(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)", 0)).toBe(false);
    expect(isIosDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0)).toBe(false);
  });

  it("shows only on iOS, not installed, not dismissed", () => {
    expect(shouldShowIosInstallSheet({ isIos: true, installed: false, dismissed: false })).toBe(
      true,
    );
    expect(shouldShowIosInstallSheet({ isIos: true, installed: true, dismissed: false })).toBe(
      false,
    );
    expect(shouldShowIosInstallSheet({ isIos: true, installed: false, dismissed: true })).toBe(
      false,
    );
    expect(shouldShowIosInstallSheet({ isIos: false, installed: false, dismissed: false })).toBe(
      false,
    );
  });

  it("dismissal persists per device", () => {
    const cleanup = installFakeLocalStorage();
    try {
      expect(wasIosInstallSheetDismissed()).toBe(false);
      dismissIosInstallSheet();
      expect(wasIosInstallSheetDismissed()).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("the sheet has the three Share steps", () => {
    expect(IOS_INSTALL_STEPS).toHaveLength(3);
    expect(IOS_INSTALL_STEPS[0].title).toBe("Tap Share");
    expect(IOS_INSTALL_STEPS[1].title).toBe("Add to Home Screen");
  });
});
