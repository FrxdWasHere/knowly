import { describe, expect, it } from "vitest";
import { isChunkLoadError, resolveErrorHomeHref } from "./error-home";

describe("resolveErrorHomeHref", () => {
  it("sends a signed-in user crashing on Friends to the dashboard", () => {
    expect(resolveErrorHomeHref({ pathname: "/friends", hasSupabaseSession: true })).toBe(
      "/dashboard",
    );
  });

  it("sends demo and local-account users to the dashboard", () => {
    expect(resolveErrorHomeHref({ pathname: "/friends", hasDemoSession: true })).toBe("/dashboard");
    expect(resolveErrorHomeHref({ pathname: "/dashboard", hasLocalState: true })).toBe(
      "/dashboard",
    );
  });

  it("sends a signed-out visitor on a public page to the landing page", () => {
    expect(resolveErrorHomeHref({ pathname: "/" })).toBe("/");
    expect(resolveErrorHomeHref({ pathname: "/login" })).toBe("/");
    expect(resolveErrorHomeHref({})).toBe("/");
  });

  it("treats a crash on an in-app route as inside the app even without storage signals", () => {
    expect(resolveErrorHomeHref({ pathname: "/friends" })).toBe("/dashboard");
    expect(resolveErrorHomeHref({ pathname: "/decks/abc" })).toBe("/dashboard");
  });
});

describe("isChunkLoadError", () => {
  it("recognises stale-bundle chunk failures", () => {
    expect(
      isChunkLoadError(
        new Error("Failed to fetch dynamically imported module: /assets/friends.js"),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new Error("Importing a module script failed."))).toBe(true);
    const named = new Error("Loading chunk 42 failed");
    named.name = "ChunkLoadError";
    expect(isChunkLoadError(named)).toBe(true);
  });

  it("does not match ordinary render errors", () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of null"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});
