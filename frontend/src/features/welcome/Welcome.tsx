import { ArrowRight, BarChart3, Building2, CalendarDays, GitCompareArrows, Newspaper, PlayCircle, Star } from "lucide-react";
import { useEffect, useRef } from "react";
import { DemoTag } from "@/components/ui";
import { useTour } from "@/features/tour/TourProvider";
import { fmtDate } from "@/lib/format";
import { useMeta } from "@/lib/hooks";

const FEATURES = [
  { icon: BarChart3, title: "Cross-asset overview", text: "Indices, stocks, crypto, commodities, FX and rates on one screen." },
  { icon: GitCompareArrows, title: "Comparison workspace", text: "Rebased performance, risk and correlation across asset classes." },
  { icon: Star, title: "Watchlists", text: "Follow instruments from any market in one table." },
  { icon: Newspaper, title: "Market intelligence", text: "Facts, interpretations and generated analysis kept separate." },
  { icon: CalendarDays, title: "Economic calendar", text: "Rate decisions, inflation, GDP and earnings - what's next." },
  { icon: Building2, title: "Czech real estate", text: "Prices, rents, yields and affordability across 14 regions." },
];

/** First-launch screen. Shown once; afterwards the tour can be replayed from the sidebar. */
export function Welcome() {
  const tour = useTour();
  const meta = useMeta();
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!tour.welcomed) primary.current?.focus();
  }, [tour.welcomed]);
  if (tour.welcomed) return null;

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-bg/85 backdrop-blur-sm" data-testid="welcome">
      <div className="flex min-h-full items-center justify-center p-4">
        <div role="dialog" aria-modal="true" aria-labelledby="welcome-title"
          className="w-full max-w-4xl border border-line-strong bg-panel shadow-[0_24px_80px_rgb(0_0_0/0.65)]">
          <div className="flex items-center justify-between border-b border-line px-5 py-2.5">
            <div className="flex items-center gap-2">
              <BarChart3 aria-hidden className="size-4 text-accent" strokeWidth={2.25} />
              <span className="text-[11px] font-semibold tracking-[0.16em] text-ink-2 uppercase">TS Financial Intelligence</span>
            </div>
            <span className="num text-[11px] text-muted">v0.1 · research terminal</span>
          </div>
          <div className="grid gap-0 md:grid-cols-[1.1fr_1fr]">
            <div className="border-line p-6 md:border-r md:p-8">
              <p className="text-[11px] font-semibold tracking-[0.14em] text-accent uppercase">One place to understand the financial world</p>
              <h1 id="welcome-title" className="mt-3 text-[26px] leading-tight font-semibold tracking-tight text-ink">
                A unified research terminal for global markets.
              </h1>
              <p className="mt-3 text-[13.5px] leading-relaxed text-ink-2">
                Explore equities, crypto, commodities, currencies and interest rates side by side; research individual
                assets; compare investments across asset classes; follow the economic calendar; and analyse Czech
                residential property markets - with every number traceable to its source.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  ref={primary}
                  onClick={() => tour.start(0)}
                  className="inline-flex h-10 items-center gap-2 rounded-[4px] bg-accent px-4 text-[13.5px] font-semibold text-accent-ink hover:bg-[#f5b85a]"
                >
                  <PlayCircle className="size-4" />Start interactive demo
                </button>
                <button
                  onClick={tour.dismissWelcome}
                  className="inline-flex h-10 items-center gap-2 rounded-[4px] border border-line-strong bg-panel-2 px-4 text-[13.5px] font-medium text-ink hover:bg-panel-3"
                >
                  Explore dashboard<ArrowRight className="size-4" />
                </button>
              </div>
              <p className="mt-2.5 text-[11.5px] text-muted">The guided tour takes about 4 minutes and uses the real screens. Skip it any time.</p>
              <div className="mt-6 flex items-start gap-2.5 rounded-[4px] border border-demo/30 bg-demo/5 p-3">
                <DemoTag className="mt-0.5 shrink-0" />
                <p className="text-[12px] leading-relaxed text-ink-2">
                  Runs on a deterministic demonstration dataset{meta.data?.as_of ? ` (as of ${fmtDate(meta.data.as_of)})` : ""} -
                  no API keys or accounts needed. Prices, news, macro figures and property values are simulated and
                  labelled as such; they are not real market data.
                </p>
              </div>
            </div>
            <ul className="grid grid-cols-1 gap-px bg-line sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
              {FEATURES.map((f) => (
                <li key={f.title} className="bg-panel p-4">
                  <f.icon aria-hidden className="size-4 text-ink-2" strokeWidth={1.75} />
                  <p className="mt-2 text-[12.5px] font-semibold text-ink">{f.title}</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted">{f.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
