import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { KEYS, storage } from "@/lib/storage";
import { TOUR_STEPS, type TourFeature, type TourStep } from "./steps";

export type TourStatus = "new" | "active" | "completed" | "skipped";

interface Persisted {
  welcomed: boolean;
  status: TourStatus;
  step: number;
}

interface TourCtx {
  welcomed: boolean;
  status: TourStatus;
  active: boolean;
  index: number;
  step: TourStep | null;
  steps: TourStep[];
  start: (from?: number) => void;
  next: () => void;
  prev: () => void;
  goTo: (i: number) => void;
  skip: () => void;
  finish: () => void;
  dismissWelcome: () => void;
  resetOnboarding: () => void;
}

const Ctx = createContext<TourCtx | null>(null);
const DEFAULT: Persisted = { welcomed: false, status: "new", step: 0 };

export function loadOnboarding(): Persisted {
  const p = storage.get<Partial<Persisted>>(KEYS.onboarding, DEFAULT);
  const step = Number.isInteger(p.step) && p.step! >= 0 && p.step! < TOUR_STEPS.length ? p.step! : 0;
  const status: TourStatus = ["new", "active", "completed", "skipped"].includes(p.status as string)
    ? (p.status as TourStatus) : "new";
  return { welcomed: !!p.welcomed, status, step };
}

export function TourProvider({ children, available }: {
  children: ReactNode;
  /** Which kinds of data exist; steps that need something missing are skipped. Default: everything. */
  available?: (f: TourFeature) => boolean;
}) {
  const steps = useMemo(() => TOUR_STEPS.filter((s) => !s.requires || !available || available(s.requires)), [available]);
  const [state, setState] = useState<Persisted>(loadOnboarding);
  const navigate = useNavigate();
  const location = useLocation();
  const lastNavigated = useRef<number | null>(null);

  useEffect(() => {
    storage.set(KEYS.onboarding, state);
  }, [state]);

  const active = state.status === "active";
  const step = active ? steps[Math.min(state.step, steps.length - 1)] : null;

  // Open the step's screen when the step changes (not on every location change, so users can
  // click around freely while a step is open).
  useEffect(() => {
    if (!active || !step) {
      lastNavigated.current = null;
      return;
    }
    if (lastNavigated.current === state.step) return;
    lastNavigated.current = state.step;
    const here = location.pathname + location.search;
    if (here !== step.route) navigate(step.route);
  }, [active, step, state.step, location.pathname, location.search, navigate]);

  const goTo = useCallback((i: number) => {
    setState((s) => ({ ...s, status: "active", welcomed: true, step: Math.max(0, Math.min(i, steps.length - 1)) }));
  }, [steps.length]);
  const start = useCallback((from = 0) => {
    lastNavigated.current = null;
    goTo(from);
  }, [goTo]);
  const next = useCallback(() => setState((s) => s.step >= steps.length - 1
    ? { ...s, status: "completed", step: 0 } : { ...s, step: s.step + 1 }), [steps.length]);
  const prev = useCallback(() => setState((s) => ({ ...s, step: Math.max(0, s.step - 1) })), []);
  const skip = useCallback(() => setState((s) => ({ ...s, status: "skipped", welcomed: true, step: 0 })), []);
  const finish = useCallback(() => setState((s) => ({ ...s, status: "completed", welcomed: true, step: 0 })), []);
  const dismissWelcome = useCallback(() => setState((s) => ({ ...s, welcomed: true })), []);
  const resetOnboarding = useCallback(() => setState(DEFAULT), []);

  const value = useMemo<TourCtx>(() => ({
    welcomed: state.welcomed, status: state.status, active, index: state.step, step, steps,
    start, next, prev, goTo, skip, finish, dismissWelcome, resetOnboarding,
  }), [state, active, step, steps, start, next, prev, goTo, skip, finish, dismissWelcome, resetOnboarding]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTour(): TourCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useTour must be used inside TourProvider");
  return c;
}
