import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";

// Bug-bash-1 bug 6 exploration (tasks.md 1.6 / 3.6): signing out SHALL
// navigate to the homepage ("/", replace) after the session is cleared,
// and SHALL still clear the session (bugfix.md 3.4).
//
// AuthProvider renders inside the router tree (RootComponent in
// src/routes/__root.tsx), so useNavigate is available to it. The tests
// capture the context value via renderToString (effects do not run there,
// so no real Supabase session restore happens) and invoke signOut
// directly against mocked Supabase + router hooks.

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  signOut: vi.fn(async () => ({ error: null as Error | null })),
  invalidateProbe: vi.fn(),
}));

vi.mock("@/lib/demo-session", () => ({
  DEMO_SESSION_CHANGED_EVENT: "knowly:demo-session-changed",
  clearDemoSocialOnRealAuthEvent: () => {},
  exitDemoSession: () => {},
  isDemoNetworkGateActive: () => false,
}));

vi.mock("@/lib/social/demo-social", () => ({
  getDemoSocial: () => null,
  hasConfiguredAuthSession: async () => false,
  hasResolvedBrokerSession: () => false,
  invalidateConfiguredAuthSessionProbe: mocks.invalidateProbe,
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      signOut: mocks.signOut,
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  },
}));

import { AuthProvider } from "./auth";
import { useAuth, type AuthContextValue } from "./auth-context";

let captured: AuthContextValue | null = null;

function Capture() {
  captured = useAuth();
  return null;
}

function renderAuth(): AuthContextValue {
  captured = null;
  renderToString(createElement(AuthProvider, null, createElement(Capture)));
  if (!captured) throw new Error("AuthProvider did not expose its context value");
  return captured;
}

describe("bug 6: sign out navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockImplementation(async () => ({ error: null }));
  });

  it("navigates to the homepage after sign-out completes", async () => {
    const auth = renderAuth();
    await auth.signOut();
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/", replace: true });
  });

  it("still clears the session via Supabase on sign-out (preservation 3.4)", async () => {
    const auth = renderAuth();
    await auth.signOut();
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });

  it("invalidates the cached broker-session probe so demo re-entry re-asks", async () => {
    const auth = renderAuth();
    await auth.signOut();
    expect(mocks.invalidateProbe).toHaveBeenCalledTimes(1);
  });

  it("SEC-19: sign-out is local-scope and clears locally even when the network fails", async () => {
    mocks.signOut.mockResolvedValue({ error: new Error("sign-out boom") });
    const auth = renderAuth();
    // Never leaves a live session on a shared device: no throw, and
    // navigation home still happens.
    await auth.signOut();
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.invalidateProbe).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledWith({ to: "/", replace: true });
  });
});
