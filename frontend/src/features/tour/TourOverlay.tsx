import clsx from "clsx";
import { ArrowLeft, ArrowRight, Lightbulb, MousePointerClick, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Button, Kbd } from "@/components/ui";
import { useTour } from "./TourProvider";

interface Rect { top: number; left: number; width: number; height: number }
const PAD = 6;
const CARD_W = 360;
const FIND_TIMEOUT_MS = 5000;

function measure(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
}

/**
 * Spotlight overlay for the guided tour. The highlighted element remains fully interactive:
 * the dimmed area is made of four panels *around* the hole, so clicks inside the hole reach the app.
 */
export function TourOverlay() {
  const tour = useTour();
  const location = useLocation();
  const [rect, setRect] = useState<Rect | null>(null);
  const [missing, setMissing] = useState(false);
  const [vw, setVw] = useState(() => window.innerWidth);
  const [vh, setVh] = useState(() => window.innerHeight);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(260);
  const step = tour.step;

  // Locate the target (it may render after navigation + data loading).
  useEffect(() => {
    setRect(null);
    setMissing(false);
    if (!tour.active || !step?.target) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    const started = performance.now();
    let el: Element | null = null;
    const update = () => el && !cancelled && setRect(measure(el));
    const find = () => {
      if (cancelled) return;
      el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el) {
        el.scrollIntoView({ block: "center", behavior: "auto" });
        // let scroll settle before measuring
        requestAnimationFrame(() => requestAnimationFrame(update));
        observer = new ResizeObserver(update);
        observer.observe(el);
        window.addEventListener("scroll", update, true);
        return;
      }
      if (performance.now() - started > FIND_TIMEOUT_MS) {
        setMissing(true);
        return;
      }
      setTimeout(find, 100);
    };
    find();
    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener("scroll", update, true);
    };
  }, [tour.active, step?.target, step?.id, location.pathname, location.search]);

  useEffect(() => {
    const onResize = () => { setVw(window.innerWidth); setVh(window.innerHeight); };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [tour.index, tour.active, rect, missing, vw]);

  const onKey = useCallback((e: KeyboardEvent) => {
    if (!tour.active) return;
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (e.key === "ArrowRight") tour.next();
    else if (e.key === "ArrowLeft") tour.prev();
    else if (e.key === "Escape") tour.skip();
  }, [tour]);
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  if (!tour.active || !step) return null;
  const total = tour.steps.length;
  const isLast = tour.index === total - 1;
  const centred = !step.target || missing || !rect;

  // Card placement: right, left, below, above the target; else pinned bottom-right.
  let cardStyle: React.CSSProperties;
  const w = Math.min(CARD_W, vw - 24);
  if (centred || vw < 700) {
    cardStyle = centred && (!step.target || missing)
      ? { left: (vw - w) / 2, top: Math.max(16, (vh - cardH) / 2) }
      : { left: (vw - w) / 2, bottom: 12 };
  } else {
    const r = rect!;
    const clampTop = (t: number) => Math.max(12, Math.min(t, vh - cardH - 12));
    if (r.left + r.width + 16 + w < vw) cardStyle = { left: r.left + r.width + 12, top: clampTop(r.top) };
    else if (r.left - 16 - w > 0) cardStyle = { left: r.left - w - 12, top: clampTop(r.top) };
    else if (r.top + r.height + 12 + cardH < vh) cardStyle = { left: Math.max(12, Math.min(r.left, vw - w - 12)), top: r.top + r.height + 12 };
    else if (r.top - 12 - cardH > 0) cardStyle = { left: Math.max(12, Math.min(r.left, vw - w - 12)), top: r.top - cardH - 12 };
    else cardStyle = { right: 16, bottom: 16 };
  }

  const dim = "fixed bg-black/55 transition-all duration-150";
  const hole = rect && !centred ? {
    top: Math.max(0, rect.top), left: Math.max(0, rect.left),
    width: Math.min(rect.width, vw - Math.max(0, rect.left)), height: Math.min(rect.height, vh - Math.max(0, rect.top)),
  } : null;

  return (
    <div aria-live="polite" className="tour-root">
      {hole ? (
        <>
          <div className={clsx(dim, "z-[70]")} style={{ top: 0, left: 0, right: 0, height: hole.top }} />
          <div className={clsx(dim, "z-[70]")} style={{ top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }} />
          <div className={clsx(dim, "z-[70]")} style={{ top: hole.top, left: 0, width: hole.left, height: hole.height }} />
          <div className={clsx(dim, "z-[70]")} style={{ top: hole.top, left: hole.left + hole.width, right: 0, height: hole.height }} />
          <div
            aria-hidden
            className="tour-pulse pointer-events-none fixed z-[71] rounded-[6px] border-2 border-accent"
            style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
          />
        </>
      ) : (
        <div className={clsx(dim, "inset-0 z-[70]")} />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        data-testid="tour-card"
        className="fixed z-[75] rounded-[8px] border border-line-strong bg-panel-2 shadow-[0_18px_48px_rgb(0_0_0/0.6)]"
        style={{ ...cardStyle, width: w }}
      >
        <div className="flex gap-0.5 px-4 pt-3" aria-hidden>
          {tour.steps.map((s, i) => (
            <button
              key={s.id}
              tabIndex={-1}
              onClick={() => tour.goTo(i)}
              title={s.title}
              className={clsx("h-1 flex-1 rounded-full", i < tour.index ? "bg-accent/60" : i === tour.index ? "bg-accent" : "bg-line-strong")}
            />
          ))}
        </div>
        <div className="flex items-center justify-between px-4 pt-2.5">
          <span className="text-[11px] font-semibold tracking-[0.12em] text-accent uppercase">{step.chapter}</span>
          <span className="num text-[11px] text-muted" data-testid="tour-progress">
            Step {tour.index + 1} of {total}
          </span>
        </div>
        <div className="px-4 pt-1.5 pb-3">
          <h2 id="tour-title" className="text-[16px] leading-snug font-semibold text-ink">{step.title}</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{step.body}</p>
          {step.why && (
            <p className="mt-2.5 flex gap-2 text-[12px] leading-relaxed text-ink-2">
              <Lightbulb aria-hidden className="mt-0.5 size-3.5 shrink-0 text-accent" />
              <span><span className="font-medium text-ink">Why it matters: </span>{step.why}</span>
            </p>
          )}
          {step.tryIt && (
            <p className="mt-2.5 flex gap-2 rounded-[6px] border border-accent/25 bg-accent/5 px-2.5 py-2 text-[12px] leading-relaxed text-ink">
              <MousePointerClick aria-hidden className="mt-0.5 size-3.5 shrink-0 text-accent" />
              <span><span className="font-medium">Try it: </span>{step.tryIt}</span>
            </p>
          )}
          {missing && (
            <p className="mt-2 text-[12px] text-warn">This part of the screen hasn't loaded yet - you can continue the tour.</p>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
          <Button variant="ghost" onClick={tour.skip} aria-label="Skip tour">
            <X className="size-3.5" />Skip tour
          </Button>
          <div className="flex items-center gap-1.5">
            <Button onClick={tour.prev} disabled={tour.index === 0} aria-label="Previous step">
              <ArrowLeft className="size-3.5" />Back
            </Button>
            <Button variant="primary" onClick={isLast ? tour.finish : tour.next} aria-label={isLast ? "Finish tour" : "Next step"}>
              {isLast ? "Finish" : "Next"}{!isLast && <ArrowRight className="size-3.5" />}
            </Button>
          </div>
        </div>
        <div className="hidden px-4 pb-2 text-[11px] text-muted sm:block">
          <Kbd>←</Kbd> <Kbd>→</Kbd> to navigate · <Kbd>Esc</Kbd> to exit
        </div>
      </div>
    </div>
  );
}
