import { ArrowRight, PlayCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import { BrandMark } from "@/app/BrandMark";
import { DemoTag, ModeTag } from "@/components/ui";
import { useTour } from "@/features/tour/TourProvider";
import { fmtDate } from "@/lib/format";
import { useFeatures, useMeta } from "@/lib/hooks";

const FEATURES = [
  { title: "Cross-asset overview", text: "Indices, stocks, crypto, commodities, FX and rates on one screen." },
  { title: "Comparison workspace", text: "Rebased performance, risk and correlation across asset classes." },
  { title: "Watchlists", text: "Follow instruments from any market in one table." },
  { title: "Market intelligence", text: "Facts, interpretations and generated analysis kept separate." },
  { title: "Economic calendar", text: "Rate decisions, inflation, GDP and earnings: what's next.", requires: "calendar_events" },
  { title: "Macro indicators", text: "Policy rates, inflation, growth and jobs from official statistics." },
  { title: "Czech real estate", text: "Flat and house prices and affordability across 14 regions.", requires: "real_estate" },
] as const;

/** First-launch screen. Shown once; afterwards the tour can be replayed from the sidebar. */
export function Welcome() {
  const tour = useTour();
  const meta = useMeta();
  const features = useFeatures();
  const shown = FEATURES.filter((f) => !("requires" in f) || features[f.requires]);
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!tour.welcomed) primary.current?.focus();
  }, [tour.welcomed]);
  if (tour.welcomed) return null;

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-bg/85 backdrop-blur-sm" data-testid="welcome">
      <div className="flex min-h-full items-center justify-center p-4">
        <div role="dialog" aria-modal="true" aria-labelledby="welcome-title"
          className="w-full max-w-4xl rounded-[8px] border border-line-strong bg-panel shadow-[0_24px_80px_rgb(0_0_0/0.65)]">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <div className="flex items-center gap-2">
              <BrandMark className="size-5 text-ink" />
              <span className="text-[11px] font-semibold tracking-[0.16em] text-ink-2 uppercase">TS Financial Intelligence</span>
            </div>
          </div>
          <div className="grid gap-0 md:grid-cols-[1.1fr_1fr]">
            <div className="border-line p-6 md:border-r md:p-8">
              <h1 id="welcome-title" className="page-title text-[24px] text-ink">
                Learn how the financial world fits together.
              </h1>
              <p className="mt-3 max-w-prose text-[14px] leading-relaxed text-ink-2">
                One place to understand the financial world: equities, crypto, commodities, currencies and interest rates
                {features.real_estate ? ", plus Czech housing," : ""} side by side. Every metric is explained where you meet it, and every number traces back to its source.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  ref={primary}
                  onClick={() => tour.start(0)}
                  className="inline-flex h-10 items-center gap-2 rounded-[6px] bg-accent px-4 text-[14px] font-semibold text-accent-ink hover:brightness-110"
                >
                  <PlayCircle className="size-4" />Start guided tour
                </button>
                <button
                  onClick={tour.dismissWelcome}
                  className="inline-flex h-10 items-center gap-2 rounded-[6px] border border-line-strong bg-panel-2 px-4 text-[14px] font-medium text-ink hover:bg-panel-3"
                >
                  Explore dashboard<ArrowRight className="size-4" />
                </button>
              </div>
              <p className="mt-2.5 text-[12px] text-muted">The guided tour takes about 4 minutes and uses the real screens. Skip it any time.</p>
              <div className="mt-6 flex items-start gap-2.5 border-t border-line pt-4">
                {features.demo ? <DemoTag className="mt-0.5 shrink-0" /> : <ModeTag className="mt-0.5 shrink-0" mode="eod" />}
                <p className="text-[12px] leading-relaxed text-ink-2">
                  {features.demo ? (
                    <>Runs on a deterministic demonstration dataset{meta.data?.as_of ? ` (as of ${fmtDate(meta.data.as_of)})` : ""}.
                      Simulated values are labelled as such; they are not real market data.</>
                  ) : (
                    <>Uses end-of-day and official data from public sources{meta.data?.as_of ? `, latest ${fmtDate(meta.data.as_of)}` : ""}.
                      Nothing is live or simulated; every figure names its source and retrieval time under Data &amp; sources.</>
                  )}
                </p>
              </div>
            </div>
            <dl className="divide-y divide-line p-6 md:p-8">
              {shown.map((f) => (
                <div key={f.title} className="py-2.5 first:pt-0 last:pb-0">
                  <dt className="text-[13px] font-medium text-ink">{f.title}</dt>
                  <dd className="mt-0.5 text-[12px] leading-relaxed text-muted">{f.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}
