import { useCallback } from "react";
import type { CompareOptions, ListingQuery } from "./types";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export const useMeta = () => useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: 60_000 });

/** Which kinds of data exist. While /meta loads everything counts as present, so nothing flickers away. */
export function useFeatures() {
  const { data } = useMeta();
  const f = data?.features;
  const has = {
    real_estate: f ? f.real_estate : true,
    calendar_events: f ? f.calendar_events : true,
    news: f ? f.news : true,
    demo: data ? data.mode !== "real" : true,
    real: data ? data.mode !== "demo" : true,
  };
  const key = JSON.stringify(has);
  // stable while the answer is unchanged, so consumers (the tour) do not recompute on every render
  const available = useCallback((k: keyof typeof has) => (JSON.parse(key) as typeof has)[k], [key]);
  return { ...has, available };
}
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

/* ---- Property listings: every upstream request costs provider quota, so these never retry, never refetch on
   their own, and run only for a submitted query (null = do not fetch). ---- */
const LISTING_QUERY = { retry: false, staleTime: Infinity, gcTime: 60 * 60_000, refetchOnWindowFocus: false,
                        refetchOnReconnect: false } as const;
export const useListings = (q: ListingQuery | null) =>
  useQuery({ queryKey: ["listings", q], queryFn: () => api.listings(q!), enabled: q !== null, ...LISTING_QUERY,
             placeholderData: keepPreviousData });
export const useRecentListings = () => useQuery({ queryKey: ["listings-recent"], queryFn: api.recentListings, retry: false });
export const useListing = (id: string | null) =>
  useQuery({ queryKey: ["listing", id], queryFn: () => api.listing(id!), enabled: !!id, ...LISTING_QUERY });
export const useRentalAnalysis = (q: ListingQuery | null) =>
  useQuery({ queryKey: ["rental", q], queryFn: () => api.rentalAnalysis(q!), enabled: q !== null, ...LISTING_QUERY });
export const useListingProvider = () =>
  useQuery({ queryKey: ["listing-provider"], queryFn: api.listingProvider, retry: false, staleTime: 30_000 });

/** Re-run a search against the provider (one request), replacing the cached answer. */
export function useRefreshListings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (q: ListingQuery) => api.listings(q, true),
    onSuccess: (data, q) => {
      qc.setQueryData(["listings", q], data);
      qc.invalidateQueries({ queryKey: ["listings-recent"] });
      qc.invalidateQueries({ queryKey: ["listing-provider"] });
    },
  });
}

export function useTestListingProvider() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.testListingProvider,
                       onSuccess: (data) => qc.setQueryData(["listing-provider"], data) });
}

export const useSavedProperties = () => useQuery({ queryKey: ["saved-properties"], queryFn: api.savedProperties });
export function useSaveProperty() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.saveProperty,
                       onSuccess: () => qc.invalidateQueries({ queryKey: ["saved-properties"] }) });
}
export function useDeleteSavedProperty() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.deleteSavedProperty,
                       onSuccess: () => qc.invalidateQueries({ queryKey: ["saved-properties"] }) });
}
