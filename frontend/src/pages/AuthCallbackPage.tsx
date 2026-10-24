import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { BrandMark } from "@/app/BrandMark";
import { Button, Panel } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/features/auth/AuthProvider";

export function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { refreshAuth } = useAuth();

  const code = params.get("code");
  const state = params.get("state");
  const oauthError = params.get("error");
  const errorDescription = params.get("error_description");

  const [status, setStatus] = useState<"loading" | "success" | "error">(oauthError ? "error" : "loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(
    oauthError ? (errorDescription || `Google authentication error: ${oauthError}`) : null
  );

  const executed = useRef(false);

  useEffect(() => {
    if (executed.current) return;
    executed.current = true;

    if (oauthError) {
      setStatus("error");
      return;
    }

    if (!code) {
      setStatus("error");
      setErrorMessage("No authorization code provided in callback query parameters.");
      return;
    }

    const exchange = async () => {
      try {
        const res = await api.authGoogleCallback(code, state);
        setStatus("success");
        await refreshAuth();
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["watchlists"] }),
          qc.invalidateQueries({ queryKey: ["comparisons"] }),
          qc.invalidateQueries({ queryKey: ["notes"] }),
          qc.invalidateQueries({ queryKey: ["account"] }),
        ]);

        const destination = res.return_to || res.preferences?.default_landing_page || "/";
        setTimeout(() => {
          navigate(destination, { replace: true });
        }, 600);
      } catch (err: unknown) {
        setStatus("error");
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred while exchanging the Google authentication code."
        );
      }
    };

    exchange();
  }, [code, state, oauthError, errorDescription, navigate, qc, refreshAuth]);

  return (
    <div className="flex min-h-[70vh] items-center justify-center p-4">
      <Panel className="w-full max-w-[420px] p-6 text-center space-y-4">
        <div className="flex justify-center">
          <BrandMark className="size-10 text-accent animate-pulse" />
        </div>

        {status === "loading" && (
          <div className="space-y-3">
            <h1 className="text-[16px] font-semibold text-ink">Verifying Google Authentication</h1>
            <p className="text-[13px] text-ink-2">
              Securely exchanging authorization code and preparing your terminal workspace…
            </p>
            <div className="flex justify-center pt-2">
              <Loader2 className="size-5 animate-spin text-accent" />
            </div>
          </div>
        )}

        {status === "success" && (
          <div className="space-y-3">
            <div className="flex justify-center text-up">
              <CheckCircle2 className="size-7" />
            </div>
            <h1 className="text-[16px] font-semibold text-ink">Authentication Successful</h1>
            <p className="text-[13px] text-ink-2">Signed in with Google. Redirecting to your workspace…</p>
          </div>
        )}

        {status === "error" && (
          <div className="space-y-3">
            <div className="flex justify-center text-down">
              <AlertCircle className="size-7" />
            </div>
            <h1 className="text-[16px] font-semibold text-ink">Authentication Failed</h1>
            <p className="text-[13px] text-down bg-down/10 border border-down/30 p-2.5 rounded-[6px] text-left">
              {errorMessage}
            </p>
            <div className="pt-2 flex justify-center gap-2">
              <Button onClick={() => navigate("/login")} variant="primary">
                Return to Login
              </Button>
              <Link to="/">
                <Button variant="subtle">Go to Dashboard</Button>
              </Link>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
