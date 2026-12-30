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
import { App as AntdApp } from "antd";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router";
import { GreenSidebar, Header } from "./components";
import { ColorModeContextProvider } from "./contexts/color-mode";
import { OverviewPage } from "./pages/workspace/overview";
import { DailySyncPage } from "./pages/workspace/daily-sync";
import { WeeklyPerformancePage } from "./pages/workspace/weekly-performance";
import { RidersPage } from "./pages/rider-operations/riders";
import { DataFeedPage } from "./pages/data/data-feed";
import { ReportsPage } from "./pages/data/reports";
import { SettingsPage } from "./pages/data/settings";
import authProvider from "./providers/auth";
import { dataProvider } from "./providers/data";
import { supabaseClient } from "./providers/supabase-client";
import { AdminsPage } from "./pages/admins";
import { AcceptInvite } from "./pages/auth/accept-invite";
import { ForgotPassword } from "./pages/auth/forgot-password";
import { ResetPassword } from "./pages/auth/reset-password";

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
                        <Outlet />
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
                    " | Performance Tracker",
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
