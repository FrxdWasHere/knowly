import { createContext, useContext } from "react";
import type { Session, User } from "@supabase/supabase-js";
import type { SocialProfile } from "@/lib/social/types";

export interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  /**
   * True when a demo dataset is loaded and nobody is signed in: the app
   * treats the demo user (Alex Rivera) as the signed-in user — no login
   * prompts, friends/chat served from the local demo blob. There is no
   * Supabase session behind this; it is purely local (see
   * src/lib/demo-session.ts). A real session always wins over the demo.
   */
  isDemoSession: boolean;
  /** The demo user's profile while a demo session is active, else null. */
  demoProfile: SocialProfile | null;
  error: string | null;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<boolean>;
  resendConfirmationEmail: (email: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider");
  return value;
}
