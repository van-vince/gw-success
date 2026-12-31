import { Authenticated, Refine } from "@refinedev/core";
import { RefineKbar, RefineKbarProvider } from "@refinedev/kbar";

import {
  AuthPage,
  ErrorComponent,
  ThemedLayout,
  useNotificationProvider,
} from "@refinedev/antd";
import "@refinedev/antd/dist/reset.css";

import routerProvider, {
  CatchAllNavigate,
  DocumentTitleHandler,
  NavigateToResource,
  UnsavedChangesNotifier,
} from "@refinedev/react-router";
import { liveProvider } from "@refinedev/supabase";
import { App as AntdApp, Spin } from "antd";
import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router";
import { GreenSidebar, Header } from "./components";
import { ColorModeContextProvider } from "./contexts/color-mode";
import authProvider from "./providers/auth";
import { dataProvider } from "./providers/data";
import { prefetchOverview } from "./providers/overview-data";
import { queryClient } from "./providers/query-client";
import { supabaseClient } from "./providers/supabase-client";
import { AcceptInvite } from "./pages/auth/accept-invite";
import { ForgotPassword } from "./pages/auth/forgot-password";
import { ResetPassword } from "./pages/auth/reset-password";

// Each page is its own chunk, so the first load only downloads the pages a user opens.
const OverviewPage = lazy(() =>
  import("./pages/workspace/overview").then((m) => ({
    default: m.OverviewPage,
  }))
);
const DailySyncPage = lazy(() =>
  import("./pages/workspace/daily-sync").then((m) => ({
    default: m.DailySyncPage,
  }))
);
const WeeklyPerformancePage = lazy(() =>
  import("./pages/workspace/weekly-performance").then((m) => ({
    default: m.WeeklyPerformancePage,
  }))
);
const RidersPage = lazy(() =>
  import("./pages/rider-operations/riders").then((m) => ({
    default: m.RidersPage,
  }))
);
const RiderShowPage = lazy(() =>
  import("./pages/rider-operations/riders/show").then((m) => ({
    default: m.RiderShowPage,
  }))
);
const DataFeedPage = lazy(() =>
  import("./pages/data/data-feed").then((m) => ({ default: m.DataFeedPage }))
);
const ReportsPage = lazy(() =>
  import("./pages/data/reports").then((m) => ({ default: m.ReportsPage }))
);
const SettingsPage = lazy(() =>
  import("./pages/data/settings").then((m) => ({ default: m.SettingsPage }))
);
const AdminsPage = lazy(() =>
  import("./pages/admins").then((m) => ({ default: m.AdminsPage }))
);

// Runs once after sign-in so the Overview data is already cached on first visit.
function PrefetchOverview() {
  useEffect(() => {
    void prefetchOverview(queryClient);
  }, []);
  return null;
}

function App() {
  return (
    <BrowserRouter>
      <RefineKbarProvider>
        <ColorModeContextProvider>
          <AntdApp>
            <Refine
              dataProvider={dataProvider}
              liveProvider={liveProvider(supabaseClient)}
              authProvider={authProvider}
              routerProvider={routerProvider}
              notificationProvider={useNotificationProvider}
              resources={[
                { name: "workspace", meta: { label: "Workspace" } },
                {
                  name: "overview",
                  list: "/",
                  meta: { label: "Overview", parent: "workspace" },
                },
                {
                  name: "daily-sync",
                  list: "/daily-sync",
                  meta: { label: "Daily sync", parent: "workspace" },
                },
                {
                  name: "weekly-performance",
                  list: "/weekly-performance",
                  meta: { label: "Weekly performance", parent: "workspace" },
                },
                {
                  name: "rider-operations",
                  meta: { label: "Rider operations" },
                },
                {
                  name: "riders",
                  list: "/riders",
                  meta: { label: "Riders", parent: "rider-operations" },
                },
                { name: "data", meta: { label: "Data" } },
                {
                  name: "data-feed",
                  list: "/data-feed",
                  meta: { label: "Data feed", parent: "data" },
                },
                {
                  name: "reports",
                  list: "/reports",
                  meta: { label: "Reports", parent: "data" },
                },
                {
                  name: "settings",
                  list: "/settings",
                  meta: { label: "Settings", parent: "data" },
                },
                {
                  name: "admins",
                  list: "/admins",
                  meta: { label: "Admins" },
                },
              ]}
              options={{
                syncWithLocation: true,
                warnWhenUnsavedChanges: true,
                projectId: "5cbjLg-TimkeQ-gok04Z",
                disableTelemetry: true,
                reactQuery: { clientConfig: queryClient },
              }}
            >
              <Routes>
                <Route
                  element={
                    <Authenticated
                      key="authenticated-inner"
                      fallback={<CatchAllNavigate to="/login" />}
                    >
                      <ThemedLayout
                        Header={Header}
                        Sider={() => <GreenSidebar />}
                      >
                        <PrefetchOverview />
                        <Suspense fallback={<Spin size="large" />}>
                          <Outlet />
                        </Suspense>
                      </ThemedLayout>
                    </Authenticated>
                  }
                >
                  <Route index element={<OverviewPage />} />
                  <Route path="/daily-sync" element={<DailySyncPage />} />
                  <Route
                    path="/weekly-performance"
                    element={<WeeklyPerformancePage />}
                  />
                  <Route path="/riders" element={<RidersPage />} />
                  <Route
                    path="/riders/:driverEmail"
                    element={<RiderShowPage />}
                  />
                  <Route path="/data-feed" element={<DataFeedPage />} />
                  <Route path="/reports" element={<ReportsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="/admins" element={<AdminsPage />} />
                  <Route path="*" element={<ErrorComponent />} />
                </Route>
                <Route path="/accept-invite" element={<AcceptInvite />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route
                  element={
                    <Authenticated
                      key="authenticated-outer"
                      fallback={<Outlet />}
                    >
                      <NavigateToResource />
                    </Authenticated>
                  }
                >
                  <Route
                    path="/login"
                    element={<AuthPage type="login" registerLink={false} />}
                  />
                  <Route
                    path="/register"
                    element={<Navigate to="/login" replace />}
                  />
                </Route>
              </Routes>

              <RefineKbar />
              <UnsavedChangesNotifier />
              <DocumentTitleHandler
                handler={({ autoGeneratedTitle }) =>
                  autoGeneratedTitle.replace(
                    /\s*\|\s*Refine$/i,
                    " | Performance Tracker"
                  )
                }
              />
            </Refine>
          </AntdApp>
        </ColorModeContextProvider>
      </RefineKbarProvider>
    </BrowserRouter>
  );
}

export default App;
