/**
 * PopoutButton tests.
 *
 * Mirrors the renderToStaticMarkup approach of app-install.test.tsx
 * (no jsdom in this repo). The button renders on the web and renders
 * nothing on desktop, where Tauri denies `window.open` and the button
 * would be dead.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PopoutButton } from "./popout-button";

function stubWindow(tauri: boolean) {
  vi.stubGlobal(
    "window",
    tauri
      ? {
          location: {
            origin: "http://localhost:1420",
            href: "http://localhost:1420/dashboard",
            search: "",
            hostname: "localhost",
          },
          __TAURI_INTERNALS__: {},
          open: vi.fn(),
        }
      : {
          location: {
            origin: "https://sols-knowly.vercel.app",
            href: "https://sols-knowly.vercel.app/dashboard",
            search: "",
            hostname: "sols-knowly.vercel.app",
          },
          open: vi.fn(),
        },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PopoutButton", () => {
  it("renders an outline button labelled 'Pop out' on the web", () => {
    stubWindow(false);
    const markup = renderToStaticMarkup(<PopoutButton />);
    expect(markup).toContain("Pop out");
    expect(markup).toContain('aria-label="Pop out in a popup window"');
    expect(markup).toContain('title="Open in popup window"');
  });

  it("renders a custom label when given one", () => {
    stubWindow(false);
    const markup = renderToStaticMarkup(<PopoutButton label="Open separately" />);
    expect(markup).toContain("Open separately");
  });

  it("renders nothing on desktop (Tauri denies window.open)", () => {
    stubWindow(true);
    expect(renderToStaticMarkup(<PopoutButton />)).toBe("");
  });

  it("renders nothing inside a popup window (no popping a popup out again)", () => {
    vi.stubGlobal("window", {
      location: {
        origin: "https://sols-knowly.vercel.app",
        href: "https://sols-knowly.vercel.app/decks/abc?popup=1",
        search: "?popup=1",
        hostname: "sols-knowly.vercel.app",
      },
      open: vi.fn(),
    });
    expect(renderToStaticMarkup(<PopoutButton />)).toBe("");
  });
});
