import clsx from "clsx";
import { Building2, LineChart, Search, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { SearchResult } from "@/lib/types";

const PAGES: SearchResult[] = [
  { type: "instrument", id: "p-dash", label: "Market overview", sub: "page", href: "/" },
  { type: "instrument", id: "p-markets", label: "Market explorer", sub: "page", href: "/markets" },
  { type: "instrument", id: "p-compare", label: "Comparison workspace", sub: "page", href: "/compare" },
  { type: "instrument", id: "p-wl", label: "Watchlists", sub: "page", href: "/watchlists" },
  { type: "instrument", id: "p-intel", label: "Market intelligence", sub: "page", href: "/intelligence" },
  { type: "instrument", id: "p-cal", label: "Economic calendar", sub: "page", href: "/calendar" },
  { type: "instrument", id: "p-re", label: "Czech real estate", sub: "page", href: "/real-estate" },
  { type: "instrument", id: "p-ws", label: "Research workspace", sub: "page", href: "/workspace" },
];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const term = q.trim();
  const { data, isFetching } = useQuery({
    queryKey: ["search", term], queryFn: () => api.search(term), enabled: open && term.length > 0, staleTime: 60_000,
  });
  const results = useMemo(() => {
    if (!term) return PAGES;
    const pages = PAGES.filter((p) => p.label.toLowerCase().includes(term.toLowerCase()));
    return [...(data?.items ?? []), ...pages];
  }, [term, data]);

  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);
  useEffect(() => {
    setActive(0);
  }, [term]);

  if (!open) return null;
  const go = (r: SearchResult) => {
    navigate(r.href);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/60 p-4 pt-[14vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Search" onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-xl border border-line-strong bg-panel shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search aria-hidden className="size-4 text-muted" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              else if (e.key === "Enter" && results[active]) go(results[active]);
            }}
            placeholder="Search NVDA, bitcoin, CPI, Brno…"
            aria-label="Search query"
            aria-controls="palette-results"
            className="h-11 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted"
          />
          {isFetching && <span className="text-[11px] text-muted">searching…</span>}
        </div>
        <ul id="palette-results" role="listbox" className="max-h-[50vh] overflow-y-auto py-1">
          {results.length === 0 && <li className="px-4 py-6 text-center text-[12.5px] text-muted">No matches for “{term}”.</li>}
          {results.map((r, i) => {
            const Icon = r.type === "region" ? Building2 : r.type === "indicator" ? LineChart : TrendingUp;
            return (
              <li key={`${r.type}-${r.id}`} role="option" aria-selected={i === active}>
                <button
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(r)}
                  className={clsx("flex w-full items-center gap-3 px-3 py-2 text-left", i === active ? "bg-panel-3" : "")}
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                  <span className="flex-1 truncate text-[13px] text-ink">{r.label}</span>
                  <span className="text-[11px] text-muted">{r.sub}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-line px-3 py-1.5 text-[10.5px] text-muted">↑↓ to navigate · Enter to open · Esc to close</div>
      </div>
    </div>
  );
}
