import { useEffect, useState } from "react";
import { AlertCircle, ChevronDown, ChevronUp, Lock, ShieldCheck, X } from "lucide-react";
import { BrandMark } from "@/app/BrandMark";
import { Button } from "@/components/ui";
import { useAuthConfig } from "@/lib/hooks";
import { GoogleIcon } from "./GoogleIcon";
import { useAuth } from "./AuthProvider";

export function LoginModal({
  open,
  onClose,
  returnTo,
}: {
  open: boolean;
  onClose: () => void;
  returnTo?: string;
}) {
  const { signInWithGoogle, devSignIn } = useAuth();
  const { data: config } = useAuthConfig();
  const [showGuide, setShowGuide] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleGoogleClick = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      if (!config?.google_configured) {
        setShowGuide(true);
        setLoading(false);
        return;
      }
      await signInWithGoogle(returnTo);
    } catch (err: unknown) {
      setLoading(false);
      setErrorMsg(err instanceof Error ? err.message : "Failed to initiate Google OAuth");
    }
  };

  const handleDevLogin = async (email: string, name: string) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      await devSignIn({ email, name });
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Local dev login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-[420px] rounded-[8px] border border-line bg-panel p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark className="size-6 text-accent" />
            <div>
              <h2 id="login-modal-title" className="text-[15px] font-semibold tracking-tight text-ink">
                Sign in to TS Financial
              </h2>
              <p className="text-[11px] uppercase tracking-wider text-muted">Google OAuth 2.0</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-[4px] p-1 text-ink-2 hover:bg-panel-2 hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>

        <p className="text-[13px] leading-relaxed text-ink-2">
          Sign in with your Google account to sync your personal watchlists, research notes, saved comparisons, and terminal preferences.
        </p>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-[6px] border border-down/40 bg-down/10 p-2.5 text-[12px] text-down">
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Primary Google Login Button */}
        <div className="space-y-2">
          <button
            onClick={handleGoogleClick}
            disabled={loading}
            className="flex h-10 w-full items-center justify-center gap-2.5 rounded-[6px] border border-line-strong bg-panel-2 font-medium text-[13px] text-ink hover:border-accent hover:bg-panel-3 focus-visible:outline-2 focus-visible:outline-accent active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
          >
            <GoogleIcon className="size-4 shrink-0" />
            <span>{loading ? "Connecting to Google…" : "Continue with Google"}</span>
          </button>
        </div>

        {/* Notice or configuration prompt */}
        {!config?.google_configured && (
          <div className="rounded-[6px] border border-line bg-panel-2/60 p-3 text-[12px] space-y-2">
            <div className="flex items-center justify-between text-ink">
              <span className="flex items-center gap-1.5 font-medium text-[12px]">
                <Lock className="size-3.5 text-accent" />
                Google OAuth Setup
              </span>
              <button
                type="button"
                onClick={() => setShowGuide(!showGuide)}
                className="flex items-center gap-1 text-[11px] text-accent hover:underline cursor-pointer"
              >
                {showGuide ? "Hide instructions" : "Setup guide"}
                {showGuide ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
              </button>
            </div>
            <p className="text-[12px] text-muted leading-normal">
              To enable real Sign in with Google, add your OAuth Client credentials to <code className="rounded bg-panel px-1 py-0.5 text-ink text-[11px]">backend/.env</code>.
            </p>

            {showGuide && (
              <div className="mt-2 space-y-1.5 border-t border-line pt-2 text-[11.5px] text-ink-2 font-mono">
                <p className="text-ink font-sans font-medium text-[12px]">Google Cloud Console Setup:</p>
                <ol className="list-decimal pl-4 space-y-1 font-sans text-[11.5px]">
                  <li>Create a project in Google Cloud Console.</li>
                  <li>Configure OAuth consent screen (User type: External).</li>
                  <li>Create OAuth Client ID (Type: Web Application).</li>
                  <li>Add Authorized Redirect URI:
                    <div className="mt-0.5 rounded bg-panel p-1 text-[11px] font-mono text-ink select-all">
                      {config?.redirect_uri || "http://localhost:5173/auth/callback"}
                    </div>
                  </li>
                  <li>Add <code className="text-accent">GOOGLE_CLIENT_ID</code> and <code className="text-accent">GOOGLE_CLIENT_SECRET</code> to <code className="text-ink">backend/.env</code>.</li>
                </ol>
              </div>
            )}

            {config?.dev_auth_enabled && (
              <div className="pt-2 border-t border-line space-y-1.5">
                <span className="block text-[11px] font-medium text-muted uppercase tracking-wider">
                  Development / Test Sign In
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="subtle"
                    size="sm"
                    className="w-full text-[12px]"
                    onClick={() => handleDevLogin("analyst@ts-fi.internal", "Research Analyst")}
                  >
                    Analyst Account
                  </Button>
                  <Button
                    variant="subtle"
                    size="sm"
                    className="w-full text-[12px]"
                    onClick={() => handleDevLogin("portfolio@ts-fi.internal", "Portfolio Manager")}
                  >
                    Manager Account
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 pt-1 text-[11px] text-muted">
          <ShieldCheck className="size-3.5 text-accent shrink-0" />
          <span>OAuth 2.0 / OpenID Connect. Passwords and emails are never stored.</span>
        </div>
      </div>
    </div>
  );
}
