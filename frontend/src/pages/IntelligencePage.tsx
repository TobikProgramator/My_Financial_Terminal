import clsx from "clsx";
import { Bot, CheckCircle2, CircleDashed, ExternalLink, Info, Quote } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { fmtEventValue, KindIcon } from "@/components/MarketBits";
import { DemoTag, EmptyState, ErrorState, LoadingRows, ModeTag, Panel, RowSource, Segmented } from "@/components/ui";
import { provenanceMode } from "@/lib/dataMode";
import { fmtDateTime } from "@/lib/format";
import { useNews } from "@/lib/hooks";
import type { Fact, NewsItem } from "@/lib/types";

const CATS = [
  { value: "all", label: "All" }, { value: "macro", label: "Macro" }, { value: "equities", label: "Equities" },
  { value: "rates", label: "Rates" }, { value: "commodities", label: "Commodities" }, { value: "crypto", label: "Crypto" },
  { value: "real_estate", label: "Real estate" },
];

export function IntelligencePage() {
  const [params, setParams] = useSearchParams();
  const cat = params.get("category") ?? "all";
  const instrument = params.get("instrument") ?? undefined;
  const { data, error, isLoading, refetch } = useNews({ category: cat === "all" ? undefined : cat, instrument });
  const items = data?.items ?? [];
  const selected = items.find((i) => i.id === params.get("item")) ?? items[0];
  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(params);
    if (v === null || v === "all") n.delete(k); else n.set(k, v);
    if (k === "category") n.delete("item");
    setParams(n, { replace: true });
  };

  return (
    <div className="space-y-3">
      <div>
        <h1 className="page-title">Market intelligence</h1>
        <p className="text-[12px] text-muted">Developments linked to instruments, indicators and events - with observations, interpretation and analysis kept apart.</p>
      </div>
      <div className="flex items-start gap-2.5 rounded-[6px] border border-line px-3 py-2 text-[12px] text-ink-2">
        <DemoTag className="mt-0.5 shrink-0" />
        {items.some((n) => !n.provenance.is_demo) ? (
          <p>
            <strong className="text-ink">Real:</strong> central-bank press releases (ECB, Federal Reserve, CNB), with a link to the original.
            They carry no computed observations or analysis. <strong className="text-ink">Simulated:</strong> every item marked with the hatch,
            which describes events that exist only in the demonstration dataset.
          </p>
        ) : (
          <p>
            No news source is connected. These items are <strong className="text-ink">demonstration content</strong> describing events that
            exist only in the simulated dataset - they are not real headlines and have no external source links.
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[380px_1fr]">
        <Panel title="Feed" actions={null}>
          <div className="border-b border-line px-2 py-2 overflow-x-auto">
            <Segmented label="Category" size="xs" options={CATS} value={cat} onChange={(v) => set("category", v)} />
          </div>
          {instrument && (
            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-[12px]">
              <span className="text-ink-2">Mentioning <Link to={`/asset/${instrument}`} className="font-medium text-ink hover:underline">{instrument}</Link></span>
              <button onClick={() => set("instrument", null)} className="text-muted hover:text-ink">Clear filter</button>
            </div>
          )}
          {error ? <ErrorState error={error} compact onRetry={() => refetch()} /> : isLoading ? <LoadingRows rows={8} /> : items.length === 0 ? (
            <EmptyState
              title={instrument ? `No ${cat === "all" ? "" : `${cat.replace("_", " ")} `}items mention ${instrument}` : "No items in this category"}
              action={instrument ? <button onClick={() => set("instrument", null)} className="text-[12px] text-accent hover:underline">Clear the instrument filter</button>
                : cat !== "all" ? <button onClick={() => set("category", null)} className="text-[12px] text-accent hover:underline">Show all categories</button> : undefined} />
          ) : (
            <ul className="divide-y divide-line">
              {items.map((n) => (
                <li key={n.id}>
                  <button onClick={() => set("item", n.id)} aria-current={n.id === selected?.id}
                    className={clsx("block w-full px-3 py-2 text-left", n.id === selected?.id ? "bg-panel-3" : "hover:bg-panel-2")}>
                    <div className="flex items-center gap-2 text-[11px] text-muted">
                      <RowSource sourceId={n.provenance.source_id} />
                      <span className="tracking-wider uppercase">{n.provenance.is_demo ? n.category.replace("_", " ") : n.source_label}</span>
                      <span className="num">{fmtDateTime(n.published_at)}</span>
                    </div>
                    <p className="mt-0.5 text-[13px] leading-snug font-medium text-ink">{n.headline}</p>
                    <p className="mt-1 flex flex-wrap gap-1">
                      {n.related_instruments.slice(0, 5).map((r) => (
                        <span key={r} className="rounded-[4px] bg-panel-2 px-1 text-[11px] text-ink-2">{r}</span>
                      ))}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <div data-tour="intel-detail">
          {selected ? <Detail item={selected} /> : !isLoading && <Panel><EmptyState title="Select an item" /></Panel>}
        </div>
      </div>
    </div>
  );
}

function SectionLabel({ icon: Icon, label, tone, help }: { icon: typeof Info; label: string; tone: string; help: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className={clsx("inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-px text-[11px] font-semibold tracking-wider uppercase", tone)}>
        <Icon aria-hidden className="size-3" />{label}
      </span>
      <span className="text-[11px] text-muted">{help}</span>
    </div>
  );
}

function FactRow({ f }: { f: Fact }) {
  const link = f.instrument_id ? `/asset/${f.instrument_id}` : f.indicator_id ? `/calendar?indicator=${f.indicator_id}`
    : f.region_id ? `/real-estate?region=${f.region_id}` : f.event_id ? "/calendar" : null;
  return (
    <li className="flex gap-2 py-1 text-[13px] leading-relaxed">
      {f.status === "ok" ? <CheckCircle2 aria-label="Computed from stored data" className="mt-0.5 size-3.5 shrink-0 text-up" />
        : <CircleDashed aria-label="Unavailable" className="mt-0.5 size-3.5 shrink-0 text-muted" />}
      <span className={clsx(f.status === "ok" ? "text-ink" : "text-muted")}>
        {f.text}
        {link && <Link to={link} className="ml-1.5 text-[11px] whitespace-nowrap text-accent hover:underline">view data →</Link>}
      </span>
    </li>
  );
}

function Detail({ item }: { item: NewsItem }) {
  return (
    <Panel>
      <article className="space-y-4 p-4">
        <header>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <span className="tracking-wider uppercase">{item.category.replace("_", " ")}</span>
            <span>·</span>
            <span className="num">Published {fmtDateTime(item.published_at)}</span>
            <span>·</span>
            <span>Reported by {item.source_label}</span>
            {item.provenance.is_demo ? <DemoTag /> : <ModeTag mode={provenanceMode(item.provenance)} />}
          </div>
          <h2 className="mt-1.5 text-[18px] leading-snug font-semibold tracking-tight">{item.headline}</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{item.summary}</p>
          {item.url ? (
            <a href={item.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[12px] text-accent">Original source <ExternalLink className="size-3" /></a>
          ) : (
            <p className="mt-1 text-[11px] text-muted">No external source link: demonstration content.</p>
          )}
        </header>

        {(item.facts?.length ?? 0) > 0 ? (
          <section className="space-y-1.5">
            <SectionLabel icon={CheckCircle2} label="Observations" tone="border-line-strong text-ink" help="Computed from our stored data when you open this item, so they match the charts; not independently reported" />
            <ul>{item.facts?.map((f, i) => <FactRow key={i} f={f} />)}</ul>
          </section>
        ) : !item.provenance.is_demo && (
          <p className="text-[12px] text-muted">
            This is the issuer&apos;s own release: read it at the original link. No observations, interpretation or analysis
            are added. The linked instruments and indicators below are the issuer&apos;s currency area, not a claim about market impact.
          </p>
        )}

        {item.interpretations && item.interpretations.length > 0 && (
          <section className="space-y-1.5">
            <SectionLabel icon={Quote} label="Interpretation" tone="border-line-strong text-ink" help="A view attributed to a named source: not an observation and not verified" />
            {item.interpretations.map((x, i) => (
              <blockquote key={i} className="border-l border-line-strong pl-3 text-[13px] leading-relaxed text-ink-2">
                “{x.text}” <span className="text-[11px] whitespace-nowrap text-muted">— {x.attributed_to}</span>
              </blockquote>
            ))}
          </section>
        )}

        {item.analysis && (
          <section className="space-y-1.5">
            <SectionLabel icon={Bot} label="Generated analysis" tone="border-line-strong text-ink" help={`Method: ${item.analysis.method}`} />
            <p className="rounded-[6px] border border-line bg-bg/40 px-3 py-2 text-[13px] leading-relaxed text-ink-2">{item.analysis.text}</p>
          </section>
        )}

        <section className="grid grid-cols-1 gap-3 border-t border-line pt-3 md:grid-cols-3">
          <div>
            <h3 className="text-[11px] font-semibold tracking-wider text-muted uppercase">Instruments</h3>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {item.related_instruments.map((r) => (
                <Link key={r} to={`/asset/${r}`} className="rounded-[4px] border border-line-strong px-1.5 py-0.5 text-[12px] text-ink hover:bg-panel-3">{r}</Link>
              ))}
              {item.related_instruments.length > 1 && (
                <Link to={`/compare?ids=${item.related_instruments.slice(0, 8).join(",")}&range=1M`} className="rounded-[4px] px-1.5 py-0.5 text-[12px] text-accent hover:underline">Compare all →</Link>
              )}
            </div>
          </div>
          <div>
            <h3 className="text-[11px] font-semibold tracking-wider text-muted uppercase">Indicators</h3>
            <ul className="mt-1.5 space-y-0.5">
              {item.indicators?.length ? item.indicators.map((i) => (
                <li key={i.id}><Link to={`/calendar?indicator=${i.id}`} className="text-[12px] text-ink-2 hover:text-ink">{i.name}</Link></li>
              )) : <li className="text-[12px] text-muted">—</li>}
            </ul>
          </div>
          <div>
            <h3 className="text-[11px] font-semibold tracking-wider text-muted uppercase">Events</h3>
            <ul className="mt-1.5 space-y-1">
              {item.events?.length ? item.events.map((e) => (
                <li key={e.id} className="flex items-start gap-1.5 text-[12px]">
                  <KindIcon kind={e.kind as never} />
                  <span>
                    <span className="text-ink-2">{e.title}</span>
                    <span className="num block text-[11px] text-muted">
                      {fmtDateTime(e.scheduled_at)}{e.actual !== null ? ` · actual ${fmtEventValue(e.actual, e.unit)}` : e.consensus !== null ? ` · cons ${fmtEventValue(e.consensus, e.unit)}` : ""}
                    </span>
                  </span>
                </li>
              )) : <li className="text-[12px] text-muted">—</li>}
            </ul>
          </div>
        </section>
      </article>
    </Panel>
  );
}
