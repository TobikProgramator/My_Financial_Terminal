import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button, ErrorState, LoadingRows, Modal, ModeTag, Panel } from "@/components/ui";
import { modeOf } from "@/lib/dataMode";
import { useTour } from "@/features/tour/TourProvider";
import { api } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useMeta } from "@/lib/hooks";
import { KEYS, storage } from "@/lib/storage";
import { ProviderBar } from "@/pages/realestate/shared";

export function DataPage() {
  const { data, error, isLoading, refetch } = useMeta();
  const tour = useTour();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  const refresh = async () => {
    setRefreshing(true);
    setRefreshMsg(null);
    try {
      const r = await api.refresh();
      const failed = r.runs.filter((x) => x.status === "failed").length;
      setRefreshMsg(r.runs.length === 0 ? "No real sources are enabled."
        : failed ? `${r.runs.length - failed} of ${r.runs.length} sources refreshed; ${failed} failed (see below).`
          : `All ${r.runs.length} real sources refreshed.`);
      await qc.invalidateQueries();
    } catch (e) {
      setRefreshMsg(e instanceof Error ? e.message : "Refresh failed.");
    } finally {
      setRefreshing(false);
    }
  };

  const reset = async () => {
    await api.resetDemo();
    storage.remove(KEYS.dashboardLayout);
    await qc.invalidateQueries();
    setConfirm(false);
    setDone(true);
    tour.resetOnboarding();
  };

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  return (
    <div className="space-y-3">
      <div>
        <h1 className="page-title">Data &amp; sources</h1>
        <p className="text-[12px] text-muted">Where every number comes from, how fresh it is and how it got here.</p>
      </div>
      <Panel title="Sources">
        {isLoading || !data ? <LoadingRows /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[12px]">
              <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
                <tr>
                  <th scope="col" className="px-3 py-1.5 text-left font-medium">Source</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">Type</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">Data mode</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">Status</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">Terms</th>
                </tr>
              </thead>
              <tbody>
                {data.sources.map((s) => (
                  <tr key={s.id} className="border-b border-line/60 align-top">
                    <td className="px-3 py-2"><span className="font-medium text-ink">{s.name}</span>{s.url && <a href={s.url} target="_blank" rel="noreferrer" className="block text-[11px] text-accent">{s.url}</a>}</td>
                    <td className="px-2 py-2 text-ink-2 capitalize">{s.kind}</td>
                    <td className="px-2 py-2"><ModeTag mode={modeOf(s)} /></td>
                    <td className="px-2 py-2">
                      {s.last_error && <span className="block text-ink"><span className="text-down">Last refresh failed:</span> {s.last_error}</span>}
                      <span className="text-ink-2">{s.in_use ? "In use" : "Not in use"}{s.last_success_at ? ` · last retrieved ${fmtDateTime(s.last_success_at)}` : " · never retrieved"}</span>
                    </td>
                    <td className="max-w-sm px-2 py-2 text-[12px] text-muted">{s.license_note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Panel title="Real data providers" actions={
          <Button onClick={refresh} disabled={refreshing}><RefreshCw aria-hidden className={refreshing ? "size-3.5 animate-spin" : "size-3.5"} />{refreshing ? "Refreshing…" : "Refresh now"}</Button>
        }>
          <div className="space-y-2 p-3 text-[12px] text-ink-2">
            {refreshMsg && <p role="status" className="text-ink">{refreshMsg}</p>}
            <ul className="divide-y divide-line/60">
              {data?.coverage.map((c) => {
                const src = data.sources.find((x) => x.id === c.source_id);
                return (
                  <li key={c.source_id} className="py-1.5">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium text-ink">{c.name}</span>
                      <span className={c.enabled ? "text-ink-2" : "text-muted"}>
                        {c.enabled ? "enabled" : c.needs_key ? `needs a free key: set ${c.setting} in backend/.env` : `disabled (${c.setting}=false)`}
                      </span>
                      {src?.last_error && <span className="text-down">failed</span>}
                    </p>
                    <p className="text-muted">{[...c.instruments, ...c.indicators].join(" · ")}</p>
                  </li>
                );
              })}
            </ul>
            <p className="text-muted">
              Series appear only after a successful, validated fetch; a failed provider keeps the last good data and
              every affected page says so. Nothing is simulated or filled in. US stocks and ETFs need a free Twelve Data
              key (daily prices); their fundamentals then come from SEC EDGAR filings automatically. Index levels (S&amp;P 500, Dow, Nasdaq-100, Euro Stoxx 50, DAX, Nikkei 225) are
              copyrighted by their owners and only load with ENABLE_LICENSED_INDICES=true, for personal use. Instruments without a
              usable free source (FTSE 100, PX, gold, silver, copper, wheat, Czech 10Y yields), a release calendar and Czech regional
              rents are not shown (see docs/DATA_SOURCES.md).
            </p>
          </div>
        </Panel>
        <Panel title="Recent ingestion runs">
          {isLoading || !data ? <LoadingRows /> : (
            <ul className="divide-y divide-line text-[12px]">
              {data.ingestion_runs.map((r) => (
                <li key={r.id} className="flex items-start gap-3 px-3 py-1.5">
                  <span className="num text-muted">#{r.id}</span>
                  <span className="w-20 font-medium text-ink">{r.source_id}</span>
                  <span className={r.status === "ok" ? "text-up" : r.status === "failed" ? "text-down" : "text-warn"}>{r.status}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-2">{r.message}</span>
                  <span className="num text-[11px] text-muted">{fmtDateTime(r.started_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <section aria-labelledby="on-demand-sources" className="space-y-1.5">
        <h2 id="on-demand-sources" className="text-[13px] font-semibold text-ink">On-demand sources</h2>
        <p className="text-[12px] text-muted">Queried only when you search, never on a schedule; answers are cached to save the monthly quota.</p>
        <ProviderBar />
      </section>
      <Panel title="Workspace controls">
        <div className="flex flex-wrap items-center gap-3 p-3">
          <Button onClick={() => setConfirm(true)}><RotateCcw className="size-3.5" />Reset workspace &amp; restart onboarding</Button>
          <Button variant="ghost" onClick={() => tour.start(0)}>Replay guided tour</Button>
          {done && <span role="status" className="text-[12px] text-up">Workspace reset.</span>}
          <p className="w-full text-[12px] text-muted">Reset restores the starter watchlists, comparison and note, clears dashboard layout, and shows the welcome screen again. Market data is not changed.</p>
        </div>
      </Panel>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Reset the workspace?">
        <p className="text-[13px] text-ink-2">Your watchlists, saved comparisons and notes will be replaced by the starter set.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setConfirm(false)}>Cancel</Button>
          <Button variant="danger" onClick={reset}>Reset</Button>
        </div>
      </Modal>
    </div>
  );
}
