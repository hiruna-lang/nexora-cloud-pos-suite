import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { SessionProvider, useSession } from './context/SessionContext';
import { unauthorizedRouteRedirect } from './lib/navigation';
import { LoginPage } from './pages/LoginPage';
import { PosTerminalPage } from './pages/PosTerminalPage';

const FloorPlanPage = React.lazy(() =>
  import('./pages/restaurant/FloorPlanPage').then((m) => ({ default: m.FloorPlanPage })),
);
const ReservationsPage = React.lazy(() =>
  import('./pages/restaurant/ReservationsPage').then((m) => ({ default: m.ReservationsPage })),
);
const KdsPage = React.lazy(() =>
  import('./pages/restaurant/KdsPage').then((m) => ({ default: m.KdsPage })),
);
const RecipesPage = React.lazy(() =>
  import('./pages/restaurant/RecipesPage').then((m) => ({ default: m.RecipesPage })),
);
const RestaurantReportsPage = React.lazy(() =>
  import('./pages/restaurant/RestaurantReportsPage').then((m) => ({
    default: m.RestaurantReportsPage,
  })),
);
const ShiftsPage = React.lazy(() =>
  import('./pages/ShiftsPage').then((m) => ({ default: m.ShiftsPage })),
);
const PrintingPage = React.lazy(() =>
  import('./pages/PrintingPage').then((m) => ({ default: m.PrintingPage })),
);
const ExpensesPage = React.lazy(() =>
  import('./pages/finance/ExpensesPage').then((m) => ({ default: m.ExpensesPage })),
);
const FinancePage = React.lazy(() =>
  import('./pages/finance/FinancePage').then((m) => ({ default: m.FinancePage })),
);
const UsersAndAuditPage = React.lazy(() =>
  import('./pages/CoreAdminPages').then((m) => ({ default: m.UsersAndAuditPage })),
);
const ProductsPage = React.lazy(() =>
  import('./pages/BackofficePages').then((m) => ({ default: m.ProductsPage })),
);
const InventoryPage = React.lazy(() =>
  import('./pages/BackofficePages').then((m) => ({ default: m.InventoryPage })),
);
const PurchasingPage = React.lazy(() =>
  import('./pages/BackofficePages').then((m) => ({ default: m.PurchasingPage })),
);
const SalesHistoryPage = React.lazy(() =>
  import('./pages/BackofficePages').then((m) => ({ default: m.SalesHistoryPage })),
);
const CustomersPage = React.lazy(() =>
  import('./pages/BackofficePages').then((m) => ({ default: m.CustomersPage })),
);
const ReportsPage = React.lazy(() =>
  import('./pages/BackofficePages').then((m) => ({ default: m.ReportsPage })),
);
const SettingsAndGovernancePage = React.lazy(() =>
  import('./pages/SettingsAndGovernancePages').then((m) => ({
    default: m.SettingsAndGovernancePage,
  })),
);
const OfflineSyncCentrePage = React.lazy(() =>
  import('./pages/SettingsAndGovernancePages').then((m) => ({
    default: m.OfflineSyncCentrePage,
  })),
);
const PromotionsAndLoyaltyPage = React.lazy(() =>
  import('./pages/retail/RetailModulesPage').then((m) => ({ default: m.PromotionsAndLoyaltyPage })),
);
const BulkImportAndLabelsPage = React.lazy(() =>
  import('./pages/retail/RetailModulesPage').then((m) => ({ default: m.BulkImportAndLabelsPage })),
);
const FashionMatrixPage = React.lazy(() =>
  import('./pages/fashion/FashionModulesPage').then((m) => ({ default: m.FashionMatrixPage })),
);
const FashionExchangesPage = React.lazy(() =>
  import('./pages/fashion/FashionModulesPage').then((m) => ({ default: m.FashionExchangesPage })),
);
const SupermarketLanePage = React.lazy(() =>
  import('./pages/supermarket/SupermarketModulesPage').then((m) => ({
    default: m.SupermarketLanePage,
  })),
);
const SupermarketOpsPage = React.lazy(() =>
  import('./pages/supermarket/SupermarketModulesPage').then((m) => ({
    default: m.SupermarketOpsPage,
  })),
);
const TradeOrdersPage = React.lazy(() =>
  import('./pages/trade/TradeModulesPage').then((m) => ({ default: m.TradeOrdersPage })),
);
const TradeAccountsPage = React.lazy(() =>
  import('./pages/trade/TradeModulesPage').then((m) => ({ default: m.TradeAccountsPage })),
);
const MobileDevicesPage = React.lazy(() =>
  import('./pages/mobile/MobileModulesPage').then((m) => ({ default: m.MobileDevicesPage })),
);
const MobileRepairsPage = React.lazy(() =>
  import('./pages/mobile/MobileModulesPage').then((m) => ({ default: m.MobileRepairsPage })),
);
const AutoPartsFitmentPage = React.lazy(() =>
  import('./pages/auto-parts/AutoPartsModulesPage').then((m) => ({
    default: m.AutoPartsFitmentPage,
  })),
);
const BookshopCataloguePage = React.lazy(() =>
  import('./pages/bookshop/BookshopModulesPage').then((m) => ({
    default: m.BookshopCataloguePage,
  })),
);
const BookshopConsignmentPage = React.lazy(() =>
  import('./pages/bookshop/BookshopModulesPage').then((m) => ({
    default: m.BookshopConsignmentPage,
  })),
);
const CosmeticsOpsPage = React.lazy(() =>
  import('./pages/cosmetics/CosmeticsModulesPage').then((m) => ({ default: m.CosmeticsOpsPage })),
);
const BakeryProductionPage = React.lazy(() =>
  import('./pages/bakery/BakeryModulesPage').then((m) => ({ default: m.BakeryProductionPage })),
);
const BakeryCustomCakesPage = React.lazy(() =>
  import('./pages/bakery/BakeryModulesPage').then((m) => ({ default: m.BakeryCustomCakesPage })),
);
const CafeCounterPage = React.lazy(() =>
  import('./pages/cafe/CafeModulesPage').then((m) => ({ default: m.CafeCounterPage })),
);
const SalonAppointmentsPage = React.lazy(() =>
  import('./pages/salon/SalonModulesPage').then((m) => ({ default: m.SalonAppointmentsPage })),
);
const PharmacyDispensingPage = React.lazy(() =>
  import('./pages/healthcare/HealthcareModulesPage').then((m) => ({
    default: m.PharmacyDispensingPage,
  })),
);
const ClinicWorkspacePage = React.lazy(() =>
  import('./pages/healthcare/HealthcareModulesPage').then((m) => ({
    default: m.ClinicWorkspacePage,
  })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

function AuthenticatedRoutes(): React.JSX.Element {
  const { session, isLoading } = useSession();

  if (isLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-100 text-sm text-slate-600">
        Loading Nexora workspace...
      </div>
    );
  }

  if (!session) {
    return <LoginPage />;
  }

  const defaultRoute = session.navigation[0]?.path ?? '/pos';

  return (
    <React.Suspense
      fallback={<div className="p-6 text-sm text-slate-500">Loading module...</div>}
    >
      <Routes>
        <Route element={<AppShell />}>
          <Route element={<RequireNavigation />}>
            <Route path="/pos" element={<PosTerminalPage />} />
            <Route path="/shifts" element={<ShiftsPage />} />
            <Route path="/sales" element={<SalesHistoryPage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/purchasing" element={<PurchasingPage />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/expenses" element={<ExpensesPage />} />
            <Route path="/finance" element={<FinancePage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/printing" element={<PrintingPage />} />
            <Route path="/users" element={<UsersAndAuditPage />} />
            <Route path="/offline-sync" element={<OfflineSyncCentrePage />} />
            <Route path="/settings" element={<SettingsAndGovernancePage />} />
            <Route path="/restaurant/tables" element={<FloorPlanPage />} />
            <Route path="/restaurant/reservations" element={<ReservationsPage />} />
            <Route path="/restaurant/kds" element={<KdsPage />} />
            <Route path="/restaurant/recipes" element={<RecipesPage />} />
            <Route path="/restaurant/reports" element={<RestaurantReportsPage />} />
            <Route path="/retail/promotions" element={<PromotionsAndLoyaltyPage />} />
            <Route path="/retail/import" element={<BulkImportAndLabelsPage />} />
            <Route path="/fashion/matrix" element={<FashionMatrixPage />} />
            <Route path="/fashion/exchanges" element={<FashionExchangesPage />} />
            <Route path="/supermarket/lane" element={<SupermarketLanePage />} />
            <Route path="/supermarket/ops" element={<SupermarketOpsPage />} />
            <Route path="/trade/orders" element={<TradeOrdersPage />} />
            <Route path="/trade/accounts" element={<TradeAccountsPage />} />
            <Route path="/mobile/devices" element={<MobileDevicesPage />} />
            <Route path="/mobile/repairs" element={<MobileRepairsPage />} />
            <Route path="/auto-parts/fitment" element={<AutoPartsFitmentPage />} />
            <Route path="/bookshop/catalogue" element={<BookshopCataloguePage />} />
            <Route path="/bookshop/consignment" element={<BookshopConsignmentPage />} />
            <Route path="/cosmetics/ops" element={<CosmeticsOpsPage />} />
            <Route path="/bakery/production" element={<BakeryProductionPage />} />
            <Route path="/bakery/cakes" element={<BakeryCustomCakesPage />} />
            <Route path="/cafe/counter" element={<CafeCounterPage />} />
            <Route path="/salon/appointments" element={<SalonAppointmentsPage />} />
            <Route path="/pharmacy/dispensing" element={<PharmacyDispensingPage />} />
            <Route path="/clinic/workspace" element={<ClinicWorkspacePage />} />
          </Route>
          <Route path="*" element={<Navigate to={defaultRoute} replace />} />
        </Route>
      </Routes>
    </React.Suspense>
  );
}

function RequireNavigation(): React.JSX.Element {
  const { session } = useSession();
  const { pathname } = useLocation();
  const redirectPath = unauthorizedRouteRedirect(session?.navigation ?? [], pathname);

  return redirectPath ? <Navigate to={redirectPath} replace /> : <Outlet />;
}

export function App(): React.JSX.Element {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionProvider>
          <AuthenticatedRoutes />
        </SessionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
