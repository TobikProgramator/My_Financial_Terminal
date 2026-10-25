import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import type { UserPreferences, UserProfile } from "@/lib/types";

interface AuthContextValue {
  user: UserProfile | null;
  preferences: UserPreferences | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  loginModalOpen: boolean;
  returnTo: string;
  openLoginModal: (returnTo?: string) => void;
  closeLoginModal: () => void;
  signInWithGoogle: (returnTo?: string) => Promise<void>;
  devSignIn: (data?: { email?: string; name?: string; picture?: string | null }) => Promise<void>;
  signOut: () => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<UserPreferences>;
  deleteAccount: () => Promise<void>;
  exportData: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [returnTo, setReturnTo] = useState<string>("/");
  const qc = useQueryClient();
  const navigate = useNavigate();

  const refreshAuth = async () => {
    try {
      const res = await api.authMe();
      if (res.authenticated && res.user) {
        setUser(res.user);
        setPreferences(res.preferences);
      } else {
        setUser(null);
        setPreferences(null);
      }
    } catch {
      setUser(null);
      setPreferences(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refreshAuth();
  }, []);

  const openLoginModal = (targetPath?: string) => {
    if (targetPath) setReturnTo(targetPath);
    setLoginModalOpen(true);
  };

  const closeLoginModal = () => {
    setLoginModalOpen(false);
  };

  const signInWithGoogle = async (target?: string) => {
    const dest = target || returnTo || window.location.pathname;
    const { url } = await api.authGoogleUrl(dest);
    window.location.href = url;
  };

  const devSignIn = async (data?: { email?: string; name?: string; picture?: string | null }) => {
    setIsLoading(true);
    try {
      const res = await api.authDevLogin(data);
      setUser(res.user);
      setPreferences(res.preferences);
      setLoginModalOpen(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["watchlists"] }),
        qc.invalidateQueries({ queryKey: ["comparisons"] }),
        qc.invalidateQueries({ queryKey: ["notes"] }),
        qc.invalidateQueries({ queryKey: ["account"] }),
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const signOut = async () => {
    try {
      await api.authLogout();
    } finally {
      setUser(null);
      setPreferences(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["watchlists"] }),
        qc.invalidateQueries({ queryKey: ["comparisons"] }),
        qc.invalidateQueries({ queryKey: ["notes"] }),
        qc.invalidateQueries({ queryKey: ["account"] }),
      ]);
      navigate("/");
    }
  };

  const updatePreferences = async (patch: Partial<UserPreferences>): Promise<UserPreferences> => {
    // Guests keep their settings in local storage (each caller saves there too); there is no account to
    // update, so don't call the API and leave an unhandled "Authentication required" rejection behind.
    if (!user) return { ...(preferences ?? {}), ...patch } as UserPreferences;
    const updated = await api.updatePreferences(patch);
    setPreferences(updated);
    qc.setQueryData(["account"], (prev: unknown) => {
      if (prev && typeof prev === "object" && "preferences" in prev) {
        return { ...(prev as Record<string, unknown>), preferences: updated };
      }
      return prev;
    });
    return updated;
  };

  const deleteAccount = async () => {
    await api.deleteAccount();
    setUser(null);
    setPreferences(null);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["watchlists"] }),
      qc.invalidateQueries({ queryKey: ["comparisons"] }),
      qc.invalidateQueries({ queryKey: ["notes"] }),
      qc.invalidateQueries({ queryKey: ["account"] }),
    ]);
    navigate("/");
  };

  const exportData = async () => {
    const data = await api.exportAccountData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStr = new Date().toISOString().split("T")[0];
    a.href = url;
    a.download = `ts_financial_intelligence_export_${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        preferences,
        isAuthenticated: !!user,
        isLoading,
        loginModalOpen,
        returnTo,
        openLoginModal,
        closeLoginModal,
        signInWithGoogle,
        devSignIn,
        signOut,
        updatePreferences,
        deleteAccount,
        exportData,
        refreshAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
