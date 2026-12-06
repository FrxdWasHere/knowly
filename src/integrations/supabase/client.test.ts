/**
 * Item 91: email auth uses PKCE, not the implicit flow.
 *
 * The Supabase client must be created with `flowType: "pkce"` so emailed
 * sign-in / confirmation links carry a single-use `?code=` (exchanged by
 * the client on load) instead of session tokens in the URL fragment.
 * No live Supabase is touched: the client is created against a dummy URL
 * and key, and only its auth configuration is inspected.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("supabase client auth flow (item 91: PKCE, not implicit)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_SUPABASE_URL", "https://dummy.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_dummy");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("creates the auth client with flowType pkce", async () => {
    const { supabase } = await import("./client");
    const flowType = (supabase.auth as unknown as { flowType?: string }).flowType;
    expect(flowType).toBe("pkce");
  });

  it("keeps automatic session detection on, so a ?code= link is exchanged on load", async () => {
    const { supabase } = await import("./client");
    const detect = (supabase.auth as unknown as { detectSessionInUrl?: boolean })
      .detectSessionInUrl;
    expect(detect).toBe(true);
  });
});
