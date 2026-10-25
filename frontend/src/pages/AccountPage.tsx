import { useState } from "react";
import { AlertTriangle, Check, Download, LogOut, Mail, Trash2, User } from "lucide-react";
import { Button, Panel, Segmented, Select } from "@/components/ui";
import { GoogleIcon } from "@/features/auth/GoogleIcon";
import { useAuth } from "@/features/auth/AuthProvider";
import { useCurrency, type DisplayCurrency } from "@/features/currency/CurrencyContext";
import { useTheme, type Theme } from "@/features/theme/ThemeContext";
import { fmtDate } from "@/lib/format";
import { useAccount } from "@/lib/hooks";
import type { UserPreferences } from "@/lib/types";

const THEMES = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
] as const;

const CURRENCIES: DisplayCurrency[] = ["CZK", "EUR", "USD"];
const REGIONS = ["Czechia", "Europe", "Global"] as const;
const TIMEFRAMES: ("1M" | "3M" | "6M" | "YTD" | "1Y" | "3Y" | "5Y" | "MAX")[] = [
  "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "MAX",
];
const CHART_STYLES: { value: "line" | "area" | "candles" | "bars"; label: string }[] = [
  { value: "line", label: "Line" },
  { value: "area", label: "Area" },
  { value: "candles", label: "Candles" },
  { value: "bars", label: "Bars" },
];

const LANDING_PAGES = [
  { value: "/", label: "Overview (Dashboard)" },
  { value: "/markets", label: "Markets (Asset Explorer)" },
  { value: "/compare", label: "Compare" },
  { value: "/watchlists", label: "Watchlists" },
  { value: "/intelligence", label: "Intelligence" },
  { value: "/calendar", label: "Calendar & macro" },
  { value: "/real-estate", label: "Real estate" },
  { value: "/workspace", label: "Workspace" },
] as const;

export function AccountPage() {
  const { user, preferences, isAuthenticated, isLoading: authLoading, signOut, updatePreferences, deleteAccount, exportData, openLoginModal } = useAuth();
  const { currency, setCurrency } = useCurrency();
  const { theme, setTheme } = useTheme();
  const { data: accountData } = useAccount();

  const [savingPref, setSavingPref] = useState(false);
  const [prefSaveSuccess, setPrefSaveSuccess] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  if (authLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <span className="text-[13px] text-muted animate-pulse">Loading account…</span>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="mx-auto max-w-md pt-12">
        <Panel title="Account" className="p-6 text-center space-y-4">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-panel-2 text-accent">
            <User className="size-6" />
          </div>
          <h1 className="text-[16px] font-semibold text-ink">Sign in to TS Financial</h1>
          <p className="text-[13px] text-ink-2 max-w-sm mx-auto">
            Sign in with Google to synchronize watchlists, store research notes, and configure real-time currency conversion.
          </p>
          <div className="pt-2">
            <Button onClick={() => openLoginModal("/account")} variant="primary" className="gap-2">
              <GoogleIcon className="size-4" />
              Sign in with Google
            </Button>
          </div>
        </Panel>
      </div>
    );
  }

  const handlePrefChange = async (key: keyof UserPreferences, value: unknown) => {
    setSavingPref(true);
    setPrefSaveSuccess(false);
    try {
      if (key === "display_currency") {
        setCurrency(value as DisplayCurrency);
      }
      await updatePreferences({ [key]: value });
      setPrefSaveSuccess(true);
      setTimeout(() => setPrefSaveSuccess(false), 2000);
    } finally {
      setSavingPref(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportData();
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== "DELETE") return;
    setIsDeleting(true);
    try {
      await deleteAccount();
      setDeleteModalOpen(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const initials = user.name
    ? user.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()
    : "U";

  const counts = accountData?.counts || { watchlists: 0, comparisons: 0, notes: 0 };

  return (
    <div className="mx-auto max-w-3xl space-y-4 py-2">
      {/* 1. Profile Header Bar */}
      <Panel className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {user.picture ? (
              <img
                src={user.picture}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="size-12 rounded-full border border-line-strong object-cover shrink-0"
              />
            ) : (
              <div className="flex size-12 items-center justify-center rounded-full border border-line-strong bg-panel-2 text-[15px] font-semibold text-accent shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[16px] font-semibold text-ink truncate">{user.name}</h1>
                <span className="inline-flex items-center gap-1 rounded-[4px] border border-up/40 bg-up/10 px-1.5 py-0.5 text-[10px] font-semibold text-up uppercase tracking-wider">
                  <Check className="size-2.5" /> Verified
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted mt-0.5">
                <span className="flex items-center gap-1">
                  <Mail className="size-3" /> {user.email}
                </span>
                <span>·</span>
                <span className="flex items-center gap-1 text-ink-2">
                  <GoogleIcon className="size-3" /> Google Account
                </span>
                {user.created_at && (
                  <>
                    <span>·</span>
                    <span>Joined {fmtDate(user.created_at)}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <Button onClick={signOut} variant="subtle" size="sm" className="gap-1.5 text-muted hover:text-ink shrink-0">
            <LogOut className="size-3.5" />
            Sign out
          </Button>
        </div>
      </Panel>

      {/* 2. Terminal Preferences Card */}
      <Panel
        title="Terminal Preferences"
        actions={
          <div className="flex items-center gap-1.5 text-[11px] text-muted">
            {prefSaveSuccess && (
              <span className="flex items-center gap-1 text-up font-medium">
                <Check className="size-3" />
                Saved
              </span>
            )}
            {savingPref && <span>Saving…</span>}
          </div>
        }
      >
        <div className="divide-y divide-line text-[13px]">
          {/* Terminal Theme */}
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-medium text-ink block">Theme</span>
              <span className="text-[12px] text-muted">
                Switch between Dark Terminal and Eye-Friendly Soft Light Mode
              </span>
            </div>
            <Segmented
              label="Terminal theme"
              value={theme}
              onChange={(v) => setTheme(v as Theme)}
              options={THEMES}
            />
          </div>

          {/* Display Currency */}
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-medium text-ink block">Display Currency</span>
              <span className="text-[12px] text-muted">
                Converts asset prices, market caps, and quotes throughout the application
              </span>
            </div>
            <Segmented
              label="Display currency"
              value={currency}
              onChange={(v) => handlePrefChange("display_currency", v)}
              options={CURRENCIES}
            />
          </div>

          {/* Preferred Region */}
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-medium text-ink block">Preferred Region</span>
              <span className="text-[12px] text-muted">Default geographic focus for macro indicators and calendars</span>
            </div>
            <Segmented
              label="Preferred region"
              value={preferences?.preferred_region || "Czechia"}
              onChange={(v) => handlePrefChange("preferred_region", v)}
              options={REGIONS}
            />
          </div>

          {/* Default Landing Page */}
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-medium text-ink block">Default Landing Page</span>
              <span className="text-[12px] text-muted">Initial screen loaded when opening the terminal</span>
            </div>
            <div className="w-56">
              <Select
                id="pref-landing"
                aria-label="Default landing page"
                value={preferences?.default_landing_page || "/"}
                onChange={(e) => handlePrefChange("default_landing_page", e.target.value)}
              >
                {LANDING_PAGES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Default Chart Timeframe */}
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-medium text-ink block">Default Lookback</span>
              <span className="text-[12px] text-muted">Initial historical range applied on asset price charts</span>
            </div>
            <Segmented
              label="Default chart timeframe"
              value={preferences?.default_timeframe || "1Y"}
              onChange={(v) => handlePrefChange("default_timeframe", v)}
              options={TIMEFRAMES}
            />
          </div>

          {/* Default Chart Style */}
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-medium text-ink block">Default Chart Type</span>
              <span className="text-[12px] text-muted">Primary rendering format for asset series</span>
            </div>
            <Segmented
              label="Default chart style"
              value={preferences?.chart_style || "line"}
              onChange={(v) => handlePrefChange("chart_style", v)}
              options={CHART_STYLES}
            />
          </div>
        </div>
      </Panel>

      {/* 3. Personal Data & Danger Zone (Compact) */}
      <Panel title="Personal Data & Account">
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
            <span className="text-ink-2">
              Cloud Storage: <strong className="text-ink num font-semibold">{counts.watchlists}</strong> watchlists ·{" "}
              <strong className="text-ink num font-semibold">{counts.comparisons}</strong> comparisons ·{" "}
              <strong className="text-ink num font-semibold">{counts.notes}</strong> notes
            </span>
            <div className="flex items-center gap-2">
              <Button
                onClick={handleExport}
                disabled={exporting}
                variant="subtle"
                size="sm"
                className="gap-1.5"
              >
                <Download className="size-3 text-accent" />
                {exporting ? "Exporting…" : "Export data (JSON)"}
              </Button>
              <Button
                onClick={() => setDeleteModalOpen(true)}
                variant="ghost"
                size="sm"
                className="text-down hover:bg-down/10 gap-1 border border-down/30"
              >
                <Trash2 className="size-3" />
                Delete account
              </Button>
            </div>
          </div>
        </div>
      </Panel>

      {/* Confirmation Modal for Account Deletion */}
      {deleteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onMouseDown={() => !isDeleting && setDeleteModalOpen(false)}
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] rounded-[8px] border border-down/50 bg-panel p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2 text-down">
              <AlertTriangle className="size-5 shrink-0" />
              <h2 id="delete-account-title" className="text-[15px] font-semibold">
                Delete Account &amp; Personal Data
              </h2>
            </div>
            <p className="text-[13px] text-ink-2 leading-relaxed">
              This action is permanent and cannot be undone. All your watchlists, research notes, saved comparisons, and preferences will be permanently wiped.
            </p>
            <div className="rounded-[6px] border border-line bg-panel-2 p-3 text-[12px] space-y-2">
              <label htmlFor="delete-confirm-input" className="text-ink block font-medium">
                Type <span className="font-mono text-down font-bold">DELETE</span> to confirm:
              </label>
              <input
                id="delete-confirm-input"
                type="text"
                autoFocus
                disabled={isDeleting}
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full rounded-[4px] border border-line-strong bg-panel px-2.5 py-1.5 text-[13px] text-ink font-mono focus:border-down focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="subtle"
                size="sm"
                disabled={isDeleting}
                onClick={() => setDeleteModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={deleteConfirmText.trim().toUpperCase() !== "DELETE" || isDeleting}
                onClick={handleDeleteAccount}
                className="border border-down bg-down/20 text-down hover:bg-down/30"
              >
                {isDeleting ? "Deleting…" : "Permanently Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
