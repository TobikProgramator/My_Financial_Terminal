import clsx from "clsx";
import { Check, ChevronDown, Coins, LogOut, Moon, Settings, Sun, User as UserIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Segmented } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { GoogleIcon } from "@/features/auth/GoogleIcon";
import { useCurrency, type DisplayCurrency } from "@/features/currency/CurrencyContext";
import { useTheme, type Theme } from "@/features/theme/ThemeContext";

export function UserMenu() {
  const { user, isAuthenticated, signOut, openLoginModal } = useAuth();
  const { currency, setCurrency } = useCurrency();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleSignOut = async () => {
    setOpen(false);
    await signOut();
  };

  const handleSignIn = () => {
    setOpen(false);
    openLoginModal();
  };

  return (
    <div ref={containerRef} className="relative">
      {/* Trigger button */}
      {isAuthenticated && user ? (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label="User account menu"
          className={clsx(
            "flex items-center gap-2 rounded-[6px] border border-line bg-panel px-2 py-1 text-[12px] font-medium text-ink transition-colors cursor-pointer",
            open ? "border-line-strong bg-panel-2" : "hover:border-line-strong hover:bg-panel-2"
          )}
        >
          {user.picture ? (
            <img
              src={user.picture}
              alt=""
              referrerPolicy="no-referrer"
              className="size-4.5 rounded-full object-cover shrink-0"
            />
          ) : (
            <span className="flex size-4.5 items-center justify-center rounded-full bg-panel-2 text-[10px] font-semibold text-accent shrink-0">
              {user.name ? user.name[0].toUpperCase() : "U"}
            </span>
          )}
          <span className="hidden sm:inline max-w-[120px] truncate">{user.name.split(" ")[0]}</span>
          <ChevronDown
            aria-hidden
            className={clsx("size-3 text-muted transition-transform duration-150", open && "rotate-180")}
          />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label="User settings and sign in"
          className={clsx(
            "flex items-center gap-1.5 rounded-[6px] border border-line bg-panel px-2.5 py-1 text-[12px] font-medium text-ink transition-colors cursor-pointer",
            open ? "border-line-strong bg-panel-2" : "hover:border-line-strong hover:bg-panel-2"
          )}
        >
          <GoogleIcon className="size-3.5 shrink-0" />
          <span className="hidden sm:inline">Account</span>
          <ChevronDown
            aria-hidden
            className={clsx("size-3 text-muted transition-transform duration-150", open && "rotate-180")}
          />
        </button>
      )}

      {/* Popover Menu */}
      {open && (
        <div
          role="dialog"
          aria-label="User menu"
          className="absolute right-0 top-full mt-1.5 w-72 rounded-[8px] border border-line-strong bg-panel p-2.5 z-50 text-[12px] shadow-2xl animate-in fade-in duration-150 select-none"
        >
          {/* User profile header */}
          {isAuthenticated && user ? (
            <div className="flex items-center gap-2.5 pb-2.5 border-b border-line">
              {user.picture ? (
                <img
                  src={user.picture}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="size-9 rounded-full object-cover border border-line-strong shrink-0"
                />
              ) : (
                <div className="flex size-9 items-center justify-center rounded-full border border-line-strong bg-panel-2 text-[14px] font-semibold text-accent shrink-0">
                  {user.name ? user.name[0].toUpperCase() : "U"}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate font-semibold text-ink text-[13px]">{user.name}</p>
                  <span className="inline-flex items-center gap-0.5 rounded-[3px] bg-up/10 px-1 py-0.5 text-[9px] font-semibold text-up uppercase">
                    <Check className="size-2.5" />
                  </span>
                </div>
                <p className="truncate text-[11px] text-muted">{user.email}</p>
              </div>
            </div>
          ) : (
            <div className="pb-2.5 border-b border-line">
              <div className="flex items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded-full bg-panel-2 text-ink-2">
                  <UserIcon className="size-3.5" />
                </div>
                <div>
                  <p className="font-semibold text-ink text-[12px]">Guest Session</p>
                  <p className="text-[11px] text-muted">Demo mode active</p>
                </div>
              </div>
            </div>
          )}

          {/* Settings Section: Theme & Currency */}
          <div className="py-2 space-y-2 border-b border-line">
            {/* Theme switcher */}
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
                {theme === "light" ? (
                  <Sun className="size-3.5 text-accent" />
                ) : (
                  <Moon className="size-3.5 text-accent" />
                )}
                <span>Theme</span>
              </span>
              <Segmented
                label="Theme"
                size="xs"
                value={theme}
                onChange={(t) => setTheme(t as Theme)}
                options={[
                  { value: "dark", label: "Dark" },
                  { value: "light", label: "Light" },
                ]}
              />
            </div>

            {/* Currency switcher */}
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
                <Coins className="size-3.5 text-muted" />
                <span>Currency</span>
              </span>
              <Segmented
                label="Display currency"
                size="xs"
                value={currency}
                onChange={(c) => setCurrency(c as DisplayCurrency)}
                options={["CZK", "EUR", "USD"] as const}
              />
            </div>
          </div>

          {/* Links & Actions */}
          <div className="pt-2 space-y-0.5">
            <Link
              to="/account"
              onClick={() => setOpen(false)}
              className="flex items-center justify-between rounded-[6px] px-2 py-1.5 text-ink-2 hover:bg-panel-2 hover:text-ink transition-colors font-medium text-[12px]"
            >
              <span className="flex items-center gap-2">
                <Settings className="size-3.5" />
                <span>Account & Preferences</span>
              </span>
              <span className="text-muted">&rarr;</span>
            </Link>

            {isAuthenticated ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-down hover:bg-down/10 transition-colors font-medium text-[12px] cursor-pointer text-left"
              >
                <LogOut className="size-3.5" />
                <span>Sign out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="flex w-full items-center justify-center gap-2 rounded-[6px] border border-line bg-panel-2 px-2.5 py-1.5 font-medium text-ink hover:bg-panel-3 hover:border-line-strong transition-colors cursor-pointer mt-1"
              >
                <GoogleIcon className="size-3.5" />
                <span>Sign in with Google</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
