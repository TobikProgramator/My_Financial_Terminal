import clsx from "clsx";
import { BookOpen, Building2, Database, LayoutGrid, LineChart, Newspaper, PlayCircle, Search, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Kbd } from "@/components/ui";
import { useTour } from "@/features/tour/TourProvider";
import { api } from "@/lib/api";
import { useFeatures } from "@/lib/hooks";

/** "⌘K" on Apple platforms, "Ctrl K" elsewhere. */
export const MOD_KEY_LABEL =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? "⌘K" : "Ctrl K";

type Group = "Learn" | "Pages" | "Instruments" | "Indicators" | "Regions" | "Intelligence";
interface Item {
  key: string;
  group: Group;
  label: string;
  sub: string;
  href?: string;
  run?: "tour";
  keywords?: string;
}

const LEARN: Item[] = [
  { key: "l-tour", group: "Learn", label: "Start the guided tour", sub: "4 minutes", run: "tour", keywords: "help tutorial guide learn demo walkthrough" },
  { key: "l-data", group: "Learn", label: "Where does this data come from?", sub: "Data & sources", href: "/data", keywords: "source provenance simulated demo licence freshness" },
];
const PAGES: Item[] = [
  { key: "p-dash", group: "Pages", label: "Market overview", sub: "page", href: "/", keywords: "home dashboard snapshot" },
  { key: "p-markets", group: "Pages", label: "Market explorer", sub: "page", href: "/markets", keywords: "instruments stocks etf crypto directory" },
  { key: "p-compare", group: "Pages", label: "Comparison workspace", sub: "page", href: "/compare", keywords: "correlation rebased" },
  { key: "p-wl", group: "Pages", label: "Watchlists", sub: "page", href: "/watchlists", keywords: "follow favourites" },
  { key: "p-intel", group: "Pages", label: "Market intelligence", sub: "page", href: "/intelligence", keywords: "news analysis facts" },
  { key: "p-cal", group: "Pages", label: "Economic calendar", sub: "page", href: "/calendar", keywords: "macro inflation cpi gdp rates central bank earnings" },
  { key: "p-re", group: "Pages", label: "Czech real estate", sub: "page", href: "/real-estate", keywords: "housing property flats houses prices affordability wages" },
  { key: "p-ws", group: "Pages", label: "Research workspace", sub: "page", href: "/workspace", keywords: "notes saved" },
];
const GROUP_ORDER: Group[] = ["Learn", "Pages", "Instruments", "Indicators", "Regions", "Intelligence"];
const matches = (i: Item, t: string) => `${i.label} ${i.keywords ?? ""}`.toLowerCase().includes(t.toLowerCase());

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const features = useFeatures();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const navigate = useNavigate();
  const tour = useTour();
  const term = q.trim();
  const { data, isFetching } = useQuery({
    queryKey: ["search", term], queryFn: () => api.search(term), enabled: open && term.length > 0, staleTime: 60_000,
  });
  const items = useMemo<Item[]>(() => {
    const remote: Item[] = (data?.items ?? []).map((r) => ({
      key: `${r.type}-${r.id}`,
      group: r.type === "region" ? "Regions" : r.type === "indicator" ? "Indicators" : r.type === "news" ? "Intelligence" : "Instruments",
      label: r.label, sub: r.sub, href: r.href,
    }));
    const pages = PAGES.filter((p) => p.href !== "/real-estate" || features.real_estate);
    const local = term ? [...LEARN, ...pages].filter((i) => matches(i, term)) : [...LEARN, ...pages];
    return [...local, ...remote].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  }, [term, data, features.real_estate]);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement as HTMLElement | null;
    setQ("");
    setActive(0);
    setTimeout(() => inputRef.current?.focus(), 0);
    return () => opener.current?.focus?.();
  }, [open]);
  useEffect(() => {
    setActive(0);
  }, [term]);
  useEffect(() => {
    document.getElementById(`palette-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;
  const go = (r: Item) => {
    onClose();
    if (r.run === "tour") tour.start(0);
    else if (r.href) navigate(r.href);
  };
  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center bg-black/60 p-4 pt-[14vh]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Search and learn" onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-[8px] border border-line-strong bg-panel-2 shadow-2xl">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search aria-hidden className="size-4 text-muted" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-autocomplete="list"
            aria-activedescendant={items[active] ? `palette-opt-${active}` : undefined}
            aria-label="Search instruments, indicators, regions, or learn"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "Tab") e.preventDefault(); // the dialog's only focusable control
              else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              else if (e.key === "Enter" && items[active]) go(items[active]);
            }}
            placeholder="Search NVDA, bitcoin, CPI, Brno… or ask to learn"
            className="h-11 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted"
          />
          <span aria-hidden className={clsx("w-[72px] text-right text-[12px] text-muted", !isFetching && "invisible")}>searching…</span>
        </div>
        <div role="status" aria-live="polite" className="sr-only">
          {isFetching ? "Searching" : `${items.length} results`}
        </div>
        <ul id="palette-results" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto py-1">
          {items.length === 0 && (
            <li role="presentation" className="px-4 py-6 text-center text-[13px] text-muted">
              No matches for “{term}”. Try a ticker like NVDA, a country like Czechia, or a topic like “inflation” or “yield”.
            </li>
          )}
          {items.map((r, i) => {
            const Icon = r.run === "tour" ? PlayCircle : r.group === "Learn" ? BookOpen : r.group === "Pages" ? LayoutGrid
              : r.group === "Regions" ? Building2 : r.group === "Indicators" ? LineChart : r.group === "Intelligence" ? Newspaper : r.href === "/data" ? Database : TrendingUp;
            const heading = i === 0 || items[i - 1].group !== r.group;
            return (
              <li key={r.key} role="presentation">
                {heading && (
                  <div aria-hidden className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">{r.group}</div>
                )}
                <div
                  id={`palette-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(r)}
                  className={clsx("flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left", i === active && "bg-panel-3")}
                >
                  <Icon aria-hidden className={clsx("size-4 shrink-0", r.group === "Learn" ? "text-accent" : "text-muted")} />
                  <span className="flex-1 truncate text-[14px] text-ink">{r.label}</span>
                  <span className="text-[12px] text-muted">{r.sub}</span>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-[12px] text-muted">
          <span><Kbd>↑</Kbd> <Kbd>↓</Kbd> navigate</span>
          <span><Kbd>Enter</Kbd> open</span>
          <span><Kbd>Esc</Kbd> close</span>
        </div>
      </div>
    </div>
  );
}
