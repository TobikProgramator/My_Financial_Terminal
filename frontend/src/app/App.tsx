import { useEffect, useRef } from "react";
import { Route, Routes, useNavigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/features/auth/AuthProvider";
import { CurrencyProvider } from "@/features/currency/CurrencyContext";
import { ThemeProvider } from "@/features/theme/ThemeContext";
import { TourProvider } from "@/features/tour/TourProvider";
import { useFeatures } from "@/lib/hooks";
import { AccountPage } from "@/pages/AccountPage";
import { AssetPage } from "@/pages/AssetPage";
import { AuthCallbackPage } from "@/pages/AuthCallbackPage";
import { CalendarPage } from "@/pages/CalendarPage";
import { ComparePage } from "@/pages/ComparePage";
import { DashboardPage } from "@/pages/DashboardPage";
import { DataPage } from "@/pages/DataPage";
import { ExplorerPage } from "@/pages/ExplorerPage";
import { IntelligencePage } from "@/pages/IntelligencePage";
import { LoginPage } from "@/pages/LoginPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { RealEstatePage } from "@/pages/RealEstatePage";
import { WatchlistsPage } from "@/pages/WatchlistsPage";
import { WorkspacePage } from "@/pages/WorkspacePage";
import { Layout } from "./Layout";

function DefaultLandingRoute() {
  const { preferences, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const hasRedirected = useRef(false);

  useEffect(() => {
    if (
      !isLoading &&
      isAuthenticated &&
      preferences?.default_landing_page &&
      preferences.default_landing_page !== "/" &&
      !hasRedirected.current
    ) {
      hasRedirected.current = true;
      navigate(preferences.default_landing_page, { replace: true });
    }
  }, [isLoading, isAuthenticated, preferences, navigate]);

  return <DashboardPage />;
}

export function App() {
  const { available } = useFeatures();
  return (
    <AuthProvider>
      <ThemeProvider>
        <CurrencyProvider>
          <TourProvider available={available}>
            <Routes>
              <Route element={<Layout />}>
              <Route index element={<DefaultLandingRoute />} />
              <Route path="markets" element={<ExplorerPage />} />
              <Route path="asset/:id" element={<AssetPage />} />
              <Route path="compare" element={<ComparePage />} />
              <Route path="watchlists" element={<WatchlistsPage />} />
              <Route path="intelligence" element={<IntelligencePage />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="real-estate" element={<RealEstatePage />} />
              <Route path="workspace" element={<WorkspacePage />} />
              <Route path="data" element={<DataPage />} />
              <Route path="account" element={<AccountPage />} />
              <Route path="login" element={<LoginPage />} />
              <Route path="auth/callback" element={<AuthCallbackPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </TourProvider>
      </CurrencyProvider>
    </ThemeProvider>
  </AuthProvider>
  );
}
