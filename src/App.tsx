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
import { PerformancePage } from "./pages/performance";
import { DriverQualityPage } from "./pages/driver-quality";
import { PaymentPage } from "./pages/payment";
import { IncidencePage } from "./pages/incidence";
import { ReportsPage } from "./pages/reports";
import { RidersPage } from "./pages/riders";
import { RiderShowPage } from "./pages/riders/show";
import { WeeksPage } from "./pages/weeks";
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
                {
                  name: "riders",
                  list: "/riders",
                  meta: { label: "Riders" },
                },
                { name: "weeks", list: "/weeks", meta: { label: "Weeks" } },
                {
                  name: "payments",
                  list: "/payments",
                  meta: { label: "Payment" },
                },
                {
                  name: "incidence",
                  list: "/incidence",
                  meta: { label: "Incidence" },
                },
                {
                  name: "performance",
                  list: "/performance",
                  meta: { label: "Performance" },
                },
                {
                  name: "driver-quality",
                  list: "/driver-quality",
                  meta: { label: "Driver quality" },
                },
                {
                  name: "reports",
                  list: "/",
                  meta: { label: "Dashboard" },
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
                  <Route index element={<ReportsPage />} />
                  <Route path="/riders" element={<RidersPage />} />
                  <Route path="/riders/show/:id" element={<RiderShowPage />} />
                  <Route path="/weeks" element={<WeeksPage />} />
                  <Route path="/payments" element={<PaymentPage />} />
                  <Route path="/incidence" element={<IncidencePage />} />
                  <Route path="/performance" element={<PerformancePage />} />
                  <Route
                    path="/driver-quality"
                    element={<DriverQualityPage />}
                  />
                  <Route path="/reports" element={<ReportsPage />} />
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
