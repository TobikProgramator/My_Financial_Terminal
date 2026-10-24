import { Route, Routes } from "react-router-dom";
import { TourProvider } from "@/features/tour/TourProvider";
import { AssetPage } from "@/pages/AssetPage";
import { CalendarPage } from "@/pages/CalendarPage";
import { ComparePage } from "@/pages/ComparePage";
import { DashboardPage } from "@/pages/DashboardPage";
import { DataPage } from "@/pages/DataPage";
import { ExplorerPage } from "@/pages/ExplorerPage";
import { IntelligencePage } from "@/pages/IntelligencePage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { RealEstatePage } from "@/pages/RealEstatePage";
import { WatchlistsPage } from "@/pages/WatchlistsPage";
import { WorkspacePage } from "@/pages/WorkspacePage";
import { Layout } from "./Layout";

export function App() {
  return (
    <TourProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="markets" element={<ExplorerPage />} />
          <Route path="asset/:id" element={<AssetPage />} />
          <Route path="compare" element={<ComparePage />} />
          <Route path="watchlists" element={<WatchlistsPage />} />
          <Route path="intelligence" element={<IntelligencePage />} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="real-estate" element={<RealEstatePage />} />
          <Route path="workspace" element={<WorkspacePage />} />
          <Route path="data" element={<DataPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </TourProvider>
  );
}
