import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import AppShell from "./shell/AppShell";

const TankPage = lazy(() => import("./pages/tank/TankPage"));
const FishPage = lazy(() => import("./pages/fish/FishPage"));
const FishDetailPage = lazy(() => import("./pages/fish/FishDetailPage"));
const WaterPage = lazy(() => import("./pages/water/WaterPage"));
const HatcheryPage = lazy(() => import("./pages/hatchery/HatcheryPage"));
const SuppliesPage = lazy(() => import("./pages/supplies/SuppliesPage"));
const MarketPage = lazy(() => import("./pages/market/MarketPage"));
const LogbookPage = lazy(() => import("./pages/logbook/LogbookPage"));
const WalletPage = lazy(() => import("./pages/wallet/WalletPage"));
const KitPage = lazy(() => import("./pages/kit/KitPage"));

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Design kit: shared primitives on one page, no server needed. */}
        <Route
          path="kit"
          element={
            <Suspense fallback={null}>
              <KitPage />
            </Suspense>
          }
        />
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/tank" replace />} />
          <Route path="tank" element={<TankPage />} />
          <Route path="fish" element={<FishPage />} />
          <Route path="fish/:fishId" element={<FishDetailPage />} />
          <Route path="water" element={<WaterPage />} />
          <Route path="hatchery" element={<HatcheryPage />} />
          <Route path="supplies" element={<SuppliesPage />} />
          <Route path="market" element={<MarketPage />} />
          <Route path="logbook" element={<LogbookPage />} />
          <Route path="wallet" element={<WalletPage />} />
          <Route path="*" element={<Navigate to="/tank" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
