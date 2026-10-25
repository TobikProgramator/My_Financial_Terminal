import clsx from "clsx";
import { Bookmark, BookmarkCheck, EyeOff, RefreshCw, Search, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, EmptyState, ErrorState, fieldClass, LoadingRows, Panel, Popover, Segmented, Select } from "@/components/ui";
import { fmtNum, fmtPct } from "@/lib/format";
import {
  useArticleState, useBriefing, useFeatures, useFeed, useFeedViewMutations, useFeedViews, useIndicators, useInstruments,
  useNewsPrefs, useRefreshNews, useSaveNewsPrefs, useWatchlists,
} from "@/lib/hooks";
import type { FeedParams, FeedResponse, NewsPrefs, Story } from "@/lib/types";
import { ArticleModal } from "./intelligence/ArticlePanel";
import { localTime, PubTime, Relevance, relative, SOURCE_STATE, TierTag, topicLabel } from "./intelligence/util";

const FILTER_KEYS = ["q", "topics", "regions", "publishers", "days", "sort", "saved_only", "unread_only", "instrument"] as const;
const DAYS = [{ value: "1", label: "24 h" }, { value: "3", label: "3 days" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }];
type Mode = "feed" | "briefing" | "saved";

export function IntelligencePage() {
  const [params, setParams] = useSearchParams();
  const mode = (params.get("mode") as Mode) || "feed";
  const selected = params.get("item");
  const prefs = useNewsPrefs();
  const filters: FeedParams = useMemo(() => {
    const f: FeedParams = {};
    for (const k of FILTER_KEYS) { const v = params.get(k); if (v) f[k] = v; }
    if (mode === "saved") f.saved_only = "true";
    return f;
  }, [params, mode]);
  const feed = useFeed(filters);

  // Background polls do not reshuffle what you are reading: new stories wait behind a banner.
  const [shown, setShown] = useState<FeedResponse | null>(null);
  const filterKey = JSON.stringify(filters);
  const [shownKey, setShownKey] = useState(filterKey);
  useEffect(() => {
    // placeholder data is the previous filters' list: never adopt it as the snapshot for the new filters
    if (!feed.data || feed.isPlaceholderData) return;
    if (!shown || shownKey !== filterKey) { setShown(feed.data); setShownKey(filterKey); return; }
    // same filters: keep the order, but refresh each visible story's own fields (state, coverage)
    const fresh = new Map(feed.data.items.map((s) => [s.id, s]));
    setShown((cur) => cur && { ...feed.data!, items: cur.items.map((s) => fresh.get(s.id) ?? s) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed.data, feed.isPlaceholderData, filterKey]);
  const newIds = useMemo(() => {
    if (!feed.data || !shown || feed.isPlaceholderData || shownKey !== filterKey) return [];
    const have = new Set(shown.items.map((s) => s.id));
    return feed.data.items.filter((s) => !have.has(s.id)).map((s) => s.id);
  }, [feed.data, feed.isPlaceholderData, shown, shownKey, filterKey]);

  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === "") n.delete(k); else n.set(k, v); }
    setParams(n, { replace: true });
  };
  const context = prefs.data?.context_level ?? "standard";
  const data = shownKey === filterKey && shown ? shown : feed.data;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="page-title">Market intelligence</h1>
          <p className="text-[12px] text-muted">Official releases and financial news, grouped into stories and ranked for relevance. Updated by polling the sources; not real time.</p>
        </div>
        <Segmented label="Intelligence view" value={mode} onChange={(v) => set({ mode: v === "feed" ? null : v, item: null })}
          options={[{ value: "feed", label: "Feed" }, { value: "briefing", label: "Daily briefing" }, { value: "saved", label: "Saved" }]} />
      </div>

      <SourcesBar data={data} fetching={feed.isFetching} />

      {mode === "briefing" ? <BriefingView onOpen={(id) => set({ item: id })} /> : (
        <>
          <Controls params={params} set={set} data={data} prefs={prefs.data} filters={filters} />
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_420px]">
            <div className="min-w-0 space-y-2">
              {newIds.length > 0 && (
                <button onClick={() => { setShown(feed.data!); }} className="w-full rounded-[6px] border border-accent/40 bg-accent/10 px-3 py-1.5 text-left text-[12px] text-ink hover:bg-accent/15">
                  {newIds.length} new {newIds.length === 1 ? "story" : "stories"} since you opened the feed · show
                </button>
              )}
              <FeedList data={data} loading={feed.isLoading} error={feed.error} refetch={() => feed.refetch()} selected={selected}
                onOpen={(id) => set({ item: id })} context={context} saved={mode === "saved"} clear={() => setParams(mode === "saved" ? { mode: "saved" } : {}, { replace: true })} />
            </div>
            <aside className="min-w-0 space-y-3 xl:sticky xl:top-14 xl:max-h-[calc(100vh-4.5rem)] xl:self-start xl:overflow-y-auto" data-tour="intel-detail">
              <ContextSidebar data={data} onOpen={(id) => set({ item: id })} />
            </aside>
          </div>
        </>
      )}

      {selected && (
        <ArticleModal
          id={selected}
          onClose={() => set({ item: null })}
          topics={data?.topics ?? {}}
          context={context}
        />
      )}
    </div>
  );
}

function SourcesBar({ data, fetching }: { data?: FeedResponse | null; fetching: boolean }) {
  const refresh = useRefreshNews();
  const sources = refresh.data?.sources ?? data?.sources ?? [];
  const failing = sources.filter((s) => ["unavailable", "cached", "delayed"].includes(s.state));
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[6px] border border-line bg-panel px-3 py-2 text-[12px]">
      <span className="text-muted">Feed checked <span className="num text-ink-2">{data ? relative(data.generated_at) : "—"}</span>{fetching && " · updating"}</span>
      <span className="text-muted">Newest retrieval <span className="num text-ink-2" data-tip={localTime(data?.last_retrieved_at ?? null)}>{data?.last_retrieved_at ? relative(data.last_retrieved_at) : "none yet"}</span></span>
      <span className="flex flex-wrap items-center gap-2.5">
        {sources.map((s) => {
          const st = SOURCE_STATE[s.state];
          return (
            <span key={s.id} className="inline-flex items-center gap-1 text-ink-2"
              data-tip={`${s.name}: ${st.label}${s.last_success_at ? ` · last success ${localTime(s.last_success_at)}` : ""}${s.last_error ? ` · ${s.last_error}` : ""}`}>
              <span aria-hidden className={clsx("size-1.5 rounded-full", st.tone)} />{s.name.split(" - ")[0].replace(/ press releases.*| releases$/i, "")}
            </span>
          );
        })}
      </span>
      <span className="ml-auto flex items-center gap-2">
        {refresh.data && !refresh.data.started && <span role="status" className="text-[11px] text-muted">{refresh.data.reason}</span>}
        <Button size="sm" variant="ghost" onClick={() => refresh.mutate()} disabled={refresh.isPending}
          data-tip="Ask the server to poll the sources now (at most every 2 minutes)">
          <RefreshCw className={clsx("size-3.5", refresh.isPending && "animate-spin")} />Refresh
        </Button>
      </span>
      {failing.length > 0 && (
        <p role="status" className="w-full text-[11px] text-ink-2">
          {failing.map((s) => `${s.name.split(" - ")[0]}: ${SOURCE_STATE[s.state].label.toLowerCase()}`).join(" · ")}. Other sources are unaffected.
        </p>
      )}
    </div>
  );
}

function Controls({ params, set, data, prefs, filters }: {
  params: URLSearchParams; set: (p: Record<string, string | null>) => void; data?: FeedResponse | null; prefs?: NewsPrefs; filters: FeedParams;
}) {
  const [q, setQ] = useState(params.get("q") ?? "");
  useEffect(() => setQ(params.get("q") ?? ""), [params]);
  const topics = (params.get("topics") ?? "").split(",").filter(Boolean);
  const savePrefs = useSaveNewsPrefs();
  const views = useFeedViews();
  const { create, remove } = useFeedViewMutations();
  const [viewName, setViewName] = useState("");
  const followed = new Set(prefs?.followed_topics ?? []);
  const toggleTopic = (t: string) => set({ topics: (topics.includes(t) ? topics.filter((x) => x !== t) : [...topics, t]).join(",") || null });
  const facetCount = new Map(data?.facets.topics ?? []);
  const allTopics = Object.keys(data?.topics ?? {});
  const sort = params.get("sort") ?? prefs?.default_sort ?? "relevance";

  return (
    <div className="space-y-2 rounded-[6px] border border-line bg-panel p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <form className="relative" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() || null }); }} role="search">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted" />
          <input aria-label="Search headlines, excerpts and publishers" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className={clsx(fieldClass, "w-48 pl-7")} />
        </form>
        <Select aria-label="Region" value={params.get("regions") ?? ""} onChange={(e) => set({ regions: e.target.value || null })} className="w-36">
          <option value="">All regions</option>
          {Object.entries(data?.regions ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select aria-label="Publisher" value={params.get("publishers") ?? ""} onChange={(e) => set({ publishers: e.target.value || null })} className="w-40">
          <option value="">All publishers</option>
          {(data?.facets.publishers ?? []).map(([p, n]) => <option key={p} value={p}>{p} ({n})</option>)}
        </Select>
        <Segmented label="Date range" size="xs" value={params.get("days") ?? "7"} options={DAYS} onChange={(v) => set({ days: v === "7" ? null : v })} />
        <Segmented label="Sort" size="xs" value={sort} onChange={(v) => set({ sort: v })}
          options={[{ value: "relevance", label: "Relevance" }, { value: "time", label: "Newest" }]} />
        <label className="flex items-center gap-1.5 text-[12px] text-ink-2">
          <input type="checkbox" checked={params.get("unread_only") === "true"} onChange={(e) => set({ unread_only: e.target.checked ? "true" : null })} className="accent-accent" />Unread only
        </label>
        <span className="ml-auto flex items-center gap-1.5">
          <Popover label="Views" width="w-72">
            <div className="space-y-2 p-2 text-[12px]">
              {(views.data?.items ?? []).length === 0 && <p className="text-muted">No saved views yet.</p>}
              {(views.data?.items ?? []).map((v) => (
                <div key={v.id} className="flex items-center justify-between gap-2">
                  <button className="truncate text-left text-ink hover:text-accent" onClick={() => {
                    const n: Record<string, string | null> = Object.fromEntries(FILTER_KEYS.map((k) => [k, null]));
                    for (const [k, val] of Object.entries(v.filters)) n[k] = String(val);
                    set(n);
                  }}>{v.name}</button>
                  <button className="text-muted hover:text-down" aria-label={`Delete view ${v.name}`} onClick={() => remove.mutate(v.id)}>×</button>
                </div>
              ))}
              <form className="flex gap-1.5 border-t border-line pt-2" onSubmit={(e) => { e.preventDefault(); if (viewName.trim()) { create.mutate({ name: viewName.trim(), filters }); setViewName(""); } }}>
                <input aria-label="Name for this view" value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder="Save current filters as…" className={clsx(fieldClass, "min-w-0 flex-1")} />
                <Button size="sm" type="submit" disabled={!viewName.trim()}>Save</Button>
              </form>
            </div>
          </Popover>
          <Popover label="Display" width="w-64">
            <div className="space-y-2 p-2 text-[12px]">
              <p className="text-muted">Context shown</p>
              <Segmented label="Context" size="xs" value={prefs?.context_level ?? "standard"} onChange={(v) => savePrefs.mutate({ context_level: v })}
                options={[{ value: "compact", label: "Compact" }, { value: "standard", label: "Standard" }, { value: "full", label: "Full" }]} />
              <p className="text-muted">Default sort</p>
              <Segmented label="Default sort" size="xs" value={prefs?.default_sort ?? "relevance"} onChange={(v) => savePrefs.mutate({ default_sort: v })}
                options={[{ value: "relevance", label: "Relevance" }, { value: "time", label: "Newest" }]} />
              <label className="flex items-center gap-1.5 text-ink-2">
                <input type="checkbox" className="accent-accent" checked={prefs?.prioritise_watchlist ?? true} onChange={(e) => savePrefs.mutate({ prioritise_watchlist: e.target.checked })} />
                Prioritise my watchlist companies
              </label>
            </div>
          </Popover>
        </span>
      </div>
      {params.get("instrument") && (
        <p className="flex items-center gap-2 text-[12px] text-ink-2">
          Mentioning <Link to={`/asset/${params.get("instrument")}`} className="font-medium text-ink hover:underline">{params.get("instrument")}</Link>
          <button onClick={() => set({ instrument: null })} className="text-muted hover:text-ink">Clear filter</button>
        </p>
      )}
      <div className="flex flex-wrap gap-1" role="group" aria-label="Topics">
        {allTopics.map((t) => {
          const on = topics.includes(t);
          return (
            <span key={t} className={clsx("inline-flex items-center rounded-[4px] border text-[12px]", on ? "border-accent/60 bg-panel-3 text-ink" : "border-line text-ink-2")}>
              <button onClick={() => toggleTopic(t)} aria-pressed={on} className="px-1.5 py-0.5 hover:text-ink">
                {topicLabel(data?.topics ?? {}, t)} <span className="num text-muted">{facetCount.get(t) ?? 0}</span>
              </button>
              <button aria-label={followed.has(t) ? `Unfollow ${t}` : `Follow ${t}`} aria-pressed={followed.has(t)}
                data-tip={followed.has(t) ? "Followed: ranked higher for you" : "Follow this topic"}
                onClick={() => savePrefs.mutate({ followed_topics: followed.has(t) ? [...followed].filter((x) => x !== t) : [...followed, t] })}
                className="border-l border-line px-1 py-0.5 text-muted hover:text-ink">
                <Star className={clsx("size-3", followed.has(t) && "fill-accent text-accent")} />
              </button>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function FeedList({ data, loading, error, refetch, selected, onOpen, context, saved, clear }: {
  data?: FeedResponse | null; loading: boolean; error: unknown; refetch: () => void; selected: string | null; onOpen: (id: string) => void;
  context: string; saved: boolean; clear: () => void;
}) {
  if (error && !data) return <Panel><ErrorState error={error} onRetry={refetch} /></Panel>;
  if (loading || !data) return <Panel><LoadingRows rows={10} /></Panel>;
  if (data.items.length === 0) {
    const noSources = data.sources.every((s) => ["unavailable", "pending", "not_configured"].includes(s.state));
    return (
      <Panel>
        <EmptyState title={saved ? "No saved stories" : noSources ? "No news sources are delivering yet" : "No stories match these filters"}
          action={!saved && !noSources ? <button className="text-[12px] text-accent" onClick={clear}>Clear filters</button> : undefined}>
          {saved ? "Save a story from the feed to keep it here." : noSources ? "Check Data & sources; nothing is shown in place of real articles." : "Widen the date range or remove a filter."}
        </EmptyState>
      </Panel>
    );
  }
  return (
    <Panel title={`${data.total} ${data.total === 1 ? "story" : "stories"}`} subtitle={`${data.sort === "relevance" ? "Ranked by relevance" : "Newest first"} · ${relative(data.window.from)} to now`}>
      <ul className="divide-y divide-line" aria-label="Stories">
        {data.items.map((s) => <StoryRow key={s.id} s={s} active={s.id === selected} onOpen={onOpen} context={context} topics={data.topics} />)}
      </ul>
      {data.total > data.items.length && <p className="border-t border-line px-3 py-2 text-[11px] text-muted">Showing the top {data.items.length}. Narrow the filters to see others.</p>}
    </Panel>
  );
}

function StoryRow({ s, active, onOpen, context, topics }: { s: Story; active: boolean; onOpen: (id: string) => void; context: string; topics: Record<string, string> }) {
  const mark = useArticleState();
  const others = s.story.independent_publishers.filter((p) => p !== s.publisher);
  return (
    <li className={clsx("group relative px-3 py-2.5", active ? "bg-panel-3" : "hover:bg-panel-2", s.state.read && !active && "opacity-75")}>
      <div className="flex items-start gap-2.5">
        <div className="pt-1"><Relevance s={s} /></div>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
            {s.breaking && <span className="rounded-[3px] bg-down/15 px-1 font-semibold tracking-wider text-down uppercase" data-tip="Published in the last 2 hours by a primary or established source, on a high-importance topic">New</span>}
            <span className="font-medium text-ink-2">{s.publisher}</span><TierTag tier={s.source_tier} />
            <span>·</span><PubTime iso={s.published_at} precision={s.published_precision} />
            {s.is_demo && <span className="text-demo">simulated</span>}
          </p>
          <button onClick={() => { onOpen(s.id); if (!s.state.read) mark.mutate({ id: s.id, patch: { read: true } }); }}
            className={clsx("mt-1 block text-left text-[14px] leading-snug font-medium hover:text-accent", s.state.read ? "text-ink-2" : "text-ink")}>
            {s.headline}
          </button>
          {context !== "compact" && s.summary && <p className={clsx("mt-1 max-w-[75ch] text-[12px] leading-relaxed text-ink-2", context === "standard" && "line-clamp-2")}>{s.summary}</p>}
          <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px]">
            {s.topics.slice(0, context === "full" ? 6 : 3).map((t) => <span key={t} className="rounded-[3px] bg-panel-2 px-1 text-ink-2">{topicLabel(topics, t)}</span>)}
            {s.instruments.slice(0, 4).map((i) => <Link key={i.id} to={`/asset/${i.id}`} className="rounded-[3px] border border-line px-1 text-ink-2 hover:text-ink" data-tip={i.name}>{i.id}</Link>)}
            {s.story.size > 1 && (
              <span className="text-muted" data-tip={s.story.coverage.map((c) => `${c.publisher}${c.role === "copy" ? " (copy)" : ""}`).join(" · ")}>
                {others.length > 0 ? `Also reported by ${others.slice(0, 3).join(", ")}` : `${s.story.size - 1} republished cop${s.story.size === 2 ? "y" : "ies"}`}
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 opacity-70 group-hover:opacity-100">
          <button aria-label={s.state.saved ? "Unsave" : "Save"} onClick={() => mark.mutate({ id: s.id, patch: { saved: !s.state.saved } })} className="rounded p-1 text-muted hover:bg-panel-3 hover:text-ink">
            {s.state.saved ? <BookmarkCheck className="size-3.5 text-accent" /> : <Bookmark className="size-3.5" />}
          </button>
          <button aria-label="Hide this story" onClick={() => mark.mutate({ id: s.id, patch: { hidden: true } })} className="rounded p-1 text-muted hover:bg-panel-3 hover:text-ink"><EyeOff className="size-3.5" /></button>
          {s.url && <a href={s.url} target="_blank" rel="noreferrer noopener" aria-label={`Open the original at ${s.publisher}`} className="rounded px-1 text-[11px] text-accent hover:underline">Source</a>}
        </div>
      </div>
    </li>
  );
}

function ContextSidebar({ data, onOpen }: { data?: FeedResponse | null; onOpen: (id: string) => void }) {
  const movers = useInstruments({});
  const wls = useWatchlists();
  const inds = useIndicators();
  const features = useFeatures();
  const top = useMemo(() => [...(movers.data?.items ?? [])].filter((i) => i.quote_type === "price" && i.perf?.["1D"] != null)
    .sort((a, b) => Math.abs(b.perf["1D"]!) - Math.abs(a.perf["1D"]!)).slice(0, 6), [movers.data]);
  const watched = new Set((wls.data?.items ?? []).flatMap((w) => w.items.map((i) => i.id)));
  const watchStories = (data?.items ?? []).filter((s) => s.instruments.some((i) => watched.has(i.id))).slice(0, 5);
  const cb = (data?.items ?? []).filter((s) => s.topics.includes("central_banks") && s.source_tier === "primary").slice(0, 4);
  const releases = [...(inds.data?.items ?? [])].filter((i) => i.latest).sort((a, b) => (b.latest!.period > a.latest!.period ? 1 : -1)).slice(0, 5);
  return (
    <>
      <Panel title="Largest moves" subtitle="Last close vs the one before; delayed, end of day">
        <ul className="divide-y divide-line text-[12px]">
          {top.map((i) => (
            <li key={i.id} className="flex items-center justify-between px-3 py-1">
              <Link to={`/asset/${i.id}`} className="truncate text-ink hover:text-accent">{i.symbol} <span className="text-muted">{i.name}</span></Link>
              <span className={clsx("num", (i.perf["1D"] ?? 0) >= 0 ? "text-up" : "text-down")}>{fmtPct(i.perf["1D"], 2)}</span>
            </li>
          ))}
          {top.length === 0 && <li className="px-3 py-2 text-muted">No market data yet.</li>}
        </ul>
        <p className="border-t border-line px-3 py-1 text-[11px] text-muted">A move shown next to a story is not evidence that the story caused it.</p>
      </Panel>
      <Panel title="Your watchlist in the news">
        {watchStories.length ? (
          <ul className="divide-y divide-line text-[12px]">{watchStories.map((s) => (
            <li key={s.id}><button onClick={() => onOpen(s.id)} className="block w-full px-3 py-1.5 text-left hover:bg-panel-2"><span className="text-ink">{s.headline}</span><span className="block text-[11px] text-muted">{s.publisher} · {s.instruments.filter((i) => watched.has(i.id)).map((i) => i.id).join(", ")}</span></button></li>))}
          </ul>
        ) : <p className="px-3 py-2 text-[12px] text-muted">No story in this view mentions an instrument on your watchlists.</p>}
      </Panel>
      <Panel title="Central banks" subtitle="Latest official releases in this view">
        {cb.length ? (
          <ul className="divide-y divide-line text-[12px]">{cb.map((s) => (
            <li key={s.id}><button onClick={() => onOpen(s.id)} className="block w-full px-3 py-1.5 text-left hover:bg-panel-2"><span className="text-ink">{s.headline}</span><span className="block text-[11px] text-muted">{s.publisher} · <PubTime iso={s.published_at} precision={s.published_precision} /></span></button></li>))}
          </ul>
        ) : <p className="px-3 py-2 text-[12px] text-muted">None in the selected window.</p>}
      </Panel>
      <Panel title="Economic data" subtitle="Latest official figures" actions={<Link to="/calendar" className="text-[12px] text-ink-2 hover:text-ink">Macro →</Link>}>
        <ul className="divide-y divide-line text-[12px]">
          {releases.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-1">
              <Link to={`/calendar?indicator=${i.id}`} className="truncate text-ink-2 hover:text-ink">{i.name}</Link>
              <span className="num text-ink">{fmtNum(i.latest!.value, 2)}{i.unit.startsWith("%") ? "%" : ""}</span>
            </li>
          ))}
        </ul>
        {!features.calendar_events && <p className="border-t border-line px-3 py-1 text-[11px] text-muted">No release calendar or earnings schedule is connected, so upcoming releases and earnings dates are not shown.</p>}
      </Panel>
    </>
  );
}

function BriefingView({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, error, isLoading, refetch } = useBriefing();
  if (error) return <Panel><ErrorState error={error} onRetry={() => refetch()} /></Panel>;
  if (isLoading || !data) return <Panel><LoadingRows rows={8} /></Panel>;
  return (
    <Panel title="Daily briefing" subtitle={`Generated ${localTime(data.generated_at)} from stories published ${localTime(data.window.from)} – ${localTime(data.window.to)} · ${data.considered} stories considered`}>
      {data.items.length === 0 ? (
        <EmptyState title="Nothing important enough for a briefing">No story published in the window passed the relevance threshold; none is added as filler.</EmptyState>
      ) : (
        <ol className="divide-y divide-line">
          {data.items.map((b, i) => (
            <li key={b.id} className="space-y-1.5 px-4 py-3">
              <p className="text-[11px] text-muted"><span className="num">{i + 1}.</span> {b.publisher} · <PubTime iso={b.published_at} precision={b.published_precision} /></p>
              <button onClick={() => onOpen(b.id)} className="text-left text-[14px] leading-snug font-semibold text-ink hover:text-accent">{b.headline}</button>
              {b.what_happened.basis === "excerpt"
                ? <p className="max-w-prose text-[13px] text-ink-2"><span className="text-muted">What happened, as reported: </span>{b.what_happened.text}</p>
                : <p className="text-[12px] text-muted">The source published a headline only; read the original for the facts.</p>}
              {b.why_it_matters[0] && <p className="max-w-prose text-[13px] text-ink-2"><span className="text-muted">Why it matters (platform analysis): </span>{b.why_it_matters[0].text}</p>}
              {(b.related.instruments.length > 0 || b.related.indicators.length > 0) && (
                <p className="flex flex-wrap gap-1 text-[11px]">
                  {b.related.instruments.map((x) => <Link key={x.id} to={`/asset/${x.id}`} className="rounded-[3px] border border-line px-1 text-ink-2">{x.id}</Link>)}
                  {b.related.indicators.map((x) => <Link key={x.id} to={`/calendar?indicator=${x.id}`} className="rounded-[3px] border border-line px-1 text-ink-2">{x.name}</Link>)}
                </p>
              )}
              {b.watch_next.latest_releases[0] && <p className="text-[12px] text-ink-2"><span className="text-muted">Watch: </span>latest {b.watch_next.latest_releases[0].name} {fmtNum(b.watch_next.latest_releases[0].value, 2)} ({b.watch_next.latest_releases[0].period.slice(0, 7)})</p>}
              <p className="text-[11px] text-muted">Sources: {b.sources.map((s, k) => <span key={k}>{k > 0 && " · "}{s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener" className="text-accent">{s.publisher}</a> : s.publisher}</span>)}</p>
            </li>
          ))}
        </ol>
      )}
      <p className="border-t border-line px-4 py-2 text-[11px] text-muted">{data.method}</p>
    </Panel>
  );
}
