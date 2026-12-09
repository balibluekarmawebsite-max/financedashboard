import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";

interface AuthCtx {
  /** Still determining session on first load. */
  loading: boolean;
  /** True when a real Supabase session exists, OR when running in sample mode. */
  authed: boolean;
  /** Signed-in user's email, if any. */
  email: string | null;
  /** True when no Supabase project is wired — the app runs on sample data. */
  demo: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const demo = !isSupabaseConfigured || !supabase;
  const [loading, setLoading] = useState(!demo);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    if (demo || !supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setLoading(false);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [demo]);

  const value: AuthCtx = {
    loading,
    demo,
    authed: demo || Boolean(session),
    email: session?.user?.email ?? null,
    async signIn(email, password) {
      if (demo || !supabase) return { error: null };
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return { error: error?.message ?? null };
    },
    async signOut() {
      if (demo || !supabase) return;
      await supabase.auth.signOut();
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside provider");
  return c;
}
