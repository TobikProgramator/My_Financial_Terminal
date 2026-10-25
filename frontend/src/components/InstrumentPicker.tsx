import { Plus } from "lucide-react";
import { useState } from "react";
import { useInstruments } from "@/lib/hooks";
import { ClassTag, LoadingRows } from "./ui";

/** Type-ahead instrument search; Enter picks the first match. */
export function InstrumentPicker({ exclude, onPick, placeholder = "Add instrument…", tour = "compare-add" }: {
  exclude: string[]; onPick: (id: string) => void; placeholder?: string; tour?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useInstruments({});
  const matches = (data?.items ?? []).filter((i) => !exclude.includes(i.id) &&
    (!q || `${i.id} ${i.name} ${i.symbol}`.toLowerCase().includes(q.toLowerCase()))).slice(0, 10);
  return (
    <div className="relative" data-tour={tour}>
      <div className="flex h-7 items-center gap-1 rounded-[6px] border border-dashed border-line-strong px-2">
        <Plus aria-hidden className="size-3.5 text-muted" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => { if (e.key === "Enter" && matches[0]) { onPick(matches[0].id); setQ(""); } }}
          placeholder={placeholder} aria-label={placeholder}
          className="w-36 bg-transparent text-[12px] outline-none placeholder:text-muted" />
      </div>
      {open && (
        <ul className="bg-panel border border-line-strong shadow-xl absolute z-40 mt-1 max-h-72 w-72 overflow-y-auto rounded-[8px] py-1" role="listbox">
          {isLoading && <li><LoadingRows rows={3} /></li>}
          {matches.map((m) => (
            <li key={m.id}>
              <button role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onPick(m.id); setQ(""); setOpen(false); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-panel-3">
                <span className="w-14 font-medium text-ink">{m.symbol}</span>
                <span className="flex-1 truncate text-ink-2">{m.name}</span>
                <ClassTag cls={m.asset_class} />
              </button>
            </li>
          ))}
          {!isLoading && matches.length === 0 && <li className="px-3 py-2 text-[12px] text-muted">No matches</li>}
        </ul>
      )}
    </div>
  );
}
