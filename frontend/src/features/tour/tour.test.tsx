import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { KEYS } from "@/lib/storage";
import { TOUR_STEPS } from "./steps";
import { loadOnboarding, TourProvider, useTour } from "./TourProvider";

function Probe() {
  const t = useTour();
  const loc = useLocation();
  return (
    <div>
      <span data-testid="status">{t.status}</span>
      <span data-testid="index">{t.index}</span>
      <span data-testid="path">{loc.pathname + loc.search}</span>
      <button onClick={() => t.start()}>start</button>
      <button onClick={t.next}>next</button>
      <button onClick={t.prev}>prev</button>
      <button onClick={t.skip}>skip</button>
    </div>
  );
}

const renderTour = () => render(<MemoryRouter><TourProvider><Probe /></TourProvider></MemoryRouter>);

describe("guided tour state", () => {
  beforeEach(() => localStorage.clear());

  it("every step has a route and unique id", () => {
    const ids = TOUR_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of TOUR_STEPS) expect(s.route.startsWith("/")).toBe(true);
    expect(TOUR_STEPS.length).toBeGreaterThanOrEqual(12);
  });

  it("starts, navigates to each step's route and persists progress", () => {
    renderTour();
    expect(screen.getByTestId("status").textContent).toBe("new");
    act(() => screen.getByText("start").click());
    expect(screen.getByTestId("status").textContent).toBe("active");
    const asset = TOUR_STEPS.findIndex((s) => s.route.startsWith("/asset"));
    for (let i = 0; i < asset; i++) act(() => screen.getByText("next").click());
    expect(screen.getByTestId("path").textContent).toBe(TOUR_STEPS[asset].route);
    const saved = JSON.parse(localStorage.getItem(KEYS.onboarding)!);
    expect(saved).toMatchObject({ status: "active", step: asset, welcomed: true });
    act(() => screen.getByText("prev").click());
    expect(Number(screen.getByTestId("index").textContent)).toBe(asset - 1);
  });

  it("skip marks the tour as skipped so it does not reappear", () => {
    renderTour();
    act(() => screen.getByText("start").click());
    act(() => screen.getByText("skip").click());
    expect(loadOnboarding()).toMatchObject({ status: "skipped", welcomed: true });
  });

  it("completes after the last step", () => {
    renderTour();
    act(() => screen.getByText("start").click());
    for (let i = 0; i < TOUR_STEPS.length; i++) act(() => screen.getByText("next").click());
    expect(screen.getByTestId("status").textContent).toBe("completed");
  });

  it("recovers from corrupted storage", () => {
    localStorage.setItem(KEYS.onboarding, JSON.stringify({ status: "bogus", step: 999 }));
    expect(loadOnboarding()).toEqual({ welcomed: false, status: "new", step: 0 });
    localStorage.setItem(KEYS.onboarding, "{not json");
    expect(loadOnboarding().status).toBe("new");
  });
});
