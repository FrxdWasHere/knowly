/**
 * Install-app button tests (#112).
 *
 * iOS has no beforeinstallprompt, so the button used to silently never
 * appear on iPhones. These tests render the button under each context
 * state with renderToStaticMarkup (no jsdom in this repo) and assert
 * which branch renders.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { AppInstallContext, type AppInstallContextValue } from "@/lib/app-install-context";
import { InstallAppButton, IosInstallDialog, IosInstallInstructions } from "./app-install";

function renderButton(value: AppInstallContextValue) {
  return renderToStaticMarkup(
    <AppInstallContext.Provider value={value}>
      <InstallAppButton />
    </AppInstallContext.Provider>,
  );
}

const base: AppInstallContextValue = {
  canInstall: false,
  installed: false,
  isIos: false,
  install: async () => {},
};

describe("InstallAppButton (#112)", () => {
  it("renders nothing when there is no install prompt (non-iOS)", () => {
    expect(renderButton(base)).toBe("");
  });

  it("renders the button on iOS even without beforeinstallprompt", () => {
    const markup = renderButton({ ...base, isIos: true });
    expect(markup).toContain("Install app");
  });

  it("renders nothing on iOS once installed (standalone included)", () => {
    expect(renderButton({ ...base, isIos: true, installed: true })).toBe("");
  });

  it("renders the button when the browser prompt is available", () => {
    const markup = renderButton({ ...base, canInstall: true });
    expect(markup).toContain("Install app");
  });

  it("renders nothing when installed, even with a prompt available", () => {
    expect(renderButton({ ...base, canInstall: true, installed: true })).toBe("");
  });
});

describe("IosInstallDialog (#112)", () => {
  it("explains Share → Add to Home Screen", () => {
    // The Dialog wrapper itself is a Radix portal (renders nothing
    // under renderToStaticMarkup), so the copy is asserted on the
    // extracted instructions component it renders.
    const markup = renderToStaticMarkup(<IosInstallInstructions />);
    expect(markup).toContain("Add to Home Screen");
    expect(markup).toContain("Share");
    expect(markup).toContain("Safari");
  });

  it("renders the dialog trigger tree without the portal content when closed", () => {
    const markup = renderToStaticMarkup(<IosInstallDialog open={false} onOpenChange={() => {}} />);
    expect(markup).not.toContain("Add to Home Screen");
  });
});
