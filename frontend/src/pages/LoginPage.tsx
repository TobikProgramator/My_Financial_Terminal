import { useEffect, useState } from "react";
import { AlertCircle, ChevronDown, ChevronUp, Lock, ShieldCheck } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BrandMark } from "@/app/BrandMark";
import { Button, Panel } from "@/components/ui";
import { GoogleIcon } from "@/features/auth/GoogleIcon";
import { useAuth } from "@/features/auth/AuthProvider";
import { useAuthConfig } from "@/lib/hooks";

export function LoginPage() {
  const [params] = useSearchParams();
  const returnTo = params.get("returnTo") || "/";
  const { isAuthenticated, signInWithGoogle, devSignIn } = useAuth();
  const { data: config } = useAuthConfig();
  const navigate = useNavigate();

  const [showGuide, setShowGuide] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(returnTo, { replace: true });
    }
  }, [isAuthenticated, navigate, returnTo]);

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
      navigate(returnTo, { replace: true });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Local dev login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center p-4">
      <Panel className="w-full max-w-[440px] p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-line pb-4">
          <BrandMark className="size-8 text-accent shrink-0" />
          <div>
            <h1 className="text-[17px] font-semibold tracking-tight text-ink">
              TS Financial Intelligence
            </h1>
            <p className="text-[11px] uppercase tracking-wider text-muted">User Account & Terminal Sync</p>
          </div>
        </div>

        <div className="space-y-1">
          <h2 className="text-[14px] font-semibold text-ink">Sign in with Google</h2>
          <p className="text-[13px] leading-relaxed text-ink-2">
            Authentication is powered exclusively by Google OAuth 2.0 / OpenID Connect. Connect your Google account to save custom watchlists, notes, and preferences.
          </p>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-[6px] border border-down/40 bg-down/10 p-3 text-[12px] text-down">
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          onClick={handleGoogleClick}
          disabled={loading}
          className="flex h-11 w-full items-center justify-center gap-3 rounded-[6px] border border-line-strong bg-panel-2 font-medium text-[13px] text-ink hover:border-accent hover:bg-panel-3 focus-visible:outline-2 focus-visible:outline-accent active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
        >
          <GoogleIcon className="size-4.5 shrink-0" />
          <span>{loading ? "Connecting to Google…" : "Continue with Google"}</span>
        </button>

        {!config?.google_configured && (
          <div className="rounded-[6px] border border-line bg-panel-2/60 p-3.5 text-[12px] space-y-2.5">
            <div className="flex items-center justify-between text-ink">
              <span className="flex items-center gap-1.5 font-medium text-[12px]">
                <Lock className="size-3.5 text-accent" />
                Google OAuth Credentials Required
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
              To connect your real Google Client ID, configure <code className="rounded bg-panel px-1 py-0.5 text-ink text-[11px]">GOOGLE_CLIENT_ID</code> and <code className="rounded bg-panel px-1 py-0.5 text-ink text-[11px]">GOOGLE_CLIENT_SECRET</code> in <code className="text-ink">backend/.env</code>.
            </p>

            {showGuide && (
              <div className="mt-2 space-y-1.5 border-t border-line pt-2 text-[11.5px] text-ink-2 font-mono">
                <p className="text-ink font-sans font-medium text-[12px]">Quick Google Cloud setup:</p>
                <ol className="list-decimal pl-4 space-y-1 font-sans text-[11.5px]">
                  <li>Open Google Cloud Console &rarr; APIs &amp; Services &rarr; Credentials.</li>
                  <li>Configure OAuth consent screen (External, User support email).</li>
                  <li>Create Credentials &rarr; OAuth client ID &rarr; Web application.</li>
                  <li>Add Authorized Redirect URI:
                    <div className="mt-0.5 rounded bg-panel p-1.5 text-[11px] font-mono text-ink select-all">
                      {config?.redirect_uri || "http://localhost:5173/auth/callback"}
                    </div>
                  </li>
                  <li>Add credentials to <code className="text-accent">backend/.env</code> and restart.</li>
                </ol>
              </div>
            )}

            {config?.dev_auth_enabled && (
              <div className="pt-2 border-t border-line space-y-2">
                <span className="block text-[11px] font-medium text-muted uppercase tracking-wider">
                  Development / Test Accounts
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

        <div className="flex items-center justify-between border-t border-line pt-3 text-[11.5px] text-muted">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-accent shrink-0" />
            <span>Google OAuth 2.0 / OpenID</span>
          </span>
          <Link to="/" className="text-ink-2 hover:text-ink underline-offset-2 hover:underline">
            Back to Dashboard
          </Link>
        </div>
      </Panel>
    </div>
  );
}
