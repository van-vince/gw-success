import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { Button, Card, Empty, Select, Space, Table, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { supabaseClient } from "../../../providers/supabase-client";
import { formatGhs } from "../../workspace/week-picker";
import {
  BarChart,
  DoughnutChart,
  LineChart,
  type ChartPoint,
} from "../../../components/charts";

const { Title, Text, Paragraph } = Typography;

type Week = { id: string; week_number: string; start_date: string };

type RiderProfile = {
  driver_name: string;
  driver_email: string;
  mobile: string | null;
};

type PerformanceRow = {
  week_id: string;
  trips_taken: number | string | null;
  acceptance_rate: number | string | null;
  completion_rate: number | string | null;
  cancellation_rate: number | string | null;
  total_earnings: number | string | null;
  hours_online: number | string | null;
};

type PaymentRow = {
  id: string;
  week_id: string;
  weekly_dept: number | string | null;
  total_dept: number | string | null;
  weekly_payment: number | string | null;
};

type IncidentRow = {
  id: string;
  week_id: string;
  incident_category: string;
  detail_account: string | null;
};

const formatNumber = (value: number) => value.toLocaleString("en-US");

const toNumber = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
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

const sum = (values: Array<number | null>) =>
  values.reduce<number>((total, v) => total + (v ?? 0), 0);

const formatPercent = (value: number | null) =>
  value === null ? "—" : `${value.toFixed(1)}%`;

const EMPTY_WEEKS: Week[] = [];
const EMPTY_PERFORMANCE: PerformanceRow[] = [];
const EMPTY_PAYMENTS: PaymentRow[] = [];
const EMPTY_INCIDENTS: IncidentRow[] = [];

type RiderData = {
  profile: RiderProfile;
  weeks: Week[];
  performance: PerformanceRow[];
  payments: PaymentRow[];
  incidents: IncidentRow[];
  defaultWeekIds: string[];
};

const fetchRiderData = async (driverEmail: string): Promise<RiderData> => {
  const [riderRes, weeksRes, perfRes, payRes, incRes] = await Promise.all([
    supabaseClient
      .from("riders")
      .select("driver_name, driver_email, mobile")
      .eq("driver_email", driverEmail)
      .maybeSingle(),
    supabaseClient
      .from("weeks")
      .select("id, week_number, start_date")
      .order("start_date", { ascending: true }),
    supabaseClient
      .from("performance_records")
      .select(
        "week_id, trips_taken, acceptance_rate, completion_rate, cancellation_rate, total_earnings, hours_online"
      )
      .eq("driver_email", driverEmail),
    supabaseClient
      .from("payment_records")
      .select("id, week_id, weekly_dept, total_dept, weekly_payment")
      .eq("driver_email", driverEmail),
    supabaseClient
      .from("incident_records")
      .select("id, week_id, incident_category, detail_account")
      .eq("driver_email", driverEmail),
  ]);
  for (const res of [riderRes, weeksRes, perfRes, payRes, incRes]) {
    if (res.error) throw res.error;
  }

  const perfRows = (perfRes.data ?? []) as PerformanceRow[];
  const payRows = (payRes.data ?? []) as PaymentRow[];
  const incRows = (incRes.data ?? []) as IncidentRow[];
  const riderWeekIds = new Set([
    ...perfRows.map((r) => r.week_id),
    ...payRows.map((r) => r.week_id),
    ...incRows.map((r) => r.week_id),
  ]);
  const allWeeks = (weeksRes.data ?? []) as Week[];

  return {
    profile: (riderRes.data as RiderProfile | null) ?? {
      driver_name: driverEmail,
      driver_email: driverEmail,
      mobile: null,
    },
    weeks: allWeeks,
    performance: perfRows,
    payments: payRows,
    incidents: incRows,
    // Default to every week the rider has data for.
    defaultWeekIds: allWeeks
      .filter((w) => riderWeekIds.has(w.id))
      .map((w) => w.id),
  };
};

export const RiderShowPage = () => {
  const { driverEmail = "" } = useParams();
  const navigate = useNavigate();

  const riderQuery = useQuery({
    queryKey: ["rider", driverEmail],
    queryFn: () => fetchRiderData(driverEmail),
    enabled: Boolean(driverEmail),
  });
  const profile = riderQuery.data?.profile ?? null;
  const weeks = riderQuery.data?.weeks ?? EMPTY_WEEKS;
  const performance = riderQuery.data?.performance ?? EMPTY_PERFORMANCE;
  const payments = riderQuery.data?.payments ?? EMPTY_PAYMENTS;
  const incidents = riderQuery.data?.incidents ?? EMPTY_INCIDENTS;
  const loading = riderQuery.isPending && Boolean(driverEmail);
  const error = riderQuery.error ? riderQuery.error.message : null;

  // Explicit week picks; null means "use the default" (every week with data).
  const [weekSelection, setWeekSelection] = useState<string[] | null>(null);
  const defaultWeekIds = riderQuery.data?.defaultWeekIds;
  const selectedWeekIds = useMemo(
    () => weekSelection ?? defaultWeekIds ?? [],
    [weekSelection, defaultWeekIds]
  );

  useEffect(() => {
    setWeekSelection(null);
  }, [driverEmail]);

  const weekOrder = useMemo(
    () => new Map(weeks.map((w, index) => [w.id, index])),
    [weeks]
  );
  const weekById = useMemo(() => new Map(weeks.map((w) => [w.id, w])), [weeks]);

  const selectedSet = useMemo(
    () => new Set(selectedWeekIds),
    [selectedWeekIds]
  );
  const selectedWeeks = useMemo(
    () => weeks.filter((w) => selectedSet.has(w.id)),
    [weeks, selectedSet]
  );

  const selectedPerformance = useMemo(
    () =>
      performance
        .filter((r) => selectedSet.has(r.week_id))
        .sort(
          (a, b) =>
            (weekOrder.get(a.week_id) ?? 0) - (weekOrder.get(b.week_id) ?? 0)
        ),
    [performance, selectedSet, weekOrder]
  );
  const selectedPayments = useMemo(
    () =>
      payments
        .filter((r) => selectedSet.has(r.week_id))
        .sort(
          (a, b) =>
            (weekOrder.get(a.week_id) ?? 0) - (weekOrder.get(b.week_id) ?? 0)
        ),
    [payments, selectedSet, weekOrder]
  );
  const selectedIncidents = useMemo(
    () => incidents.filter((r) => selectedSet.has(r.week_id)),
    [incidents, selectedSet]
  );

  const totals = useMemo(() => {
    const latestPayment = selectedPayments[selectedPayments.length - 1];
    return {
      trips: sum(selectedPerformance.map((r) => toNumber(r.trips_taken))),
      earnings: sum(selectedPerformance.map((r) => toNumber(r.total_earnings))),
      hoursOnline: sum(
        selectedPerformance.map((r) => toNumber(r.hours_online))
      ),
      acceptance: average(
        selectedPerformance.map((r) => toPercent(r.acceptance_rate))
      ),
      completion: average(
        selectedPerformance.map((r) => toPercent(r.completion_rate))
      ),
      paid: sum(selectedPayments.map((r) => toNumber(r.weekly_payment))),
      currentDebt: latestPayment ? toNumber(latestPayment.total_dept) : null,
      incidents: selectedIncidents.length,
    };
  }, [selectedPerformance, selectedPayments, selectedIncidents]);

  // One point per selected week, in calendar order.
  const perWeek = useMemo(
    () =>
      selectedWeeks.map((week) => {
        const perf = selectedPerformance.find((r) => r.week_id === week.id);
        const pays = selectedPayments.filter((r) => r.week_id === week.id);
        return {
          label: week.week_number,
          trips: toNumber(perf?.trips_taken) ?? 0,
          earnings: toNumber(perf?.total_earnings) ?? 0,
          acceptance: toPercent(perf?.acceptance_rate) ?? 0,
          paid: sum(pays.map((r) => toNumber(r.weekly_payment))),
        };
      }),
    [selectedWeeks, selectedPerformance, selectedPayments]
  );

  const tripsPoints: ChartPoint[] = perWeek.map((w) => ({
    label: w.label,
    value: w.trips,
  }));
  const earningsPoints: ChartPoint[] = perWeek.map((w) => ({
    label: w.label,
    value: w.earnings,
  }));
  const acceptancePoints: ChartPoint[] = perWeek.map((w) => ({
    label: w.label,
    value: w.acceptance,
  }));
  const paymentPoints: ChartPoint[] = perWeek.map((w) => ({
    label: w.label,
    value: w.paid,
  }));

  const incidentSlices: ChartPoint[] = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of selectedIncidents) {
      counts.set(
        row.incident_category,
        (counts.get(row.incident_category) ?? 0) + 1
      );
    }
    return Array.from(counts, ([label, value]) => ({ label, value })).sort(
      (a, b) => b.value - a.value
    );
  }, [selectedIncidents]);

  const weekOptions = weeks.map((week) => ({
    label: week.week_number,
    value: week.id,
  }));

  const paymentColumns: TableColumnsType<PaymentRow> = [
    {
      title: "Week",
      key: "week",
      render: (_, row) => weekById.get(row.week_id)?.week_number ?? "—",
    },
    {
      title: "Weekly payment",
      dataIndex: "weekly_payment",
      key: "weekly_payment",
      align: "right",
      render: (value) => formatGhs(toNumber(value) ?? 0),
    },
    {
      title: "Weekly debt",
      dataIndex: "weekly_dept",
      key: "weekly_dept",
      align: "right",
      render: (value) => formatGhs(toNumber(value) ?? 0),
    },
    {
      title: "Total debt",
      dataIndex: "total_dept",
      key: "total_dept",
      align: "right",
      render: (value) => formatGhs(toNumber(value) ?? 0),
    },
  ];

  const incidentColumns: TableColumnsType<IncidentRow> = [
    {
      title: "Week",
      key: "week",
      render: (_, row) => weekById.get(row.week_id)?.week_number ?? "—",
    },
    {
      title: "Category",
      dataIndex: "incident_category",
      key: "incident_category",
    },
    {
      title: "Account",
      dataIndex: "detail_account",
      key: "detail_account",
      render: (value: string | null) => value || "—",
    },
  ];

  const stats = [
    { label: "Trips", value: formatNumber(totals.trips) },
    { label: "Earnings", value: formatGhs(totals.earnings) },
    { label: "Avg. acceptance", value: formatPercent(totals.acceptance) },
    { label: "Avg. completion", value: formatPercent(totals.completion) },
    {
      label: "Hours online",
      value: formatNumber(Math.round(totals.hoursOnline)),
    },
    { label: "Paid", value: formatGhs(totals.paid) },
    {
      label: "Current debt",
      value: totals.currentDebt === null ? "—" : formatGhs(totals.currentDebt),
    },
    { label: "Incidents", value: formatNumber(totals.incidents) },
  ];

  const chartCardStyle = { height: "100%" } as const;
  const chartGrid = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))",
    gap: 16,
  } as const;

  return (
    <Space
      direction="vertical"
      size={20}
      style={{ display: "flex", padding: 24 }}
    >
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
          <Title level={2} style={{ marginBottom: 4, fontWeight: 700 }}>
            {profile?.driver_name ?? "Rider"}
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            {profile?.driver_email ?? driverEmail}
            {profile?.mobile ? ` · ${profile.mobile}` : ""}
          </Paragraph>
        </div>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}>
          Back
        </Button>
      </div>

      {error && (
        <Card>
          <Text type="danger">{error}</Text>
        </Card>
      )}

      <Card title="Weeks" loading={loading}>
        <Space
          wrap
          style={{ display: "flex", justifyContent: "space-between" }}
        >
          <Select
            mode="multiple"
            allowClear
            style={{ minWidth: 360 }}
            placeholder="Select weeks"
            value={selectedWeekIds}
            onChange={setWeekSelection}
            options={weekOptions}
            maxTagCount="responsive"
          />
          <Button onClick={() => setWeekSelection(weeks.map((w) => w.id))}>
            All weeks
          </Button>
        </Space>
        <div style={{ marginTop: 12 }}>
          <Text type="secondary">
            Totals below cover {selectedWeeks.length} of {weeks.length} weeks.
          </Text>
        </div>
      </Card>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 16,
        }}
      >
        {stats.map((stat) => (
          <Card key={stat.label} size="small">
            <Text type="secondary">{stat.label}</Text>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{stat.value}</div>
          </Card>
        ))}
      </div>

      <div style={chartGrid}>
        <Card title="Trips per week" style={chartCardStyle}>
          {perWeek.length ? (
            <LineChart points={tripsPoints} ariaLabel="Trips per week" />
          ) : (
            <Empty description="No weeks selected" />
          )}
        </Card>
        <Card title="Earnings per week" style={chartCardStyle}>
          {perWeek.length ? (
            <BarChart
              points={earningsPoints}
              ariaLabel="Earnings per week"
              format={(v) => formatNumber(Math.round(v))}
            />
          ) : (
            <Empty description="No weeks selected" />
          )}
        </Card>
        <Card title="Acceptance rate" style={chartCardStyle}>
          {perWeek.length ? (
            <LineChart
              points={acceptancePoints}
              ariaLabel="Acceptance rate per week"
              format={(v) => `${v.toFixed(1)}%`}
            />
          ) : (
            <Empty description="No weeks selected" />
          )}
        </Card>
        <Card title="Payments per week" style={chartCardStyle}>
          {perWeek.length ? (
            <BarChart
              points={paymentPoints}
              ariaLabel="Payments per week"
              format={(v) => formatNumber(Math.round(v))}
            />
          ) : (
            <Empty description="No weeks selected" />
          )}
        </Card>
        <Card title="Incidents by category" style={chartCardStyle}>
          {incidentSlices.length ? (
            <DoughnutChart slices={incidentSlices} unit="incidents" />
          ) : (
            <Empty description="No incidents in selected weeks" />
          )}
        </Card>
      </div>

      <Card title="Payments">
        <Table<PaymentRow>
          rowKey="id"
          columns={paymentColumns}
          dataSource={selectedPayments}
          loading={loading}
          locale={{ emptyText: "No payments in selected weeks." }}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: "max-content" }}
        />
      </Card>

      <Card title="Issues">
        <Table<IncidentRow>
          rowKey="id"
          columns={incidentColumns}
          dataSource={selectedIncidents}
          loading={loading}
          locale={{ emptyText: "No incidents in selected weeks." }}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: "max-content" }}
        />
      </Card>
    </Space>
  );
};
