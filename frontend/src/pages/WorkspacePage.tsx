import { CircleDashed, GitCompareArrows, Pencil, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, EmptyState, ErrorState, LoadingRows, Panel } from "@/components/ui";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useComparisons, useInstruments, useInvalidatingMutation, useNotes, useWatchlists } from "@/lib/hooks";
import type { Note } from "@/lib/types";

const ROADMAP = [
  { title: "Alerts", text: "Notify when a price, yield or indicator crosses a threshold or an unusual move is detected." },
  { title: "Portfolios", text: "Holdings with FX-converted, dividend-inclusive returns and allocation by asset class." },
  { title: "Live data connectors", text: "Licensed equity, crypto and news feeds through the provider adapters (see Data & sources)." },
  { title: "Source-cited AI summaries", text: "Language-model research briefs that cite the stored facts they use, labelled as generated." },
  { title: "Accounts & sync", text: "Sign-in so watchlists, notes and comparisons follow you across devices." },
  { title: "Export", text: "CSV export of tables and PDF snapshots of research pages." },
];

export function WorkspacePage() {
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-[17px] font-semibold tracking-tight">Research workspace</h1>
        <p className="text-[12px] text-muted">Your saved comparisons, watchlists and notes in one place.</p>
      </div>
      <div data-tour="workspace-main" className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-5">
          <SavedComparisons />
          <WatchlistsSummary />
        </div>
        <div className="xl:col-span-7"><Notes /></div>
      </div>
      <Panel title="Roadmap · not yet available" subtitle="Planned capabilities - none of these are implemented in this build">
        <ul className="grid grid-cols-1 gap-px bg-line sm:grid-cols-2 xl:grid-cols-3">
          {ROADMAP.map((r) => (
            <li key={r.title} className="bg-panel p-3">
              <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
                <CircleDashed aria-hidden className="size-3.5 text-muted" />{r.title}
                <span className="ml-auto rounded-[3px] border border-line-strong px-1.5 text-[10px] tracking-wider text-muted uppercase">Planned</span>
              </p>
              <p className="mt-1 text-[12px] text-muted">{r.text}</p>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

function SavedComparisons() {
  const { data, isLoading, error } = useComparisons();
  const del = useInvalidatingMutation((id: number) => api.deleteComparison(id), [["comparisons"]]);
  return (
    <Panel title="Saved comparisons" actions={<Link to="/compare" className="text-[11.5px] text-ink-2 hover:text-ink">New →</Link>}>
      {error ? <ErrorState error={error} compact /> : isLoading ? <LoadingRows rows={2} /> : !data?.items.length ? (
        <EmptyState title="No saved comparisons">Use “Save comparison” in the comparison workspace.</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {data.items.map((c) => (
            <li key={c.id} className="flex items-center gap-2 px-3 py-2">
              <GitCompareArrows aria-hidden className="size-3.5 shrink-0 text-muted" />
              <Link to={`/compare?ids=${c.instrument_ids.join(",")}&range=${c.range}`} className="min-w-0 flex-1 hover:underline">
                <span className="block truncate text-[12.5px] text-ink">{c.name}</span>
                <span className="text-[10.5px] text-muted">{c.instrument_ids.join(" · ")} · {c.range}</span>
              </Link>
              <button aria-label={`Delete ${c.name}`} onClick={() => del.mutate(c.id)} className="rounded p-1 text-muted hover:bg-panel-3 hover:text-down">
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function WatchlistsSummary() {
  const { data, isLoading } = useWatchlists();
  return (
    <Panel title="Watchlists" actions={<Link to="/watchlists" className="text-[11.5px] text-ink-2 hover:text-ink">Manage →</Link>}>
      {isLoading ? <LoadingRows rows={2} /> : (
        <ul className="divide-y divide-line">
          {(data?.items ?? []).map((w) => {
            const ups = w.items.filter((i) => (i.perf["1D"] ?? 0) > 0).length;
            return (
              <li key={w.id}>
                <Link to={`/watchlists?list=${w.id}`} className="flex items-center gap-2 px-3 py-2 hover:bg-panel-2">
                  <Star aria-hidden className="size-3.5 text-accent" />
                  <span className="flex-1 truncate text-[12.5px] text-ink">{w.name}</span>
                  <span className="text-[11px] text-muted">{w.items.length} instruments · {ups} up today</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Notes() {
  const { data, isLoading, error } = useNotes();
  const instruments = useInstruments({});
  const [editing, setEditing] = useState<Note | "new" | null>(null);
  const del = useInvalidatingMutation((id: number) => api.deleteNote(id), [["notes"]]);
  return (
    <Panel title="Research notes" actions={<Button onClick={() => setEditing("new")}><Pencil className="size-3.5" />New note</Button>}>
      {editing && (
        <NoteEditor note={editing === "new" ? null : editing} instruments={(instruments.data?.items ?? []).map((i) => ({ id: i.id, name: i.name }))}
          onDone={() => setEditing(null)} />
      )}
      {error ? <ErrorState error={error} compact /> : isLoading ? <LoadingRows rows={3} /> : !data?.items.length ? (
        <EmptyState title="No notes yet">Capture a thesis, levels to watch or open questions - optionally linked to an instrument.</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {data.items.map((n) => (
            <li key={n.id} className="group px-3 py-2.5">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-ink">{n.title}</p>
                  <p className="mt-0.5 text-[10.5px] text-muted">
                    {n.instrument_id && <Link to={`/asset/${n.instrument_id}`} className="mr-2 rounded-[3px] bg-panel-3 px-1 text-ink-2 hover:text-ink">{n.instrument_id}</Link>}
                    Updated {fmtDate(n.updated_at)}
                  </p>
                  {n.body && <p className="mt-1 text-[12.5px] leading-relaxed whitespace-pre-line text-ink-2">{n.body}</p>}
                </div>
                <div className="flex shrink-0 gap-0.5">
                  <button aria-label={`Edit ${n.title}`} onClick={() => setEditing(n)} className="rounded p-1 text-muted hover:bg-panel-3 hover:text-ink"><Pencil className="size-3.5" /></button>
                  <button aria-label={`Delete ${n.title}`} onClick={() => del.mutate(n.id)} className="rounded p-1 text-muted hover:bg-panel-3 hover:text-down"><Trash2 className="size-3.5" /></button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function NoteEditor({ note, instruments, onDone }: { note: Note | null; instruments: { id: string; name: string }[]; onDone: () => void }) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [inst, setInst] = useState(note?.instrument_id ?? "");
  const save = useInvalidatingMutation(() => {
    const payload = { title: title.trim(), body, instrument_id: inst || null };
    return note ? api.updateNote(note.id, payload) : api.createNote(payload);
  }, [["notes"]]);
  return (
    <form className="space-y-2 border-b border-line bg-panel-2 p-3" onSubmit={(e) => {
      e.preventDefault();
      if (title.trim()) save.mutate(undefined, { onSuccess: onDone });
    }}>
      <div className="flex gap-2">
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" maxLength={120} aria-label="Note title"
          className="h-8 min-w-0 flex-1 rounded-[3px] border border-line bg-bg px-2 text-[12.5px] outline-none focus:border-accent" />
        <select value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Linked instrument"
          className="h-8 w-48 rounded-[3px] border border-line bg-bg px-1.5 text-[12px]">
          <option value="">No linked instrument</option>
          {instruments.map((i) => <option key={i.id} value={i.id}>{i.id} - {i.name}</option>)}
        </select>
      </div>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} placeholder="Thesis, catalysts, risks, levels to watch…" aria-label="Note body"
        className="w-full rounded-[3px] border border-line bg-bg px-2 py-1.5 text-[12.5px] outline-none focus:border-accent" />
      {save.error && <p role="alert" className="text-[11.5px] text-down">{(save.error as Error).message}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!title.trim() || save.isPending}>{note ? "Save changes" : "Create note"}</Button>
      </div>
    </form>
  );
}
