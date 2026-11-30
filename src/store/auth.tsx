import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AuthContext, type AuthContextValue } from "./auth-context";

const configured = Boolean(
  import.meta.env["VITE_SUPABASE_URL"] && import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
);

export function AuthProvider({ children }: { children: ReactNode }) {
  // AuthProvider is rendered by the root route (src/routes/__root.tsx),
  // inside the RouterProvider, so useNavigate is available here. Wiring
  // the post-sign-out navigation here covers every sign-out call site
  // (app shell, account page, login page) with no signature change.
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      return;
    }

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setError(null);
      setLoading(false);
    });

    void supabase.auth
      .getSession()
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
    };
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
    if (authError) throw authError;
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    const { data, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (authError) throw authError;
    return Boolean(data.session);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error: authError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/reset-password`,
    });
    if (authError) throw authError;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const { error: authError } = await supabase.auth.updateUser({ password });
    if (authError) throw authError;
  }, []);

  // Bug-bash-1 bug 6: after sign-out completes, navigate to the homepage.
  // The session is still cleared first via supabase.auth.signOut() (and
  // the onAuthStateChange listener clears local session state); on a
  // sign-out error we throw and stay put so the caller can report it.
  const signOut = useCallback(async () => {
    const { error: authError } = await supabase.auth.signOut();
    if (authError) throw authError;
    void navigate({ to: "/", replace: true });
  }, [navigate]);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured,
      loading,
      session,
      user: session?.user ?? null,
      error,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      updatePassword,
      signOut,
    }),
    [
      loading,
      session,
      error,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      updatePassword,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
