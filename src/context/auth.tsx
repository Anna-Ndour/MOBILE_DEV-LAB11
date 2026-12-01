import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/services/supabase";
import { getUserById, upsertUser } from "@/services/database";
import type { UserRow } from "@/types/database";

interface SignUpParams {
  email: string;
  password: string;
  name: string;
  program: string;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  userId: string | null;
  profile: UserRow | null;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (params: SignUpParams) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function ensureUserProfile(authUser: User): Promise<UserRow | null> {
  try {
    const existing = await getUserById(authUser.id);
    if (existing) {
      return existing;
    }

    const meta = (authUser.user_metadata ?? {}) as Record<string, unknown>;
    const fallbackName =
      typeof meta.name === "string" && meta.name.trim()
        ? meta.name.trim()
        : authUser.email?.split("@")[0] ?? "DAUST Student";
    const fallbackProgram =
      typeof meta.program === "string" && meta.program.trim()
        ? meta.program.trim()
        : "DAUST Student";

    return await upsertUser({
      id: authUser.id,
      name: fallbackName,
      program: fallbackProgram,
      avatar_url: `https://i.pravatar.cc/200?u=${encodeURIComponent(authUser.id)}`,
    });
  } catch (error) {
    console.warn("[Auth] Could not sync user profile to public.users:", error);
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserRow | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const loadInitialSession = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!mounted) return;
        setSession(data.session);
        if (data.session?.user) {
          const synced = await ensureUserProfile(data.session.user);
          if (mounted) setProfile(synced);
        }
      } catch (error) {
        console.warn("[Auth] Failed to restore session:", error);
      } finally {
        if (mounted) setIsLoading(false);
      }
    };

    void loadInitialSession();

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (!mounted) return;
        setSession(nextSession);
        if (nextSession?.user) {
          void ensureUserProfile(nextSession.user).then((synced) => {
            if (mounted) setProfile(synced);
          });
        } else {
          setProfile(null);
        }
      }
    );

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      throw new Error(error.message);
    }
    if (data.user) {
      const synced = await ensureUserProfile(data.user);
      setProfile(synced);
    }
  }, []);

  const signUp = useCallback(
    async ({ email, password, name, program }: SignUpParams) => {
      const cleanName = name.trim();
      const cleanProgram = program.trim() || "DAUST Student";

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            name: cleanName,
            program: cleanProgram,
          },
        },
      });

      if (error) {
        throw new Error(error.message);
      }

      if (data.user) {
        try {
          const created = await upsertUser({
            id: data.user.id,
            name: cleanName,
            program: cleanProgram,
            avatar_url: `https://i.pravatar.cc/200?u=${encodeURIComponent(data.user.id)}`,
          });
          setProfile(created);
        } catch (profileErr) {
          console.warn("[Auth] Profile upsert failed after signUp:", profileErr);
        }
      }

      return { needsEmailConfirmation: !data.session };
    },
    []
  );

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw new Error(error.message);
    }
    setProfile(null);
  }, []);

  const user = session?.user ?? null;

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        userId: user?.id ?? null,
        profile,
        isLoading,
        signIn,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}
