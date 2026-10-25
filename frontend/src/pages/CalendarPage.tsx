import clsx from "clsx";
import { Fragment, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { TimeChart } from "@/components/charts/TimeChart";
import { fmtEventValue, ImportanceDots, IndicatorTile, KindIcon } from "@/components/MarketBits";
import { Delta, DemoTag, EmptyState, ErrorState, LoadingRows, Panel, Segmented, Skeleton, SourceBadge } from "@/components/ui";
import { fmtDate, fmtNum, fmtPeriod } from "@/lib/format";
import { useCalendar, useFeatures, useIndicator, useIndicators } from "@/lib/hooks";
import type { CalendarEvent } from "@/lib/types";

const REGIONS = [{ value: "all", label: "All" }, { value: "US", label: "US" }, { value: "EU", label: "Euro area" }, { value: "CZ", label: "Czechia" }];
const KINDS = [{ value: "all", label: "All" }, { value: "rate_decision", label: "Central banks" }, { value: "data_release", label: "Data" }, { value: "earnings", label: "Earnings" }];
const IMPORTANCE = [{ value: "1", label: "All" }, { value: "2", label: "Medium+" }, { value: "3", label: "High" }];

export function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const region = params.get("region") ?? "all";
  const kind = params.get("kind") ?? "all";
  const imp = params.get("importance") ?? "1";
  const indicatorId = params.get("indicator") ?? "FED_FUNDS";
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v === "all" || (k === "importance" && v === "1")) n.delete(k); else n.set(k, v);
    setParams(n, { replace: true });
  };
  const cal = useCalendar({ region: region === "all" ? undefined : region, min_importance: Number(imp) });
  const events = (cal.data?.events ?? []).filter((e) => kind === "all" || e.kind === kind);
  const asOf = cal.data?.as_of;
  const indicators = useIndicators();
  const { calendar_events: hasEvents } = useFeatures();

  return (
    <div className="space-y-3">
      <div>
        <h1 className="page-title">{hasEvents ? <>Economic calendar &amp; macro</> : "Macro indicators"}</h1>
        {hasEvents ? (
          <p className="text-[12px] text-muted">
            Scheduled releases and decisions around {asOf ? fmtDate(asOf) : "the data date"}. Dates and consensus figures are illustrative; previous/actual values come from the indicator series. <DemoTag className="ml-1 align-middle" />
          </p>
        ) : (
          <p className="text-[12px] text-muted">
            Policy rates, inflation, growth and labour data from official statistics. No real release calendar is connected, so scheduled events and consensus figures are not shown.
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 2xl:grid-cols-12">
        {hasEvents && <Panel tour="calendar-table" className="2xl:col-span-7" title="Events"
          actions={
            <div className="flex flex-wrap gap-1.5">
              <Segmented label="Region" size="xs" options={REGIONS} value={region} onChange={(v) => set("region", v)} />
              <Segmented label="Type" size="xs" options={KINDS} value={kind} onChange={(v) => set("kind", v)} />
              <Segmented label="Importance" size="xs" options={IMPORTANCE} value={imp} onChange={(v) => set("importance", v)} />
            </div>
          }>
          {cal.error ? <ErrorState error={cal.error} compact onRetry={() => cal.refetch()} /> : cal.isLoading ? <LoadingRows rows={12} /> :
            events.length === 0 ? <EmptyState title="No events match these filters" /> : <EventsTable events={events} asOf={asOf!} />}
        </Panel>}
        <div className={clsx("space-y-3", hasEvents ? "2xl:col-span-5" : "2xl:col-span-12")}>
          <Panel title="Indicators" subtitle="Select one to see its history">
            {indicators.isLoading ? <LoadingRows /> : (
              <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3">
                {(indicators.data?.items ?? []).map((i) => (
                  <IndicatorTile key={i.id} ind={i} active={i.id === indicatorId} onClick={() => set("indicator", i.id)} />
                ))}
                {/* fillers complete the last row (2 columns on phones, 3 from sm) */}
                {Array.from({ length: (2 - ((indicators.data?.items.length ?? 0) % 2)) % 2 }, (_, k) => (
                  <div key={`f2-${k}`} aria-hidden className="bg-panel sm:hidden" />
                ))}
                {Array.from({ length: (3 - ((indicators.data?.items.length ?? 0) % 3)) % 3 }, (_, k) => (
                  <div key={`f3-${k}`} aria-hidden className="hidden bg-panel sm:block" />
                ))}
              </div>
            )}
          </Panel>
          <IndicatorDetail id={indicatorId} />
        </div>
      </div>
    </div>
  );
}

function EventsTable({ events, asOf }: { events: CalendarEvent[]; asOf: string }) {
  let dividerShown = false;
  const th = "px-2 py-1.5 font-medium text-right";
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-[12px]">
        <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
          <tr>
            <th scope="col" className="px-3 py-1.5 text-left font-medium">Date (UTC)</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">Region</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">Event</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium"><span className="sr-only">Importance</span></th>
            <th scope="col" className={th}>Actual</th>
            <th scope="col" className={th}>Consensus</th>
            <th scope="col" className={th}>Previous</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const showDivider = !dividerShown && e.status === "upcoming";
            if (showDivider) dividerShown = true;
            const surprise = e.surprise;
            return (
              <Fragment key={e.id}>
                {showDivider && (
                  <tr aria-label="Data date">
                    <td colSpan={7} className="border-y border-line-strong bg-panel-2 px-3 py-1 text-[11px] font-semibold tracking-wider text-ink-2 uppercase">
                      Data as of {fmtDate(asOf)} · upcoming
                    </td>
                  </tr>
                )}
                <tr className={clsx("border-b border-line/60", e.status === "released" && "text-ink-2")}>
                  <td className="num px-3 py-1.5 whitespace-nowrap text-ink-2">{fmtDate(e.scheduled_at, false)} {e.scheduled_at.slice(11, 16)}</td>
                  <td className="px-2 text-[11px] font-semibold text-ink-2">{e.region}</td>
                  <td className="px-2">
                    <span className="flex items-center gap-1.5">
                      <KindIcon kind={e.kind} />
                      <span className={e.status === "upcoming" ? "text-ink" : ""}>{e.title}</span>
                    </span>
                    {(e.related_instruments.length > 0 || e.notes) && (
                      <span className="mt-0.5 flex flex-wrap items-center gap-1 pl-5 text-[11px] text-muted">
                        {e.related_instruments.slice(0, 5).map((r) => {
                          const mv = e.market_reaction?.find((x) => x.id === r);
                          return (
                            <Link key={r} to={`/asset/${r}`} className="inline-flex items-center gap-1 rounded-[4px] bg-panel-2 px-1 text-ink-2 hover:text-ink"
                              data-tip={mv ? `${r} close-to-close on the release day. Shown for context; not attributed to the release.` : undefined}>
                              {r}{mv && <Delta value={mv.change} quoteType={mv.quote_type} digits={1} />}
                            </Link>
                          );
                        })}
                        {(e.market_reaction?.length ?? 0) > 0 && <span>move on the day</span>}
                        {e.notes && <span>{e.notes}</span>}
                      </span>
                    )}
                  </td>
                  <td className="px-2"><ImportanceDots n={e.importance} /></td>
                  <td className="num px-2 text-right">
                    {e.actual !== null ? (
                      <span className={clsx("font-medium", "text-ink")}
                        data-tip={surprise !== null && surprise !== 0 ? `${surprise > 0 ? "Above" : "Below"} consensus by ${fmtNum(Math.abs(surprise), 2)}` : "In line with consensus"}>
                        {fmtEventValue(e.actual, e.unit)}{surprise !== null && surprise !== 0 && (surprise > 0 ? " ▲" : " ▼")}
                      </span>
                    ) : e.values_withheld ? (
                      <span className="text-muted" data-tip="Simulated event: its values are withheld because this indicator now uses real data. See the indicator history.">withheld</span>
                    ) : <span className="text-muted">{e.status === "upcoming" ? "pending" : "—"}</span>}
                  </td>
                  <td className="num px-2 text-right">{fmtEventValue(e.consensus, e.unit)}</td>
                  <td className="num px-2 text-right">{fmtEventValue(e.previous, e.unit)}</td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
      <p className="px-3 py-1.5 text-[12px] text-muted">▲/▼ marks a surprise versus consensus. Times in UTC.</p>
    </div>
  );
}

function IndicatorDetail({ id }: { id: string }) {
  const { data, error, isLoading } = useIndicator(id);
  const series = useMemo(() => {
    if (!data?.history) return [];
    const pts = data.history.map((h) => ({ t: h.period, v: h.value }));
    return [{ id: data.id, label: data.name, color: "#5b9cf5", points: pts }];
  }, [data]);
  const fmt = useMemo(() => (v: number) => fmtNum(v, data?.unit === "k jobs" ? 0 : 2), [data?.unit]);
  if (error) return <ErrorState error={error} compact />;
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;
  return (
    <Panel title={data.name} subtitle={`${data.region} · ${data.unit} · ${data.frequency === "D" ? "changes at decision dates" : data.frequency === "M" ? "monthly" : "quarterly"}`}
      actions={<SourceBadge p={data.provenance} />}>
      <TimeChart series={series} format={fmt} step={data.frequency === "D"} height={220} legend={false}
        ariaLabel={`${data.name} history`} />
      <div className="grid grid-cols-3 gap-px border-t border-line bg-line text-[12px]">
        <div className="bg-panel px-3 py-2"><div className="text-[11px] text-muted uppercase">Latest</div>
          <div className="num text-ink">{data.latest ? `${fmtEventValue(data.latest.value, data.unit)} · ${fmtPeriod(data.latest.period, data.frequency)}` : "—"}</div></div>
        <div className="bg-panel px-3 py-2"><div className="text-[11px] text-muted uppercase">Previous</div>
          <div className="num text-ink">{data.previous ? fmtEventValue(data.previous.value, data.unit) : "—"}</div></div>
        <div className="bg-panel px-3 py-2"><div className="text-[11px] text-muted uppercase">A year earlier</div>
          <div className="num text-ink">{data.year_ago ? fmtEventValue(data.year_ago.value, data.unit) : "—"}</div></div>
      </div>
      {data.description && <p className="border-t border-line px-3 py-2 text-[12px] text-muted">{data.description}</p>}
      {((data.related_instruments?.length ?? 0) > 0 || (data.news?.length ?? 0) > 0) && (
        <div className="space-y-2 border-t border-line px-3 py-2.5 text-[12px]">
          {(data.related_instruments?.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-muted">Instruments in related coverage</span>
              {data.related_instruments!.map((r) => (
                <Link key={r.id} to={`/asset/${r.id}`} data-tip={`${r.name} · ${r.mentions} mention${r.mentions === 1 ? "" : "s"}`}
                  className="rounded-[4px] border border-line-strong px-1.5 py-0.5 text-ink hover:bg-panel-3">{r.id}</Link>
              ))}
              {data.related_instruments!.length > 1 && (
                <Link to={`/compare?ids=${data.related_instruments!.slice(0, 6).map((r) => r.id).join(",")}&range=1Y`}
                  className="px-1 text-accent hover:underline">Compare →</Link>
              )}
            </div>
          )}
          {(data.news?.length ?? 0) > 0 && (
            <ul className="space-y-0.5">
              {data.news!.map((n) => (
                <li key={n.id}>
                  <Link to={`/intelligence?item=${n.id}`} className="text-ink-2 hover:text-ink">{n.headline}</Link>
                  <span className="num ml-2 text-muted">{fmtDate(n.published_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}
