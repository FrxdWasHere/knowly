import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AuthContext, type AuthContextValue } from "./auth-context";
import {
  DEMO_SESSION_CHANGED_EVENT,
  clearDemoSocialOnRealAuthEvent,
  exitDemoSession,
  isDemoNetworkGateActive,
} from "@/lib/demo-session";
import {
  getDemoSocial,
  hasConfiguredAuthSession,
  hasResolvedBrokerSession,
  invalidateConfiguredAuthSessionProbe,
} from "@/lib/social/demo-social";

/** Client password floor (SEC-18); the server policy may be stricter. */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * Map raw Supabase auth errors to generic, non-enumerating messages
 * (SEC-18/SEC-38). Raw messages can confirm whether an email exists
 * and leak backend detail into toasts.
 */
export function friendlyAuthError(error: unknown): Error {
  const message = error instanceof Error ? error.message : "";
  if (/invalid login credentials/i.test(message)) {
    return new Error("Email or password is incorrect.");
  }
  if (/email not confirmed/i.test(message)) {
    return new Error("Confirm your email first — check your inbox for the link.");
  }
  if (/already registered|already exists/i.test(message)) {
    return new Error("That email cannot be used to create an account. Try signing in instead.");
  }
  if (/password/i.test(message) && /(short|weak|length|characters)/i.test(message)) {
    return new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (/rate limit|too many/i.test(message)) {
    return new Error("Too many attempts — wait a moment and try again.");
  }
  if (/network|fetch/i.test(message)) {
    return new Error("Could not reach the sign-in service. Check your connection and try again.");
  }
  return new Error("Authentication failed. Try again.");
}

const configured = Boolean(
  import.meta.env["VITE_SUPABASE_URL"] && import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
);

/**
 * Custom URL scheme the desktop app handles for email auth links
 * (bug-bash-2 #2). The Tauri side registers it (`tauri.conf.json >
 * plugins > deep-link > desktop.schemes`) and routes `knowly://auth/*`
 * into the app window, so a confirmation / reset link re-opens the app
 * instead of signing in a throwaway system-browser copy.
 */
export const DESKTOP_AUTH_SCHEME = "knowly";

/**
 * Whether this is the Tauri desktop webview. Deliberately stricter than
 * `isDesktopEnvironment` in `src/lib/share-url.ts`: that one also treats
 * plain localhost as desktop, which is right for share links but wrong
 * here — a regular browser on localhost must keep an http(s) redirect,
 * or the emailed link would be a dead `knowly://` URL.
 */
export function isDesktopApp(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
}

/**
 * Email redirect target for sign-up confirmation and password reset.
 * Desktop uses `knowly://auth/callback` / `knowly://auth/reset-password`;
 * the web keeps the current origin. With no window (SSR) the bare path
 * is returned so callers can still build a URL.
 */
export function getEmailAuthRedirectUrl(path: "/auth/callback" | "/auth/reset-password"): string {
  if (isDesktopApp()) return `${DESKTOP_AUTH_SCHEME}://${path.slice(1)}`;
  if (typeof window === "undefined") return path;
  return `${window.location.origin}${path}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // AuthProvider is rendered by the root route (src/routes/__root.tsx),
  // inside the RouterProvider, so useNavigate is available here. Wiring
  // the post-sign-out navigation here covers every sign-out call site
  // (app shell, account page, login page) with no signature change.
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Demo signed-in mode: a stored demo dataset with nobody signed in.
  // The dataset can appear/disappear in this tab (hatch load, demo
  // sign-out) without a Supabase event, so the loaders dispatch
  // DEMO_SESSION_CHANGED_EVENT and we re-read localStorage on it.
  const [demoTick, setDemoTick] = useState(0);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const refresh = () => setDemoTick((tick) => tick + 1);
    window.addEventListener(DEMO_SESSION_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(DEMO_SESSION_CHANGED_EVENT, refresh);
  }, []);
  const demoProfile = useMemo(
    () => (session ? null : (getDemoSocial()?.me ?? null)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, demoTick],
  );
  const isDemoSession = !loading && session === null && demoProfile !== null;

  // Demo network gate: while a demo dataset is stored with no stored
  // Supabase session, do not touch Supabase at all (getSession /
  // onAuthStateChange can refresh a token over the network, and the
  // demo must not connect). Exiting the demo bumps demoTick, which
  // re-runs this effect and initialises auth then; entering the demo
  // tears the subscription down and clears the flag with it.
  const authInitializedRef = useRef(false);
  useEffect(() => {
    if (!configured) {
      setLoading(false);
      return;
    }
    if (authInitializedRef.current) return;
    // A resolved broker session lifts the gate by itself, even when
    // seeding its token into localStorage failed and the gate's
    // local scan still sees no token. Keying the lift off the local
    // copy alone re-entered this branch on every demoTick bump —
    // the cached probe kept answering "found", ticking forever
    // without ever initialising auth.
    if (isDemoNetworkGateActive() && !hasResolvedBrokerSession()) {
      setSession(null);
      setLoading(false);
      // A broker-backed session (framed preview) has no local auth
      // token for the gate's scan to find. Probe the configured
      // storage once: a hit records the resolved broker session,
      // and bumping demoTick re-runs this effect with the gate
      // lifted so auth initialises and restores that session
      // through the brokered storage — the real account wins.
      // Outside a framed preview the probe is a no-op and ordinary
      // demo browsing stays network-free.
      let cancelled = false;
      void hasConfiguredAuthSession().then((found) => {
        if (found && hasResolvedBrokerSession() && !cancelled) {
          setDemoTick((tick) => tick + 1);
        }
      });
      return () => {
        cancelled = true;
      };
    }
    authInitializedRef.current = true;

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setError(null);
      setLoading(false);
      // The session ended (or a broker token failed to restore):
      // forget the cached broker probe, or its stale positive would
      // block demo re-entry for the rest of the page load.
      if (
        _event === "SIGNED_OUT" ||
        (_event === "INITIAL_SESSION" && !nextSession && hasResolvedBrokerSession())
      ) {
        invalidateConfiguredAuthSessionProbe();
      }
      // Item 96: a real sign-in or sign-out ends any demo dataset on this
      // device — otherwise Alex's fake friends and chats come back the
      // next time nobody is signed in.
      clearDemoSocialOnRealAuthEvent(_event);
    });

    // SEC-19: an expired stored session plus an unreachable backend
    // used to block boot for ~25s. Race getSession against a timeout;
    // the auth-state listener still applies the session if it lands
    // late, so this only stops the spinner, never the sign-in.
    const sessionTimeout = new Promise<never>((_resolve, reject) => {
      window.setTimeout(() => reject(new Error("session restore timed out")), 8000);
    });
    void Promise.race([supabase.auth.getSession(), sessionTimeout])
      .then(({ data, error: sessionError }) => {
        if (!active) return;
        if (sessionError) {
          console.error("[Auth] Could not restore session:", sessionError);
          setError("Could not restore your sign-in session. Please try signing in again.");
        } else {
          setSession(data.session);
        }
        setLoading(false);
      })
      .catch((sessionError: unknown) => {
        if (!active) return;
        console.error("[Auth] Could not restore session:", sessionError);
        setError("Could not restore your sign-in session. Please try signing in again.");
        setLoading(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
      // The flag must track the subscription's lifetime: entering the
      // demo unsubscribes via this cleanup, and a stale `true` would
      // block re-subscribing after leaving the demo — a later
      // password sign-in would then never update `user`.
      authInitializedRef.current = false;
    };
    // demoTick: re-check the gate when the demo session starts/ends.
  }, [demoTick]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });
    if (authError) throw friendlyAuthError(authError);
    // Apply the returned session directly; the auth listener remains
    // the source for later events, but sign-in must not depend on it.
    if (data.session) {
      setSession(data.session);
      setLoading(false);
    }
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    const { data, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: getEmailAuthRedirectUrl("/auth/callback") },
    });
    if (authError) throw friendlyAuthError(authError);
    return Boolean(data.session);
  }, []);

  const resendConfirmationEmail = useCallback(async (email: string) => {
    const { error: authError } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: getEmailAuthRedirectUrl("/auth/callback") },
    });
    if (authError) throw friendlyAuthError(authError);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error: authError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: getEmailAuthRedirectUrl("/auth/reset-password"),
    });
    // Enumeration-safe: reset requests report success either way; only
    // network/rate-limit failures surface, generically.
    if (authError && /rate limit|too many|network|fetch/i.test(authError.message)) {
      throw friendlyAuthError(authError);
    }
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
    }
    const { error: authError } = await supabase.auth.updateUser({ password });
    if (authError) throw friendlyAuthError(authError);
  }, []);

  // Bug-bash-1 bug 6: after sign-out completes, navigate to the homepage.
  // The session is still cleared first via supabase.auth.signOut() (and
  // the onAuthStateChange listener clears local session state); on a
  // sign-out error we throw and stay put so the caller can report it.
  // Demo sessions have no Supabase session to sign out of: signing out
  // ends the demo (clears the demo dataset) and returns to the plain
  // signed-out landing page. The local library is untouched, exactly
  // like signing out of a real account.
  const signOut = useCallback(async () => {
    if (isDemoSession) {
      exitDemoSession();
      void navigate({ to: "/", replace: true });
      return;
    }
    // SEC-19: local scope only (global sign-out kicked every device),
    // and if the network call fails, still clear the local session —
    // on a shared device "sign out" must never leave a live session.
    const { error: authError } = await supabase.auth.signOut({ scope: "local" });
    if (authError) {
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        // Local storage clear below is the last resort.
      }
      try {
        for (const key of Object.keys(window.localStorage)) {
          if (key.startsWith("sb-") && key.endsWith("-auth-token")) {
            window.localStorage.removeItem(key);
          }
        }
      } catch {
        // Storage unavailable; navigation still proceeds.
      }
      setSession(null);
    }
    // Session ended: forget any cached broker-session probe so a
    // later demo entry re-asks instead of trusting the stale
    // positive (the SIGNED_OUT listener does the same; this covers
    // sign-outs where that event never lands).
    invalidateConfiguredAuthSessionProbe();
    void navigate({ to: "/", replace: true });
  }, [navigate, isDemoSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured,
      loading,
      session,
      user: session?.user ?? null,
      isDemoSession,
      demoProfile,
      error,
      signInWithEmail,
      signUpWithEmail,
      resendConfirmationEmail,
      sendPasswordReset,
      updatePassword,
      signOut,
    }),
    [
      loading,
      session,
      isDemoSession,
      demoProfile,
      error,
      signInWithEmail,
      signUpWithEmail,
      resendConfirmationEmail,
      sendPasswordReset,
      updatePassword,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
