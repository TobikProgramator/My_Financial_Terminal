import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { storage } from "@/lib/storage";
import type { ChartLayout, Drawing } from "@/lib/types";

/**
 * idle: nothing to save · pending: edits waiting for the debounce · saving · saved
 * error: the last save failed (work kept locally, retry offered)
 * conflict: the saved layout changed elsewhere; the user picks which version wins
 */
export type SaveStatus = "loading" | "load-error" | "idle" | "pending" | "saving" | "saved" | "error" | "conflict";

interface Doc { iid: string; drawings: Drawing[]; hidden: boolean }
/** one undo step: hiding all drawings is undoable like any edit */
interface Snap { drawings: Drawing[]; hidden: boolean }
interface Backup { base_revision: number; drawings: Drawing[]; hidden: boolean; at: string }

const SAVE_DELAY = 700;
const HISTORY_LIMIT = 100;
const backupKey = (iid: string) => `tsfi.chartDraft.v1.${iid}`;

export interface ChartDrawings {
  ready: boolean;
  drawings: Drawing[];
  hidden: boolean;
  status: SaveStatus;
  error: string | null;
  canUndo: boolean;
  canRedo: boolean;
  /** replace drawings as one undoable step */
  commit: (next: Drawing[]) => void;
  /** live update during a drag: not recorded until endGesture */
  preview: (next: Drawing[]) => void;
  beginGesture: () => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  setHidden: (hidden: boolean) => void;
  retry: () => void;
  reload: () => void;
  /** conflict resolution: keep this tab's drawings and overwrite the saved version */
  keepMine: () => void;
  /** conflict resolution: discard this tab's changes and load the saved version */
  takeSaved: () => void;
}

/** One instrument's drawings: loads them, records undo history and saves changes in the background. */
export function useChartDrawings(instrumentId: string): ChartDrawings {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["chartLayout", instrumentId],
    queryFn: () => api.chartLayout(instrumentId),
    enabled: !!instrumentId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const [doc, setDoc] = useState<Doc | null>(null);
  const [past, setPast] = useState<Snap[]>([]);
  const [future, setFuture] = useState<Snap[]>([]);
  const [status, setStatus] = useState<SaveStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const docRef = useRef<Doc | null>(null);
  const base = useRef(0);
  const dirty = useRef(false);
  const saving = useRef(false);
  const gestureStart = useRef<Drawing[] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const conflictBackup = useRef<Backup | null>(null);

  const apply = useCallback((next: Doc, markDirty = true) => {
    docRef.current = next;
    setDoc(next);
    if (markDirty) {
      dirty.current = true;
      // keep unsaved work in this browser until the server has it
      storage.set(backupKey(next.iid), { base_revision: base.current, drawings: next.drawings, hidden: next.hidden,
                                         at: new Date().toISOString() } satisfies Backup);
      setStatus((s) => (s === "conflict" ? s : "pending"));
    }
  }, []);

  // adopt the server layout (or a newer local backup) whenever the instrument changes
  const loadFrom = useCallback((layout: ChartLayout) => {
    base.current = layout.revision;
    let backup = storage.get<Backup | null>(backupKey(layout.instrument_id), null);
    setPast([]);
    setFuture([]);
    const same = backup && backup.hidden === layout.settings.drawings_hidden
      && JSON.stringify(backup.drawings) === JSON.stringify(layout.drawings);
    if (backup && same) {
      // the server already has exactly this (e.g. the save on leaving the page landed): nothing to restore
      storage.remove(backupKey(layout.instrument_id));
      backup = null;
    }
    if (backup && backup.base_revision === layout.revision) {
      // unsaved work from an earlier visit that the server never received: restore and save it
      apply({ iid: layout.instrument_id, drawings: backup.drawings, hidden: backup.hidden });
      return;
    }
    docRef.current = { iid: layout.instrument_id, drawings: layout.drawings, hidden: layout.settings.drawings_hidden };
    setDoc(docRef.current);
    dirty.current = false;
    if (backup) {
      // the saved version moved on since this backup was taken: let the user decide
      setStatus("conflict");
      setError("Unsaved drawings from an earlier session differ from the saved version.");
      conflictBackup.current = backup;
    } else {
      setStatus("idle");
      setError(null);
    }
  }, [apply]);

  useEffect(() => {
    if (query.data && query.data.instrument_id === instrumentId.toUpperCase() && docRef.current?.iid !== query.data.instrument_id) {
      loadFrom(query.data);
    }
  }, [query.data, instrumentId, loadFrom]);

  useEffect(() => {
    if (query.error && !query.data) {
      setStatus("load-error");
      setError(query.error instanceof Error ? query.error.message : "Drawings could not be loaded.");
    }
  }, [query.error, query.data]);

  const save = useCallback(async (opts: { keepalive?: boolean } = {}) => {
    const snapshot = docRef.current;
    if (!snapshot || !dirty.current || saving.current) return;
    saving.current = true;
    setStatus("saving");
    try {
      const res = await api.saveChartLayout(snapshot.iid, {
        drawings: snapshot.drawings, settings: { drawings_hidden: snapshot.hidden }, base_revision: base.current,
      }, opts.keepalive);
      base.current = res.revision;
      qc.setQueryData(["chartLayout", snapshot.iid], res);
      if (docRef.current === snapshot) {
        dirty.current = false;
        storage.remove(backupKey(snapshot.iid));
        setStatus("saved");
        setError(null);
      } else if (docRef.current?.iid === snapshot.iid) {
        // edited while saving: re-stamp the backup with the new base and save again
        storage.set(backupKey(snapshot.iid), { base_revision: base.current, drawings: docRef.current.drawings,
                                               hidden: docRef.current.hidden, at: new Date().toISOString() });
        setStatus("pending");
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setStatus("conflict");
        setError("These drawings were changed in another tab or window.");
      } else {
        setStatus("error");
        setError(e instanceof ApiError && e.status === 422
          ? "The drawings could not be saved: the server rejected them as invalid."
          : e instanceof Error ? e.message : "The drawings could not be saved.");
      }
    } finally {
      saving.current = false;
    }
  }, [qc]);

  // debounce saves after edits; never while a conflict is unresolved
  useEffect(() => {
    if (status !== "pending") return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), SAVE_DELAY);
    return () => window.clearTimeout(timer.current);
  }, [status, doc, save]);

  // leaving the page with unsaved edits: the backup already holds them, so no prompt; send them now
  // with keepalive so the request outlives the page
  useEffect(() => {
    const onLeave = () => { if (dirty.current) void save({ keepalive: true }); };
    window.addEventListener("pagehide", onLeave);
    return () => window.removeEventListener("pagehide", onLeave);
  }, [save]);

  // switching instrument: flush the previous chart's pending edits
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    if (dirty.current) void save();
  }, [instrumentId, save]);

  const current = doc && doc.iid === instrumentId.toUpperCase() ? doc : null;
  const record = useCallback((prev: Snap) => {
    setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), prev]);
    setFuture([]);
  }, []);

  const commit = useCallback((next: Drawing[]) => {
    const d = docRef.current;
    if (!d) return;
    record({ drawings: d.drawings, hidden: d.hidden });
    apply({ ...d, drawings: next });
  }, [apply, record]);

  const preview = useCallback((next: Drawing[]) => {
    const d = docRef.current;
    if (!d) return;
    docRef.current = { ...d, drawings: next };
    setDoc(docRef.current);
  }, []);

  const beginGesture = useCallback(() => {
    gestureStart.current = docRef.current?.drawings ?? null;
  }, []);

  const endGesture = useCallback(() => {
    const start = gestureStart.current;
    gestureStart.current = null;
    const d = docRef.current;
    if (!start || !d || start === d.drawings) return;
    record({ drawings: start, hidden: d.hidden });
    apply(d);
  }, [apply, record]);

  const undo = useCallback(() => {
    const d = docRef.current;
    if (!d || !past.length) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [{ drawings: d.drawings, hidden: d.hidden }, ...f]);
    apply({ ...d, ...prev });
  }, [apply, past]);

  const redo = useCallback(() => {
    const d = docRef.current;
    if (!d || !future.length) return;
    const [next, ...rest] = future;
    setFuture(rest);
    setPast((p) => [...p, { drawings: d.drawings, hidden: d.hidden }]);
    apply({ ...d, ...next });
  }, [apply, future]);

  const setHidden = useCallback((hidden: boolean) => {
    const d = docRef.current;
    if (!d || d.hidden === hidden) return;
    record({ drawings: d.drawings, hidden: d.hidden });
    apply({ ...d, hidden });
  }, [apply, record]);

  const retry = useCallback(() => {
    setStatus("pending");
  }, []);

  const reload = useCallback(() => {
    void query.refetch();
  }, [query]);

  const keepMine = useCallback(async () => {
    const d = docRef.current;
    if (!d) return;
    const latest = await api.chartLayout(d.iid).catch(() => null);
    if (!latest) { setStatus("error"); setError("The saved version could not be checked. Retry when the server is reachable."); return; }
    base.current = latest.revision;
    const backup = conflictBackup.current;
    conflictBackup.current = null;
    // a restored backup wins over what is on screen only when the conflict came from loading it
    const drawings = backup ? backup.drawings : d.drawings;
    const hidden = backup ? backup.hidden : d.hidden;
    if (backup) record({ drawings: d.drawings, hidden: d.hidden });
    setError(null);
    setStatus("idle");
    apply({ iid: d.iid, drawings, hidden });
  }, [apply, record]);

  const takeSaved = useCallback(async () => {
    const d = docRef.current;
    if (!d) return;
    const latest = await api.chartLayout(d.iid).catch(() => null);
    if (!latest) { setStatus("error"); setError("The saved version could not be loaded. Retry when the server is reachable."); return; }
    storage.remove(backupKey(d.iid));
    conflictBackup.current = null;
    qc.setQueryData(["chartLayout", d.iid], latest);
    docRef.current = null;
    loadFrom(latest);
  }, [loadFrom, qc]);

  return {
    ready: !!current,
    drawings: current?.drawings ?? [],
    hidden: current?.hidden ?? false,
    status: current ? status : query.error ? "load-error" : "loading",
    error,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    commit, preview, beginGesture, endGesture, undo, redo, setHidden, retry, reload,
    keepMine: () => void keepMine(),
    takeSaved: () => void takeSaved(),
  };
}
