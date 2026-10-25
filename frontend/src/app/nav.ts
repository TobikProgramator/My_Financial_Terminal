import {
  Building2, CalendarDays, Compass, Database, GitCompareArrows, LayoutDashboard, Newspaper, Star, Table2, User,
} from "lucide-react";

/** One navigation config for the sidebar, the mobile tab bar and its "More" sheet. */
export const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard, tour: "nav-dashboard", end: true },
  { to: "/markets", label: "Markets", icon: Table2, tour: "nav-markets" },
  { to: "/compare", label: "Compare", icon: GitCompareArrows, tour: "nav-compare" },
  { to: "/watchlists", label: "Watchlists", icon: Star, tour: "nav-watchlists" },
  { to: "/intelligence", label: "Intelligence", icon: Newspaper, tour: "nav-intelligence" },
  { to: "/calendar", label: "Calendar & macro", icon: CalendarDays, tour: "nav-calendar" },
  { to: "/real-estate", label: "Real estate", icon: Building2, tour: "nav-realestate" },
  { to: "/workspace", label: "Workspace", icon: Compass, tour: "nav-workspace" },
] as const;

export const DATA_NAV = { to: "/data", label: "Data & sources", icon: Database } as const;
export const ACCOUNT_NAV = { to: "/account", label: "Account & preferences", icon: User } as const;

/** The first entries appear as mobile tabs; the rest live under "More". */
export const MOBILE_TABS = NAV.slice(0, 4);
export const MOBILE_MORE = [...NAV.slice(4), DATA_NAV, ACCOUNT_NAV];

/** Navigation without sections that have no data (Real estate without a real-estate source). */
export function visibleNav<T extends { to: string }>(items: readonly T[], f: { real_estate: boolean }): T[] {
  return items.filter((n) => n.to !== "/real-estate" || f.real_estate);
}
