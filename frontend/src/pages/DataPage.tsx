import { useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button, DemoTag, ErrorState, LoadingRows, Modal, Panel } from "@/components/ui";
import { useTour } from "@/features/tour/TourProvider";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useMeta } from "@/lib/hooks";
import { KEYS, storage } from "@/lib/storage";

export function DataPage() {
  const { data, error, isLoading, refetch } = useMeta();
  const tour = useTour();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);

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
        <h1 className="text-[17px] font-semibold tracking-tight">Data &amp; sources</h1>
        <p className="text-[12px] text-muted">Where every number comes from, how fresh it is and how it got here.</p>
      </div>
      <Panel title="Sources">
        {isLoading || !data ? <LoadingRows /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[12px]">
              <thead className="border-b border-line text-[10.5px] tracking-wider text-muted uppercase">
                <tr>
                  <th scope="col" className="px-3 py-1.5 text-left font-medium">Source</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">Type</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">Freshness</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">Status</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-medium">Terms</th>
                </tr>
              </thead>
              <tbody>
                {data.sources.map((s) => (
                  <tr key={s.id} className="border-b border-line/60 align-top">
                    <td className="px-3 py-2"><span className="font-medium text-ink">{s.name}</span>{s.url && <a href={s.url} target="_blank" rel="noreferrer" className="block text-[10.5px] text-accent">{s.url}</a>}</td>
                    <td className="px-2 py-2">{s.is_demo ? <DemoTag /> : <span className="text-ink-2 capitalize">{s.kind}</span>}</td>
                    <td className="px-2 py-2 text-ink-2 uppercase">{s.freshness}</td>
                    <td className="px-2 py-2">
                      {s.last_error ? <span className="text-down">Failed: {s.last_error}</span>
                        : <span className="text-ink-2">{s.in_use ? "In use" : "Not in use"}{s.last_success_at ? ` · ingested ${fmtDate(s.last_success_at)}` : ""}</span>}
                    </td>
                    <td className="max-w-sm px-2 py-2 text-[11.5px] text-muted">{s.license_note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Panel title="Optional live providers">
          <div className="space-y-2 p-3 text-[12.5px] text-ink-2">
            {data && Object.entries(data.providers).map(([k, p]) => (
              <p key={k}><span className="font-medium text-ink">{p.description}</span> - {p.enabled ? <span className="text-up">enabled</span> : <span className="text-muted">disabled</span>}</p>
            ))}
            <p className="text-[12px] text-muted">
              Enable with <code className="num text-ink">ENABLE_CNB_FX=true</code> in <code className="num text-ink">backend/.env</code> and run
              <code className="num ml-1 text-ink">python -m app.cli seed</code>. If the provider is unreachable, the demo series are kept and the failure is
              logged below. Other adapters (equities, crypto, news, property) are documented in docs/DATA_SOURCES.md but not implemented.
            </p>
          </div>
        </Panel>
        <Panel title="Recent ingestion runs">
          {isLoading || !data ? <LoadingRows /> : (
            <ul className="divide-y divide-line text-[12px]">
              {data.ingestion_runs.map((r) => (
                <li key={r.id} className="flex items-start gap-3 px-3 py-1.5">
                  <span className="num text-muted">#{r.id}</span>
                  <span className="w-14 font-medium text-ink">{r.source_id}</span>
                  <span className={r.status === "ok" ? "text-up" : r.status === "failed" ? "text-down" : "text-warn"}>{r.status}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-2">{r.message}</span>
                  <span className="num text-[11px] text-muted">{fmtDate(r.started_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <Panel title="Demo controls">
        <div className="flex flex-wrap items-center gap-3 p-3">
          <Button onClick={() => setConfirm(true)}><RotateCcw className="size-3.5" />Reset demo &amp; restart onboarding</Button>
          <Button variant="ghost" onClick={() => tour.start(0)}>Replay guided tour</Button>
          {done && <span role="status" className="text-[12px] text-up">Workspace reset.</span>}
          <p className="w-full text-[11.5px] text-muted">Reset restores the starter watchlists, comparison and note, clears dashboard layout, and shows the welcome screen again. Market data is not changed.</p>
        </div>
      </Panel>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Reset the demo?">
        <p className="text-[12.5px] text-ink-2">Your watchlists, saved comparisons and notes will be replaced by the starter set.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setConfirm(false)}>Cancel</Button>
          <Button variant="danger" onClick={reset}>Reset</Button>
        </div>
      </Modal>
    </div>
  );
}
