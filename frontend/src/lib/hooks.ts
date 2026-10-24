import type { CompareOptions } from "./types";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export const useMeta = () => useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: 60_000 });
export const useDashboard = () => useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
export const useInstruments = (p: Parameters<typeof api.instruments>[0]) =>
  useQuery({ queryKey: ["instruments", p], queryFn: () => api.instruments(p), placeholderData: keepPreviousData });
export const useInstrument = (id: string) =>
  useQuery({ queryKey: ["instrument", id], queryFn: () => api.instrument(id), enabled: !!id });
export const useHistory = (id: string, range: string, interval: "D" | "W" | "M" = "D", sma: number[] = []) =>
  useQuery({ queryKey: ["history", id, range, interval, sma], queryFn: () => api.history(id, range, interval, sma), enabled: !!id,
             placeholderData: keepPreviousData });
export const useCompare = (ids: string[], range: string, opts: CompareOptions = {}) =>
  useQuery({ queryKey: ["compare", ids, range, opts], queryFn: () => api.compare(ids, range, opts), enabled: ids.length > 0,
             placeholderData: keepPreviousData });
export const useNews = (p: Parameters<typeof api.news>[0] = {}) =>
  useQuery({ queryKey: ["news", p], queryFn: () => api.news(p) });
export const useIndicators = () => useQuery({ queryKey: ["indicators"], queryFn: api.indicators });
export const useIndicator = (id: string | null) =>
  useQuery({ queryKey: ["indicator", id], queryFn: () => api.indicator(id!), enabled: !!id });
export const useCalendar = (p: Parameters<typeof api.calendar>[0] = {}) =>
  useQuery({ queryKey: ["calendar", p], queryFn: () => api.calendar(p), placeholderData: keepPreviousData });
export const useRealEstate = () => useQuery({ queryKey: ["re"], queryFn: api.realEstate });
export const useRegion = (id: string | null) =>
  useQuery({ queryKey: ["region", id], queryFn: () => api.region(id!), enabled: !!id, placeholderData: keepPreviousData });
export const useWatchlists = () => useQuery({ queryKey: ["watchlists"], queryFn: api.watchlists });
export const useComparisons = () => useQuery({ queryKey: ["comparisons"], queryFn: api.comparisons });
export const useNotes = () => useQuery({ queryKey: ["notes"], queryFn: api.notes });
export const useAuthConfig = () => useQuery({ queryKey: ["auth-config"], queryFn: api.authConfig, staleTime: Infinity });
export const useAccount = () => useQuery({ queryKey: ["account"], queryFn: api.account, retry: false });

/** Mutation helper that refreshes the given query keys on success. */
export function useInvalidatingMutation<A, R>(fn: (a: A) => Promise<R>, keys: string[][]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k }))),
  });
}
