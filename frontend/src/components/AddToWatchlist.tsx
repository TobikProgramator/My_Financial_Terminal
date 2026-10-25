import clsx from "clsx";
import { Check, Plus, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useInvalidatingMutation, useWatchlists } from "@/lib/hooks";
import { Button } from "./ui";

/** Toggle an instrument's membership in any watchlist; can create a new list inline. */
export function AddToWatchlist({ instrumentId, compact = false }: { instrumentId: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const { data } = useWatchlists();
  const keys = [["watchlists"]];
  const add = useInvalidatingMutation(({ wid }: { wid: number }) => api.addToWatchlist(wid, instrumentId), keys);
  const remove = useInvalidatingMutation(({ wid }: { wid: number }) => api.removeFromWatchlist(wid, instrumentId), keys);
  const create = useInvalidatingMutation(async (name: string) => {
    const wl = await api.createWatchlist(name);
    return api.addToWatchlist(wl.id, instrumentId);
  }, keys);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const lists = data?.items ?? [];
  const inAny = lists.some((l) => l.items.some((i) => i.id === instrumentId));
  const error = add.error ?? remove.error ?? create.error;

  return (
    <div ref={ref} className="relative" data-tour="add-to-watchlist">
      {compact ? (
        <button aria-label={`Watchlists for ${instrumentId}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}
          className={clsx("rounded p-1 hover:bg-panel-3", inAny ? "text-accent" : "text-muted hover:text-ink")}>
          <Star className="size-3.5" fill={inAny ? "currentColor" : "none"} />
        </button>
      ) : (
        <Button aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Star className={clsx("size-3.5", inAny && "text-accent")} fill={inAny ? "currentColor" : "none"} />
          {inAny ? "In watchlist" : "Add to watchlist"}
        </Button>
      )}
      {open && (
        <div role="menu" className="bg-panel border border-line-strong shadow-xl absolute right-0 z-50 mt-1 w-64 rounded-[8px] py-1">
          <p className="px-3 pt-1 pb-1.5 text-[11px] tracking-wider text-muted uppercase">Watchlists</p>
          {lists.map((l) => {
            const has = l.items.some((i) => i.id === instrumentId);
            return (
              <button
                key={l.id}
                role="menuitemcheckbox"
                aria-checked={has}
                disabled={add.isPending || remove.isPending}
                onClick={() => (has ? remove : add).mutate({ wid: l.id })}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-panel-3"
              >
                <span className={clsx("flex size-4 items-center justify-center rounded-[4px] border",
                  has ? "border-accent bg-accent text-accent-ink" : "border-line-strong")}>
                  {has && <Check className="size-3" strokeWidth={3} />}
                </span>
                <span className="flex-1 truncate">{l.name}</span>
                <span className="num text-[11px] text-muted">{l.items.length}</span>
              </button>
            );
          })}
          <form
            className="mt-1 flex gap-1 border-t border-line px-2 pt-2 pb-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (newName.trim()) create.mutate(newName.trim(), { onSuccess: () => setNewName("") });
            }}
          >
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New watchlist…"
              aria-label="New watchlist name" maxLength={80}
              className="h-7 min-w-0 flex-1 rounded-[4px] border border-line bg-bg px-2 text-[12px] outline-none focus:border-accent" />
            <Button type="submit" disabled={!newName.trim() || create.isPending} aria-label="Create watchlist and add">
              <Plus className="size-3.5" />
            </Button>
          </form>
          {error && <p role="alert" className="px-3 pb-1 text-[11px] text-down">{(error as Error).message}</p>}
        </div>
      )}
    </div>
  );
}
