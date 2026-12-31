import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  LeftOutlined,
  PlusOutlined,
  RightOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import {
  Button,
  Select,
  Skeleton,
  Space,
  Table,
  Typography,
  message,
  theme,
} from "antd";
import { supabaseClient } from "../../../providers/supabase-client";
import {
  BarChart,
  DoughnutChart,
  LineChart,
  type ChartPoint,
} from "../../../components/charts";

const { Title, Text } = Typography;

const PAGE_SIZE = 500;
const MAX_TREND_WEEKS = 12;
const ACCENT = "#28785f";

type Week = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};

type PerformanceRecord = {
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

type PaymentRecord = {
  week_id: string;
  driver_email: string;
  weekly_payment: number | string | null;
  total_dept: number | string | null;
};

type IncidentRecord = {
  week_id: string;
  driver_email: string;
  incident_category: string;
};

type RiderRow = {
  driver_email: string;
  driver_name: string;
};

type WeekStats = {
  weekId: string;
  label: string;
  riders: number;
  trips: number;
  earnings: number;
  acceptance: number | null;
  completion: number | null;
  paid: number;
  debt: number;
  incidents: number;
};

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

const toNumber = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

// Rates may be stored as fractions (0.85) or percentages (85); normalise to percent.
const toPercent = (value: unknown) => {
  const n = toNumber(value);
  if (n === null) return null;
  return n <= 1 ? n * 100 : n;
};

const average = (values: Array<number | null>) => {
  const valid = values.filter((v): v is number => v !== null);
  return valid.length
    ? valid.reduce((sum, v) => sum + v, 0) / valid.length
    : null;
};

const percentChange = (current: number, previous: number | null) => {
  if (previous === null || previous === 0) return null;
  return ((current - previous) / previous) * 100;
};

const formatWeekRange = (week: Week) =>
  `${dateFmt.format(new Date(week.start_date))} – ${dateFmt.format(
    new Date(week.end_date)
  )}`;

const fetchRowsForWeeks = async <T,>(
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

const fetchWeekData = async (weekIds: string[]) => {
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

const buildWeekStats = (
  week: Week,
  records: PerformanceRecord[],
  payments: PaymentRecord[],
  incidents: IncidentRecord[]
): WeekStats => {
  const rows = records.filter((r) => r.week_id === week.id);
  const pays = payments.filter((p) => p.week_id === week.id);
  return {
    weekId: week.id,
    label: week.week_number,
    riders: rows.length,
    trips: rows.reduce((s, r) => s + (toNumber(r.trips_taken) ?? 0), 0),
    earnings: rows.reduce((s, r) => s + (toNumber(r.total_earnings) ?? 0), 0),
    acceptance: average(rows.map((r) => toPercent(r.acceptance_rate))),
    completion: average(rows.map((r) => toPercent(r.completion_rate))),
    paid: pays.reduce((s, p) => s + (toNumber(p.weekly_payment) ?? 0), 0),
    debt: pays.reduce((s, p) => s + (toNumber(p.total_dept) ?? 0), 0),
    incidents: incidents.filter((i) => i.week_id === week.id).length,
  };
};

const Sparkline = ({ values, color }: { values: number[]; color: string }) => {
  if (values.length < 2) return null;
  const width = 120;
  const height = 40;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
};

const ChangeBadge = ({ change }: { change: number | null }) => {
  if (change === null) {
    return <Text type="secondary">No previous week</Text>;
  }
  const up = change >= 0;
  return (
    <Text style={{ color: up ? "#389e0d" : "#cf1322", fontSize: 14 }}>
      {up ? <ArrowUpOutlined /> : <ArrowDownOutlined />}{" "}
      {Math.abs(change).toFixed(1)}% vs previous week
    </Text>
  );
};

const KpiCard = ({
  label,
  value,
  change,
  trend,
}: {
  label: string;
  value: string;
  change: number | null;
  trend: number[];
}) => {
  const { token } = theme.useToken();
  return (
    <div
      style={{
        background: token.colorBgContainer,
        border: `1px solid ${token.colorBorderSecondary}`,
        borderRadius: 12,
        padding: 20,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <Text type="secondary" style={{ fontSize: 15 }}>
        {label}
      </Text>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 12,
        }}
      >
        <Title level={3} style={{ margin: 0, fontWeight: 700 }}>
          {value}
        </Title>
        <Sparkline values={trend} color={ACCENT} />
      </div>
      <ChangeBadge change={change} />
    </div>
  );
};

const OverviewSkeleton = () => {
  const { token } = theme.useToken();
  const cardStyle = {
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: 12,
    padding: 20,
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <Skeleton
        active
        title={{ width: 280 }}
        paragraph={{ rows: 1, width: 360 }}
      />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
          gap: 16,
        }}
      >
        {[0, 1, 2, 3].map((i) => (
          <div key={i} style={cardStyle}>
            <Skeleton active title={false} paragraph={{ rows: 2 }} />
          </div>
        ))}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 16,
        }}
      >
        {[0, 1, 2].map((i) => (
          <div key={i} style={cardStyle}>
            <Skeleton active paragraph={{ rows: 6 }} />
          </div>
        ))}
      </div>
    </div>
  );
};

export const OverviewPage = () => {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [weeksLoaded, setWeeksLoaded] = useState(false);
  const [recordsLoaded, setRecordsLoaded] = useState(false);
  const [weekIndex, setWeekIndex] = useState(0);
  const [trendRange, setTrendRange] = useState(8);
  const [records, setRecords] = useState<PerformanceRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [riderNames, setRiderNames] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    const loadWeeks = async () => {
      const { data, error } = await supabaseClient
        .from("weeks")
        .select("id, week_number, start_date, end_date")
        .order("start_date", { ascending: false });
      if (error) {
        message.error(error.message);
        setRecordsLoaded(true);
        setWeeksLoaded(true);
        return;
      }
      setWeeks((data ?? []) as Week[]);
      setWeeksLoaded(true);
    };
    void loadWeeks();
  }, []);

  // weeks are sorted newest first; index 0 is the latest week.
  const trendWeeks = useMemo(
    () => weeks.slice(weekIndex, weekIndex + MAX_TREND_WEEKS),
    [weeks, weekIndex]
  );
  const selectedWeek = weeks[weekIndex];

  useEffect(() => {
    const loadRecords = async () => {
      if (!trendWeeks.length) {
        setRecords([]);
        setPayments([]);
        setIncidents([]);
        if (weeksLoaded) setRecordsLoaded(true);
        return;
      }
      try {
        const weekIds = trendWeeks.map((w) => w.id);
        const { performanceRows, paymentRows, incidentRows } =
          await fetchWeekData(weekIds);
        setRecords(performanceRows);
        setPayments(paymentRows);
        setIncidents(incidentRows);
        const emails = [
          ...new Set(
            performanceRows
              .filter((r) => r.week_id === trendWeeks[0].id)
              .map((r) => (r.driver_email ?? "").trim().toLowerCase())
              .filter(Boolean)
          ),
        ];
        setRiderNames(await fetchRiderNames(emails));
      } catch (error) {
        message.error((error as Error).message);
      } finally {
        setRecordsLoaded(true);
      }
    };
    void loadRecords();
  }, [trendWeeks, weeksLoaded]);

  // Stats per week, oldest first, so trends read left to right.
  const weekStats: WeekStats[] = useMemo(() => {
    const ordered = [...trendWeeks].reverse();
    return ordered.map((week) =>
      buildWeekStats(week, records, payments, incidents)
    );
  }, [trendWeeks, records, payments, incidents]);

  // Compare weeks: any selected weeks are fetched on their own, since they
  // may fall outside the 12-week trend window.
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareData, setCompareData] = useState<{
    records: PerformanceRecord[];
    payments: PaymentRecord[];
    incidents: IncidentRecord[];
  }>({ records: [], payments: [], incidents: [] });
  const [compareLoading, setCompareLoading] = useState(false);
  const compareSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (weeks.length) {
      setCompareIds((prev) =>
        prev.length ? prev : weeks.slice(0, 2).map((w) => w.id)
      );
    }
  }, [weeks]);

  useEffect(() => {
    if (!compareIds.length) {
      setCompareData({ records: [], payments: [], incidents: [] });
      return;
    }
    let cancelled = false;
    const loadCompare = async () => {
      setCompareLoading(true);
      try {
        const { performanceRows, paymentRows, incidentRows } =
          await fetchWeekData(compareIds);
        if (!cancelled) {
          setCompareData({
            records: performanceRows,
            payments: paymentRows,
            incidents: incidentRows,
          });
        }
      } catch (error) {
        message.error((error as Error).message);
      } finally {
        if (!cancelled) setCompareLoading(false);
      }
    };
    void loadCompare();
    return () => {
      cancelled = true;
    };
  }, [compareIds]);

  // Oldest first, matching the trend charts.
  const compareStats: WeekStats[] = useMemo(
    () =>
      [...weeks]
        .reverse()
        .filter((w) => compareIds.includes(w.id))
        .map((w) =>
          buildWeekStats(
            w,
            compareData.records,
            compareData.payments,
            compareData.incidents
          )
        ),
    [weeks, compareIds, compareData]
  );

  const visibleStats = weekStats.slice(-trendRange);
  const current = weekStats[weekStats.length - 1];
  const previous =
    weekStats.length > 1 ? weekStats[weekStats.length - 2] : null;
  const pieSlices: ChartPoint[] = useMemo(() => {
    const rows = records
      .filter((r) => r.week_id === current?.weekId)
      .map((r) => {
        const email = (r.driver_email ?? "").trim().toLowerCase();
        return {
          label: riderNames.get(email) ?? r.driver_email ?? "Unknown",
          value: toNumber(r.trips_taken) ?? 0,
        };
      })
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value);
    return rows.slice(0, 5);
  }, [records, riderNames, current?.weekId]);

  const incidentSlices: ChartPoint[] = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of incidents) {
      if (row.week_id !== current?.weekId) continue;
      const category = row.incident_category.trim() || "Uncategorised";
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    const sorted = [...counts.entries()]
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    const top = sorted.slice(0, 5);
    const others = sorted.slice(5).reduce((s, r) => s + r.value, 0);
    return others > 0 ? [...top, { label: "Others", value: others }] : top;
  }, [incidents, current?.weekId]);

  const trend = (pick: (s: WeekStats) => number) => weekStats.map(pick);

  if (!weeksLoaded || !recordsLoaded) return <OverviewSkeleton />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <Title level={2} style={{ margin: 0, fontWeight: 700 }}>
            Operations overview
          </Title>
          <Text type="secondary" style={{ fontSize: 16 }}>
            Weekly rider performance at a glance.
          </Text>
        </div>
        <Space wrap>
          <Button
            icon={<UploadOutlined />}
            onClick={() => navigate("/data-feed")}
          >
            Import data
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate("/riders")}
          >
            Add rider
          </Button>
        </Space>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            background: token.colorBgContainer,
            border: `1px solid ${token.colorBorderSecondary}`,
            borderRadius: 12,
            padding: "12px 16px",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <Text type="secondary" style={{ fontSize: 12, letterSpacing: 0.5 }}>
              SELECTED WEEK
            </Text>
            <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.3 }}>
              {selectedWeek
                ? `${selectedWeek.week_number} · ${formatWeekRange(
                    selectedWeek
                  )}`
                : "No weeks imported yet"}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              padding: 4,
              background: token.colorFillTertiary,
              borderRadius: 999,
              flexShrink: 0,
            }}
          >
            <Button
              type="text"
              shape="circle"
              icon={<LeftOutlined />}
              disabled={!selectedWeek || weekIndex >= weeks.length - 1}
              onClick={() => setWeekIndex((i) => i + 1)}
              aria-label="Previous week"
            />
            <Button
              type="text"
              shape="circle"
              icon={<RightOutlined />}
              disabled={weekIndex === 0}
              onClick={() => setWeekIndex((i) => i - 1)}
              aria-label="Next week"
            />
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            background: token.colorBgContainer,
            border: `1px solid ${token.colorBorderSecondary}`,
            borderRadius: 12,
            padding: "12px 16px",
          }}
        >
          <div>
            <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.3 }}>
              Compare weeks
            </div>
            <Text type="secondary">
              Performance across weeks, side by side.
            </Text>
          </div>
          <Button
            type="primary"
            onClick={() =>
              compareSectionRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              })
            }
          >
            View comparison
          </Button>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
          gap: 16,
        }}
      >
        <KpiCard
          label="Active riders"
          value={current ? current.riders.toLocaleString() : "—"}
          change={
            current && previous
              ? percentChange(current.riders, previous.riders)
              : null
          }
          trend={trend((s) => s.riders)}
        />
        <KpiCard
          label="Trips taken"
          value={current ? current.trips.toLocaleString() : "—"}
          change={
            current && previous
              ? percentChange(current.trips, previous.trips)
              : null
          }
          trend={trend((s) => s.trips)}
        />
        <KpiCard
          label="Acceptance rate"
          value={
            current && current.acceptance !== null
              ? `${current.acceptance.toFixed(1)}%`
              : "—"
          }
          change={
            current && previous && current.acceptance !== null
              ? percentChange(current.acceptance, previous.acceptance)
              : null
          }
          trend={trend((s) => s.acceptance ?? 0)}
        />
        <KpiCard
          label="Completion rate"
          value={
            current && current.completion !== null
              ? `${current.completion.toFixed(1)}%`
              : "—"
          }
          change={
            current &&
            previous &&
            current.completion !== null &&
            previous.completion !== null
              ? percentChange(current.completion, previous.completion)
              : null
          }
          trend={trend((s) => s.completion ?? 0)}
        />
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 16,
        }}
      >
        <div
          style={{
            background: token.colorBgContainer,
            border: `1px solid ${token.colorBorderSecondary}`,
            borderRadius: 12,
            padding: 20,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
              marginBottom: 16,
            }}
          >
            <Title level={4} style={{ margin: 0, fontWeight: 700 }}>
              Weekly trips
            </Title>
            <Select
              value={trendRange}
              onChange={setTrendRange}
              style={{ width: 140 }}
              options={[
                { value: 4, label: "Last 4 weeks" },
                { value: 8, label: "Last 8 weeks" },
                { value: 12, label: "Last 12 weeks" },
              ]}
            />
          </div>
          {visibleStats.length ? (
            <LineChart
              points={visibleStats.map((s) => ({
                label: s.label,
                value: s.trips,
              }))}
            />
          ) : (
            <Text type="secondary">No trip data yet.</Text>
          )}
        </div>

        <div
          style={{
            background: token.colorBgContainer,
            border: `1px solid ${token.colorBorderSecondary}`,
            borderRadius: 12,
            padding: 20,
          }}
        >
          <Title level={4} style={{ marginTop: 0, fontWeight: 700 }}>
            Highest performers
          </Title>
          <Text type="secondary">
            Highest performers for {current?.label ?? "the selected week"}.
          </Text>
          <div style={{ marginTop: 16 }}>
            {pieSlices.length ? (
              <DoughnutChart slices={pieSlices} />
            ) : (
              <Text type="secondary">No trip data yet.</Text>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Title level={3} style={{ margin: 0, fontWeight: 700 }}>
          Payments
        </Title>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: 16,
          }}
        >
          <div
            style={{
              background: token.colorBgContainer,
              border: `1px solid ${token.colorBorderSecondary}`,
              borderRadius: 12,
              padding: 20,
            }}
          >
            <Title level={4} style={{ marginTop: 0, fontWeight: 700 }}>
              Weekly payments
            </Title>
            <Text type="secondary">Total paid out per week.</Text>
            <div style={{ marginTop: 16 }}>
              {visibleStats.length ? (
                <BarChart
                  ariaLabel="Weekly payments bar chart"
                  format={(v) => currency.format(v)}
                  points={visibleStats.map((s) => ({
                    label: s.label,
                    value: s.paid,
                  }))}
                />
              ) : (
                <Text type="secondary">No payment data yet.</Text>
              )}
            </div>
          </div>

          <div
            style={{
              background: token.colorBgContainer,
              border: `1px solid ${token.colorBorderSecondary}`,
              borderRadius: 12,
              padding: 20,
            }}
          >
            <Title level={4} style={{ marginTop: 0, fontWeight: 700 }}>
              Outstanding department debt
            </Title>
            <Text type="secondary">Total department balance per week.</Text>
            <div style={{ marginTop: 16 }}>
              {visibleStats.length ? (
                <LineChart
                  ariaLabel="Outstanding department debt line chart"
                  format={(v) => currency.format(v)}
                  points={visibleStats.map((s) => ({
                    label: s.label,
                    value: s.debt,
                  }))}
                />
              ) : (
                <Text type="secondary">No payment data yet.</Text>
              )}
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Title level={3} style={{ margin: 0, fontWeight: 700 }}>
          Incidents
        </Title>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: 16,
          }}
        >
          <div
            style={{
              background: token.colorBgContainer,
              border: `1px solid ${token.colorBorderSecondary}`,
              borderRadius: 12,
              padding: 20,
            }}
          >
            <Title level={4} style={{ marginTop: 0, fontWeight: 700 }}>
              Incidents per week
            </Title>
            <Text type="secondary">Number of logged incidents per week.</Text>
            <div style={{ marginTop: 16 }}>
              {visibleStats.length ? (
                <LineChart
                  ariaLabel="Incidents per week line chart"
                  points={visibleStats.map((s) => ({
                    label: s.label,
                    value: s.incidents,
                  }))}
                />
              ) : (
                <Text type="secondary">No incident data yet.</Text>
              )}
            </div>
          </div>

          <div
            style={{
              background: token.colorBgContainer,
              border: `1px solid ${token.colorBorderSecondary}`,
              borderRadius: 12,
              padding: 20,
            }}
          >
            <Title level={4} style={{ marginTop: 0, fontWeight: 700 }}>
              Incidents by category
            </Title>
            <Text type="secondary">
              Incident categories for {current?.label ?? "the selected week"}.
            </Text>
            <div style={{ marginTop: 16 }}>
              {incidentSlices.length ? (
                <BarChart
                  ariaLabel="Incidents by category bar chart"
                  points={incidentSlices}
                />
              ) : (
                <Text type="secondary">No incidents for this week.</Text>
              )}
            </div>
          </div>
        </div>
      </div>

      <div
        ref={compareSectionRef}
        style={{
          background: token.colorBgContainer,
          border: `1px solid ${token.colorBorderSecondary}`,
          borderRadius: 12,
          padding: 20,
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <Title
              level={4}
              style={{ marginTop: 0, marginBottom: 4, fontWeight: 700 }}
            >
              Compare weeks
            </Title>
            <Text type="secondary">
              Select weeks to see performance across them side by side.
            </Text>
          </div>
          <Select
            mode="multiple"
            allowClear
            placeholder="Select weeks"
            value={compareIds}
            onChange={setCompareIds}
            maxTagCount="responsive"
            style={{ minWidth: 280, maxWidth: 520, flex: 1 }}
            options={weeks.map((w) => ({
              value: w.id,
              label: `${w.week_number} · ${formatWeekRange(w)}`,
            }))}
          />
        </div>

        <Table<WeekStats>
          size="small"
          rowKey="weekId"
          loading={compareLoading}
          dataSource={compareStats}
          pagination={false}
          scroll={{ x: "max-content" }}
          locale={{ emptyText: "Select one or more weeks to compare." }}
          columns={[
            { title: "Week", dataIndex: "label", fixed: "left" },
            { title: "Riders", dataIndex: "riders", align: "right" },
            { title: "Trips", dataIndex: "trips", align: "right" },
            {
              title: "Earnings",
              dataIndex: "earnings",
              align: "right",
              render: (v: number) => currency.format(v),
            },
            {
              title: "Acceptance",
              dataIndex: "acceptance",
              align: "right",
              render: (v: number | null) =>
                v === null ? "—" : `${v.toFixed(1)}%`,
            },
            {
              title: "Completion",
              dataIndex: "completion",
              align: "right",
              render: (v: number | null) =>
                v === null ? "—" : `${v.toFixed(1)}%`,
            },
            {
              title: "Paid",
              dataIndex: "paid",
              align: "right",
              render: (v: number) => currency.format(v),
            },
            {
              title: "Debt",
              dataIndex: "debt",
              align: "right",
              render: (v: number) => currency.format(v),
            },
            { title: "Incidents", dataIndex: "incidents", align: "right" },
          ]}
        />
      </div>
    </div>
  );
};
