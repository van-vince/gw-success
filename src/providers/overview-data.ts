import type { QueryClient } from "@tanstack/react-query";
import { fetchWeeks, type WeekRow } from "./queries";
import { supabaseClient } from "./supabase-client";

export const PAGE_SIZE = 500;
export const MAX_TREND_WEEKS = 12;

export type PerformanceRecord = {
  id: string;
  week_id: string;
  driver_email: string | null;
  total_earnings: number | string | null;
  earnings_per_hr: number | string | null;
  trips_taken: number | string | null;
  acceptance_rate: number | string | null;
  completion_rate: number | string | null;
  cancellation_rate: number | string | null;
};

export type PaymentRecord = {
  week_id: string;
  driver_email: string;
  weekly_payment: number | string | null;
  total_dept: number | string | null;
};

export type IncidentRecord = {
  week_id: string;
  driver_email: string;
  incident_category: string;
};

type RiderRow = {
  driver_email: string;
  driver_name: string;
};

export const overviewTrendKey = (trendWeeks: WeekRow[]) =>
  trendWeeks.map((w) => w.id).join(",");

const fetchRowsForWeeks = async <T>(
  table: string,
  select: string,
  weekIds: string[]
) => {
  const rows: T[] = [];
  if (!weekIds.length) return rows;
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabaseClient
      .from(table)
      .select(select)
      .in("week_id", weekIds)
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
};

const fetchRiderNames = async (emails: string[]) => {
  const names = new Map<string, string>();
  for (let offset = 0; offset < emails.length; offset += PAGE_SIZE) {
    const batch = emails.slice(offset, offset + PAGE_SIZE);
    const { data, error } = await supabaseClient
      .from("riders")
      .select("driver_email, driver_name")
      .in("driver_email", batch);
    if (error) throw error;
    for (const rider of (data ?? []) as RiderRow[]) {
      names.set(rider.driver_email.toLowerCase(), rider.driver_name);
    }
  }
  return names;
};

export const fetchWeekData = async (weekIds: string[]) => {
  const [performanceRows, paymentRows, incidentRows] = await Promise.all([
    fetchRowsForWeeks<PerformanceRecord>(
      "performance_records",
      "id, week_id, driver_email, total_earnings, earnings_per_hr, trips_taken, acceptance_rate, completion_rate, cancellation_rate",
      weekIds
    ),
    fetchRowsForWeeks<PaymentRecord>(
      "payment_records",
      "id, week_id, driver_email, weekly_payment, total_dept",
      weekIds
    ),
    fetchRowsForWeeks<IncidentRecord>(
      "incident_records",
      "id, week_id, driver_email, incident_category",
      weekIds
    ),
  ]);
  return { performanceRows, paymentRows, incidentRows };
};

// Loads one 12-week window and its rider names as a single cache entry.
export const loadTrendData = async (trendWeeks: WeekRow[]) => {
  const { performanceRows, paymentRows, incidentRows } = await fetchWeekData(
    trendWeeks.map((w) => w.id)
  );
  const emails = [
    ...new Set(
      performanceRows
        .filter((r) => r.week_id === trendWeeks[0].id)
        .map((r) => (r.driver_email ?? "").trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
  const riderNames = await fetchRiderNames(emails);
  return {
    records: performanceRows,
    payments: paymentRows,
    incidents: incidentRows,
    riderNames,
  };
};

// Warms the cache for the default Overview view so the first visit renders
// without a skeleton. Errors are swallowed; the page refetches on demand.
export const prefetchOverview = async (queryClient: QueryClient) => {
  try {
    const weeks = await queryClient.fetchQuery({
      queryKey: ["weeks"],
      queryFn: fetchWeeks,
    });
    const trendWeeks = weeks.slice(0, MAX_TREND_WEEKS);
    if (!trendWeeks.length) return;
    await queryClient.prefetchQuery({
      queryKey: ["overview-trend", overviewTrendKey(trendWeeks)],
      queryFn: () => loadTrendData(trendWeeks),
    });
  } catch {
    // Ignored on purpose: the Overview page shows errors when it loads.
  }
};
