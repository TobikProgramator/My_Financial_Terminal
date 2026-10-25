import clsx from "clsx";
import { Bookmark, BookmarkCheck, CheckCircle2, CircleDashed, ExternalLink, EyeOff, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Button, ErrorState, LoadingRows, Panel } from "@/components/ui";
import { fmtDate, fmtNum, fmtPct } from "@/lib/format";
import { useArticle, useArticleState } from "@/lib/hooks";
import type { ArticleDetail } from "@/lib/types";
import { localTime, PubTime, TierTag, topicLabel } from "./util";

function Section({ title, origin, children }: { title: string; origin: "reported" | "platform" | "data"; children: React.ReactNode }) {
  const label = origin === "reported" ? "As reported" : origin === "platform" ? "Platform analysis" : "From stored data";
  return (
    <section className="space-y-1.5">
      <h3 className="flex items-center gap-2 text-[12px] font-semibold text-ink">
        {title}
        <span className={clsx("rounded-[4px] border px-1.5 py-px text-[11px] font-normal", origin === "reported" ? "border-line-strong text-ink-2" : "border-line text-muted")}>{label}</span>
      </h3>
      {children}
    </section>
  );
}

export function ArticleModal({ id, onClose, topics, context }: {
  id: string; onClose: () => void; topics: Record<string, string>; context: "compact" | "standard" | "full";
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // the page re-renders on every feed poll; keep the latest close handler without re-running the effect
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const opener = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus(); // keyboard and screen-reader users land in the article

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      // keep Tab inside the dialog
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialogRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      opener?.focus?.(); // back to the story the reader opened
    };
  }, []);

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
      onMouseDown={(e) => {
        if (e.target === overlayRef.current) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Article intelligence detail"
      data-tour="intel-detail"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-[8px] border border-line-strong bg-panel-2 shadow-2xl focus:outline-none"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <ArticlePanel id={id} onClose={onClose} topics={topics} context={context} bare />
      </div>
    </div>
  );
}

export function ArticlePanel({ id, onClose, topics, context, bare = false }: {
  id: string; onClose: () => void; topics: Record<string, string>; context: "compact" | "standard" | "full";
  /** Render without the panel frame, for hosts that already provide one (the pop-up drawer). */
  bare?: boolean;
}) {
  const { data, error, isLoading, refetch } = useArticle(id);
  const mark = useArticleState();
  const Wrap = bare ? "div" : Panel;
  if (error) {
    return (
      <Wrap className="p-4 relative">
        <div className="flex justify-end mb-1">
          <button onClick={onClose} aria-label="Close article" className="rounded p-1 text-muted hover:bg-panel-3 hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
        <ErrorState error={error} compact onRetry={() => refetch()} />
      </Wrap>
    );
  }
  if (isLoading || !data) {
    return (
      <Wrap className="p-4 relative">
        <div className="flex justify-end mb-1">
          <button onClick={onClose} aria-label="Close article" className="rounded p-1 text-muted hover:bg-panel-3 hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
        <LoadingRows rows={8} />
      </Wrap>
    );
  }
  const d: ArticleDetail = data;
  const intel = d.intelligence;
  const set = (patch: Parameters<typeof mark.mutate>[0]["patch"]) => mark.mutate({ id: d.id, patch });
  return (
    <Wrap>
      <article className="space-y-4 p-4" aria-labelledby="article-title">
        <header className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
              <span className="font-medium text-ink-2">{d.publisher}</span><TierTag tier={d.source_tier} />
              <span>·</span><PubTime iso={d.published_at} precision={d.published_precision} />
              {d.published_at && d.published_precision === "datetime" && <span>({localTime(d.published_at)})</span>}
              {d.author && <><span>·</span><span>{d.author}</span></>}
            </p>
            <button onClick={onClose} aria-label="Close article" className="rounded p-1 text-muted hover:bg-panel-3 hover:text-ink"><X className="size-4" /></button>
          </div>
          <h2 id="article-title" className="text-[17px] leading-snug font-semibold tracking-tight text-ink">{d.headline}</h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {d.url && (
              <a href={d.url} target="_blank" rel="noreferrer noopener" className="inline-flex h-7 items-center gap-1.5 rounded-[6px] bg-accent px-2.5 text-[12px] font-medium text-accent-ink hover:brightness-110">
                Read at {d.publisher} <ExternalLink className="size-3.5" />
              </a>
            )}
            <Button size="sm" onClick={() => set({ saved: !d.state.saved })}>{d.state.saved ? <BookmarkCheck className="size-3.5" /> : <Bookmark className="size-3.5" />}{d.state.saved ? "Saved" : "Save"}</Button>
            <Button size="sm" variant="ghost" onClick={() => set({ read: !d.state.read })}>{d.state.read ? "Mark unread" : "Mark read"}</Button>
            <Button size="sm" variant="ghost" onClick={() => set({ hidden: !d.state.hidden })}><EyeOff className="size-3.5" />{d.state.hidden ? "Unhide" : "Hide"}</Button>
          </div>
          <p className="text-[11px] text-muted">Retrieved {localTime(d.retrieved_at)} · first seen {localTime(d.first_seen_at)} · via {d.provider}{d.is_demo && " · simulated demonstration item"}</p>
        </header>

        <Section title="What happened?" origin="reported">
          <p className="max-w-prose text-[13px] leading-relaxed text-ink">{intel.what_happened.text}</p>
          <p className="text-[11px] text-muted">{intel.what_happened.basis === "excerpt" ? "The publisher's own excerpt" : "Headline only: the source gave no excerpt"}, attributed to {intel.what_happened.attributed_to}.</p>
        </Section>

        {intel.why_it_matters.length > 0 && (
          <Section title="Why it matters" origin="platform">
            <ul className="space-y-1">
              {intel.why_it_matters.map((w) => (
                <li key={w.topic} className="text-[13px] leading-relaxed text-ink-2"><span className="text-ink">{w.label}.</span> {w.text}</li>
              ))}
            </ul>
            <p className="text-[11px] text-muted">General context for this kind of news, not a claim made by {d.publisher}.</p>
          </Section>
        )}

        {context !== "compact" && (intel.assets.instruments.length > 0 || intel.assets.indicators.length > 0 || d.observed_moves.length > 0) && (
          <Section title="Assets and indicators" origin="data">
            <div className="flex flex-wrap gap-1">
              {intel.assets.instruments.map((i) => (
                <Link key={i.id} to={`/asset/${i.id}`} className="rounded-[4px] border border-line-strong px-1.5 py-0.5 text-[12px] text-ink hover:bg-panel-3">{i.id} <span className="text-muted">{i.name}</span></Link>
              ))}
              {intel.assets.indicators.map((i) => (
                <Link key={i.id} to={`/calendar?indicator=${i.id}`} className="rounded-[4px] border border-line px-1.5 py-0.5 text-[12px] text-ink-2 hover:bg-panel-3">{i.name}</Link>
              ))}
            </div>
            {d.observed_moves.length > 0 && (
              <div className="rounded-[6px] border border-line">
                <p className="border-b border-line px-2.5 py-1.5 text-[11px] text-muted">Observed price change from the last close before publication to the latest stored close. An observation over a stated period: other events in that period also move prices, so it does not show this story caused the change.</p>
                <ul className="divide-y divide-line text-[12px]">
                  {d.observed_moves.map((mv) => (
                    <li key={mv.instrument_id} className="flex items-center justify-between gap-2 px-2.5 py-1">
                      <Link to={`/asset/${mv.instrument_id}`} className="text-ink hover:text-accent">{mv.instrument_id} <span className="text-muted">{mv.name}</span></Link>
                      {mv.status === "ok" && mv.from && mv.to ? (
                        <span className="num text-right">
                          <span className={(mv.value ?? 0) >= 0 ? "text-up" : "text-down"}>{mv.unit === "bp" ? `${(mv.value ?? 0) >= 0 ? "+" : "−"}${fmtNum(Math.abs(mv.value ?? 0), 1)} bp` : fmtPct(mv.value, 2)}</span>
                          <span className="ml-1.5 text-[11px] text-muted">{fmtDate(mv.from.date, false)} → {fmtDate(mv.to.date, false)}</span>
                        </span>
                      ) : <span className="text-[11px] text-muted">{mv.text}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>
        )}

        {context !== "compact" && (
          <Section title="What to watch next" origin="data">
            {intel.watch_next.upcoming.length === 0 && intel.watch_next.latest_releases.length === 0 ? (
              <p className="text-[12px] text-muted">No linked release is scheduled in the data this platform holds; no follow-up is suggested rather than guessing one.</p>
            ) : (
              <ul className="space-y-0.5 text-[12px]">
                {intel.watch_next.upcoming.map((e) => <li key={e.id} className="text-ink-2">{e.title} · <span className="num">{localTime(e.scheduled_at)}</span>{e.is_demo && <span className="text-muted"> (simulated)</span>}</li>)}
                {intel.watch_next.latest_releases.map((r) => (
                  <li key={r.id} className="text-ink-2">Latest official {r.name}: <span className="num text-ink">{fmtNum(r.value, 2)}{r.unit.startsWith("%") ? "%" : ` ${r.unit}`}</span> <span className="text-muted">({fmtDate(r.period)})</span> · <Link to={`/calendar?indicator=${r.id}`} className="text-accent">history</Link></li>
                ))}
              </ul>
            )}
          </Section>
        )}

        <Section title="Source verification" origin="data">
          <ul className="space-y-1 text-[12px]">
            <li className="flex items-center gap-1.5"><CheckCircle2 aria-hidden className="size-3.5 text-up" /> Original: {intel.verification.original.url
              ? <a href={intel.verification.original.url} target="_blank" rel="noreferrer noopener" className="text-accent">{intel.verification.original.publisher}</a>
              : intel.verification.original.publisher}</li>
            {intel.verification.coverage.map((c) => (
              <li key={c.id} className="flex items-start gap-1.5">
                {c.role === "copy" ? <CircleDashed aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted" /> : <CheckCircle2 aria-hidden className="mt-0.5 size-3.5 shrink-0 text-ink-2" />}
                <span>
                  {c.url ? <a href={c.url} target="_blank" rel="noreferrer noopener" className="text-ink hover:text-accent">{c.publisher}</a> : c.publisher}
                  <span className="text-muted"> · {c.role === "copy" ? "republished copy, not independent" : c.role === "commentary" ? "commentary" : "follow-up report"} · {localTime(c.published_at) || "time unknown"}</span>
                  <span className="block text-[11px] text-muted">{c.headline}</span>
                </span>
              </li>
            ))}
            {intel.verification.coverage.length === 0 && <li className="text-muted">No other coverage of this story has been retrieved.</li>}
          </ul>
        </Section>

        <Section title="Uncertainty" origin="platform">
          <ul className="list-disc space-y-0.5 pl-4 text-[12px] text-ink-2">{intel.uncertainty.map((u) => <li key={u}>{u}</li>)}</ul>
          <p className="text-[11px] text-muted">{intel.method}</p>
        </Section>

        {d.legacy.facts.length > 0 && (
          <section className="space-y-1.5">
            <h3 className="text-[12px] font-semibold text-ink">Observations</h3>
            <p className="text-[11px] text-muted">Computed from stored data when you open this item, so they match the charts</p>
            <ul className="space-y-0.5 text-[12px]">
              {d.legacy.facts.map((f, i) => (
                <li key={i} className={f.status === "ok" ? "text-ink-2" : "text-muted"}>{f.text}</li>
              ))}
            </ul>
          </section>
        )}
        {d.legacy.interpretations.length > 0 && (
          <section className="space-y-1.5">
            <h3 className="text-[12px] font-semibold text-ink">Interpretation</h3>
            {d.legacy.interpretations.map((x, i) => (
              <blockquote key={i} className="border-l border-line-strong pl-3 text-[12px] text-ink-2">“{x.text}” <span className="text-muted">— {x.attributed_to}</span></blockquote>
            ))}
          </section>
        )}
        {d.legacy.analysis && (
          <section className="space-y-1.5">
            <h3 className="text-[12px] font-semibold text-ink">Generated analysis</h3>
            <p className="text-[12px] text-ink-2">{d.legacy.analysis.text}</p>
            <p className="text-[11px] text-muted">Method: {d.legacy.analysis.method}</p>
          </section>
        )}

        <footer className="flex flex-wrap gap-1 border-t border-line pt-3">
          {d.topics.map((t) => <span key={t} className="rounded-[4px] bg-panel-2 px-1.5 py-0.5 text-[11px] text-ink-2">{topicLabel(topics, t)}</span>)}
        </footer>
      </article>
    </Wrap>
  );
}
