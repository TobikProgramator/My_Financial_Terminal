import clsx from "clsx";
import { Check, GitCompareArrows, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Sparkline } from "@/components/charts/Sparkline";
import { InstrumentPicker } from "@/components/InstrumentPicker";
import { Button, ClassTag, Delta, EmptyState, ErrorState, LoadingRows, Modal, Panel, RowSource } from "@/components/ui";
import { api } from "@/lib/api";
import { fmtPct } from "@/lib/format";
import { useInvalidatingMutation, useWatchlists } from "@/lib/hooks";
import { useCurrency } from "@/features/currency/CurrencyContext";

const KEYS = [["watchlists"], ["dashboard"]];

export function WatchlistsPage() {
  const { data, error, isLoading, refetch } = useWatchlists();
  const { formatQuote, currency } = useCurrency();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const lists = data?.items ?? [];
  const selectedId = Number(params.get("list")) || lists[0]?.id;
  const wl = lists.find((l) => l.id === selectedId) ?? lists[0];
  const select = (id: number) => setParams({ list: String(id) }, { replace: true });

  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const create = useInvalidatingMutation((name: string) => api.createWatchlist(name), KEYS);
  const rename = useInvalidatingMutation(({ id, name }: { id: number; name: string }) => api.renameWatchlist(id, name), KEYS);
  const del = useInvalidatingMutation((id: number) => api.deleteWatchlist(id), KEYS);
  const add = useInvalidatingMutation(({ id, iid }: { id: number; iid: string }) => api.addToWatchlist(id, iid), KEYS);
  const remove = useInvalidatingMutation(({ id, iid }: { id: number; iid: string }) => api.removeFromWatchlist(id, iid), KEYS);
  const mutationError = create.error ?? rename.error ?? del.error ?? add.error ?? remove.error;

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-3">
      <div>
        <h1 className="page-title">Watchlists</h1>
        <p className="text-[12px] text-muted">Follow instruments from any asset class. Lists are saved in the application database.</p>
      </div>
      {mutationError && <p role="alert" className="border border-down/30 bg-down/5 px-3 py-2 text-[12px] text-down">{(mutationError as Error).message}</p>}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Panel title="Your lists">
          {isLoading ? <LoadingRows rows={3} /> : (
            <ul className="py-1">
              {lists.map((l) => (
                <li key={l.id}>
                  <button onClick={() => select(l.id)} aria-current={l.id === wl?.id}
                    className={clsx("flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px]",
                      l.id === wl?.id ? "bg-panel-3 text-ink" : "text-ink-2 hover:bg-panel-2")}>
                    <span className="flex-1 truncate">{l.name}</span>
                    <span className="num text-[11px] text-muted">{l.items.length}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="flex gap-1 border-t border-line p-2" onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) create.mutate(newName.trim(), { onSuccess: (w) => { setNewName(""); select(w.id); } });
          }}>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New watchlist name" maxLength={80}
              aria-label="New watchlist name"
              className="h-7 min-w-0 flex-1 rounded-[4px] border border-line bg-bg px-2 text-[12px] outline-none focus:border-accent" />
            <Button type="submit" disabled={!newName.trim() || create.isPending}><Plus className="size-3.5" />Create</Button>
          </form>
        </Panel>

        <div data-tour="watchlist-main">
          {!wl ? (
            <Panel><EmptyState title="No watchlists">Create a list on the left to start following instruments.</EmptyState></Panel>
          ) : (
            <Panel
              title={renaming !== null ? (
                <form className="flex items-center gap-1 normal-case" onSubmit={(e) => {
                  e.preventDefault();
                  if (renaming.trim()) rename.mutate({ id: wl.id, name: renaming.trim() }, { onSuccess: () => setRenaming(null) });
                }}>
                  <input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} maxLength={80} aria-label="Watchlist name"
                    onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                    className="h-6 rounded-[4px] border border-accent bg-bg px-1.5 text-[12px] tracking-normal text-ink normal-case" />
                  <button type="submit" aria-label="Save name" className="rounded p-1 text-up hover:bg-panel-3"><Check className="size-3.5" /></button>
                  <button type="button" aria-label="Cancel rename" onClick={() => setRenaming(null)} className="rounded p-1 text-muted hover:bg-panel-3"><X className="size-3.5" /></button>
                </form>
              ) : wl.name}
              subtitle={`${wl.items.length} instruments`}
              actions={
                <>
                  <InstrumentPicker exclude={wl.items.map((i) => i.id)} placeholder="Add instrument…" tour="watchlist-add"
                    onPick={(iid) => add.mutate({ id: wl.id, iid })} />
                  <Button variant="ghost" aria-label="Rename watchlist" onClick={() => setRenaming(wl.name)}><Pencil className="size-3.5" />Rename</Button>
                  <Button variant="ghost" disabled={wl.items.length < 2}
                    onClick={() => navigate(`/compare?ids=${wl.items.slice(0, 8).map((i) => i.id).join(",")}&range=1Y`)}>
                    <GitCompareArrows className="size-3.5" />Compare
                  </Button>
                  <Button variant="ghost" aria-label="Delete watchlist" onClick={() => setConfirmDelete(true)}><Trash2 className="size-3.5" /></Button>
                </>
              }
            >
              {wl.items.length === 0 ? (
                <EmptyState title="This list is empty">Use “Add instrument” above, or the star button on any asset page.</EmptyState>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-[12px]">
                    <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
                      <tr>
                        <th scope="col" className="px-3 py-1.5 text-left font-medium">Instrument</th>
                        <th scope="col" className="px-2 py-1.5 text-left font-medium">Class</th>
                        <th scope="col" className="px-2 py-1.5 text-right font-medium" data-tip={`Money prices in ${currency} where an FX rate exists; index points, FX rates and yields as quoted`}>Last</th>
                        {(["1D", "1W", "1M", "YTD", "1Y"] as const).map((p) => <th key={p} scope="col" className="px-2 py-1.5 text-right font-medium">{p}</th>)}
                        <th scope="col" className="px-2 py-1.5 text-right font-medium">Vol 1Y</th>
                        <th scope="col" className="px-2 py-1.5 text-right font-medium">3M</th>
                        <th scope="col"><span className="sr-only">Remove</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {wl.items.map((r) => (
                        <tr key={r.id} className="border-b border-line/60 hover:bg-panel-2">
                          <td className="px-3 py-1.5">
                            <Link to={`/asset/${r.id}`} className="hover:underline">
                              <RowSource sourceId={r.source_id} className="mr-1.5" /><span className="font-medium text-ink">{r.symbol}</span>
                              <span className="ml-2 text-ink-2">{r.name}</span>
                            </Link>
                          </td>
                          <td className="px-2"><ClassTag cls={r.asset_class} /></td>
                          <td className="num px-2 text-right">
                            {formatQuote(r.last, r)}
                          </td>
                          {(["1D", "1W", "1M", "YTD", "1Y"] as const).map((p) => (
                            <td key={p} className="px-2 text-right"><Delta value={r.perf[p]} quoteType={r.quote_type} /></td>
                          ))}
                          <td className="num px-2 text-right text-ink-2">{r.quote_type === "yield" ? `${Math.round(r.vol_1y ?? 0)} bp` : fmtPct(r.vol_1y, 1, false)}</td>
                          <td className="px-2"><Sparkline values={r.spark} width={72} height={20} /></td>
                          <td className="pr-2 text-right">
                            <button aria-label={`Remove ${r.symbol}`} onClick={() => remove.mutate({ id: wl.id, iid: r.id })}
                              className="rounded p-1 text-muted hover:bg-panel-3 hover:text-down"><X className="size-3.5" /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          )}
        </div>
      </div>
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete watchlist?">
        <p className="text-[13px] text-ink-2">“{wl?.name}” and its {wl?.items.length} instruments will be removed. Instruments themselves are not affected.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button variant="danger" onClick={() => wl && del.mutate(wl.id, { onSuccess: () => { setConfirmDelete(false); setParams({}, { replace: true }); } })}>
            Delete
          </Button>
        </div>
      </Modal>
    </div>
  );
}
