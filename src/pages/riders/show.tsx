import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Empty,
  Select,
  Space,
  Spin,
  Typography,
  message,
} from "antd";
import { useNavigate, useParams } from "react-router";
import { supabaseClient } from "../../providers/supabase-client";

const { Title, Text } = Typography;

type Rider = {
  id: string;
  driver_uuid: string | null;
  driver_name: string;
  mobile: string;
  driver_email: string;
};
type WeekRecord = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};
type NumericRow = Record<string, unknown> & { week_id: string };
type ChartValue = {
  week: string;
  value: number;
  format?: "currency" | "percent";
};

const metricFormat = (value: number, format?: ChartValue["format"]) => {
  if (format === "currency") {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: "USD",
    }).format(value);
  }
  if (format === "percent") return `${value.toFixed(1)}%`;
  return new Intl.NumberFormat().format(value);
};

const MetricChart = ({
  title,
  values,
}: {
  title: string;
  values: ChartValue[];
}) => {
  const max = Math.max(0, ...values.map(({ value }) => Math.abs(value)));
  return (
    <Card size="small" title={title}>
      {values.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="Select weeks to view"
        />
      ) : (
        <Space direction="vertical" size={12} style={{ display: "flex" }}>
          {values.map(({ week, value, format }) => (
            <div key={week}>
              <Space style={{ width: "100%", justifyContent: "space-between" }}>
                <Text>{week}</Text>
                <Text strong>{metricFormat(value, format)}</Text>
              </Space>
              <div
                style={{
                  height: 10,
                  borderRadius: 8,
                  background: "#f0f0f0",
                  overflow: "hidden",
                  marginTop: 5,
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${
                      max
                        ? Math.max(value ? 2 : 0, (Math.abs(value) / max) * 100)
                        : 0
                    }%`,
                    background: "#238636",
                    borderRadius: 8,
                    transition: "width 250ms",
                  }}
                />
              </div>
            </div>
          ))}
        </Space>
      )}
    </Card>
  );
};

const groupRows = (rows: NumericRow[], weeks: WeekRecord[]) => {
  const sortedWeeks = [...weeks].sort((a, b) =>
    a.start_date.localeCompare(b.start_date),
  );
  const label =
    sortedWeeks.length === 1
      ? sortedWeeks[0].week_number
      : `${sortedWeeks[0]?.week_number ?? "Selected range"} – ${
          sortedWeeks.at(-1)?.week_number ?? ""
        }`;
  return [{ week: label, rows }];
};

const sumField = (rows: NumericRow[], field: string) =>
  rows.reduce(
    (total, row) =>
      total + (typeof row[field] === "number" ? Number(row[field]) : 0),
    0,
  );
const averageField = (rows: NumericRow[], field: string) => {
  const values = rows
    .map((row) => row[field])
    .filter((value): value is number => typeof value === "number");
  return values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : 0;
};

export const RiderShowPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [notify, contextHolder] = message.useMessage();
  const [rider, setRider] = useState<Rider>();
  const [weeks, setWeeks] = useState<WeekRecord[]>([]);
  const [selectedWeekIds, setSelectedWeekIds] = useState<string[]>([]);
  const [performanceRows, setPerformanceRows] = useState<NumericRow[]>([]);
  const [paymentRows, setPaymentRows] = useState<NumericRow[]>([]);
  const [incidenceRows, setIncidenceRows] = useState<NumericRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [chartLoading, setChartLoading] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    const loadRider = async () => {
      if (!id) {
        setError("Rider ID is missing.");
        setLoading(false);
        return;
      }
      const [riderResult, weeksResult] = await Promise.all([
        supabaseClient
          .from("riders")
          .select("id, driver_uuid, driver_name, mobile, driver_email")
          .eq("id", id)
          .maybeSingle(),
        supabaseClient
          .from("weeks")
          .select("id, week_number, start_date, end_date")
          .order("start_date", { ascending: false }),
      ]);
      if (cancelled) return;
      if (riderResult.error) setError(riderResult.error.message);
      else if (!riderResult.data) setError("Rider not found.");
      else setRider(riderResult.data as Rider);
      if (weeksResult.error)
        notify.error({
          content: `Unable to load weeks: ${weeksResult.error.message}`,
        });
      else setWeeks((weeksResult.data ?? []) as WeekRecord[]);
      setLoading(false);
    };
    void loadRider();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    const loadMetrics = async () => {
      if (!rider || selectedWeekIds.length === 0) {
        setPerformanceRows([]);
        setPaymentRows([]);
        setIncidenceRows([]);
        return;
      }
      setChartLoading(true);
      try {
        const [
          performanceResult,
          paymentEmailResult,
          paymentUuidResult,
          incidenceEmailResult,
          incidenceUuidResult,
        ] = await Promise.all([
          supabaseClient
            .from("performance_records")
            .select(
              "week_id, total_earnings, earnings_per_hr, trips_taken, acceptance_rate, cancellation_rate",
            )
            .eq("driver_email", rider.driver_email)
            .in("week_id", selectedWeekIds),
          supabaseClient
            .from("payment_records")
            .select("id, week_id, total_weekly_payment, payment_made")
            .eq("email", rider.driver_email)
            .in("week_id", selectedWeekIds),
          rider.driver_uuid
            ? supabaseClient
                .from("payment_records")
                .select("id, week_id, total_weekly_payment, payment_made")
                .eq("driver_uuid", rider.driver_uuid)
                .in("week_id", selectedWeekIds)
            : Promise.resolve({ data: [], error: null }),
          supabaseClient
            .from("incidence_records")
            .select("id, week_id, number_of_incidences, type_of_incidence")
            .eq("email", rider.driver_email)
            .in("week_id", selectedWeekIds),
          rider.driver_uuid
            ? supabaseClient
                .from("incidence_records")
                .select("id, week_id, number_of_incidences, type_of_incidence")
                .eq("driver_uuid", rider.driver_uuid)
                .in("week_id", selectedWeekIds)
            : Promise.resolve({ data: [], error: null }),
        ]);
        const results = [
          performanceResult,
          paymentEmailResult,
          paymentUuidResult,
          incidenceEmailResult,
          incidenceUuidResult,
        ];
        const failed = results.find((result) => result.error);
        if (failed?.error) throw failed.error;
        const uniqueRows = (first: NumericRow[], second: NumericRow[]) => {
          const byId = new Map<string, NumericRow>();
          [...first, ...second].forEach((row) => byId.set(String(row.id), row));
          return [...byId.values()];
        };
        if (!cancelled) {
          setPerformanceRows((performanceResult.data ?? []) as NumericRow[]);
          setPaymentRows(
            uniqueRows(
              (paymentEmailResult.data ?? []) as NumericRow[],
              (paymentUuidResult.data ?? []) as NumericRow[],
            ),
          );
          setIncidenceRows(
            uniqueRows(
              (incidenceEmailResult.data ?? []) as NumericRow[],
              (incidenceUuidResult.data ?? []) as NumericRow[],
            ),
          );
        }
      } catch (loadError) {
        if (!cancelled)
          notify.error({
            content: `Unable to load rider metrics: ${
              loadError instanceof Error ? loadError.message : "Unknown error."
            }`,
          });
      } finally {
        if (!cancelled) setChartLoading(false);
      }
    };
    void loadMetrics();
    return () => {
      cancelled = true;
    };
  }, [rider, selectedWeekIds.join(",")]);

  const selectedWeeks = weeks
    .filter(({ id: weekId }) => selectedWeekIds.includes(weekId))
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const performanceByWeek = groupRows(performanceRows, selectedWeeks);
  const paymentsByWeek = groupRows(paymentRows, selectedWeeks);
  const incidenceByWeek = groupRows(incidenceRows, selectedWeeks);
  const chartValues = (
    groups: ReturnType<typeof groupRows>,
    field: string,
    format?: ChartValue["format"],
    aggregation: "sum" | "average" = "sum",
  ) =>
    groups.map(({ week, rows }) => ({
      week,
      value:
        aggregation === "average"
          ? averageField(rows, field)
          : sumField(rows, field),
      format,
    }));
  const weekOptions = weeks.map((week) => ({
    value: week.id,
    label: `${week.week_number} (${week.start_date} – ${week.end_date})`,
  }));

  return (
    <Space
      direction="vertical"
      size={20}
      style={{ display: "flex", padding: 24 }}
    >
      {contextHolder}
      <Button onClick={() => navigate("/riders")}>Back to riders</Button>
      <div>
        <Title level={2} style={{ marginBottom: 0 }}>
          Rider details
        </Title>
      </div>
      <Card>
        {loading ? (
          <Spin />
        ) : error ? (
          <Alert type="error" showIcon message={error} />
        ) : rider ? (
          <Descriptions bordered column={{ xs: 1, sm: 2 }}>
            <Descriptions.Item label="Driver UUID">
              {rider.driver_uuid || "—"}
            </Descriptions.Item>
            <Descriptions.Item label="Driver name">
              {rider.driver_name}
            </Descriptions.Item>
            <Descriptions.Item label="Mobile">{rider.mobile}</Descriptions.Item>
            <Descriptions.Item label="Driver email">
              {rider.driver_email}
            </Descriptions.Item>
          </Descriptions>
        ) : null}
      </Card>
      {rider && (
        <Card title="Weekly tracker overview" loading={chartLoading}>
          <Space direction="vertical" size={16} style={{ display: "flex" }}>
            <Text type="secondary">
              Select one week or a range of weeks to view performance, payment,
              and incidence trends.
            </Text>
            <Select
              mode="multiple"
              allowClear
              aria-label="Rider metric weeks"
              placeholder="Select one or more weeks"
              options={weekOptions}
              value={selectedWeekIds}
              onChange={setSelectedWeekIds}
              showSearch
              optionFilterProp="label"
              style={{ width: "100%" }}
              maxTagCount="responsive"
            />
            {selectedWeekIds.length === 0 ? (
              <Text type="secondary">Select weeks to see charts.</Text>
            ) : (
              <Space direction="vertical" size={20} style={{ display: "flex" }}>
                <Card type="inner" title="Performance">
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(240px, 1fr))",
                      gap: 12,
                    }}
                  >
                    <MetricChart
                      title="Total earnings"
                      values={chartValues(
                        performanceByWeek,
                        "total_earnings",
                        "currency",
                      )}
                    />
                    <MetricChart
                      title="Earnings / hr"
                      values={chartValues(
                        performanceByWeek,
                        "earnings_per_hr",
                        "currency",
                        "average",
                      )}
                    />
                    <MetricChart
                      title="Trips taken"
                      values={chartValues(performanceByWeek, "trips_taken")}
                    />
                    <MetricChart
                      title="Acceptance rate"
                      values={chartValues(
                        performanceByWeek,
                        "acceptance_rate",
                        "percent",
                        "average",
                      )}
                    />
                    <MetricChart
                      title="Cancellation rate"
                      values={chartValues(
                        performanceByWeek,
                        "cancellation_rate",
                        "percent",
                        "average",
                      )}
                    />
                  </div>
                </Card>
                <Card type="inner" title="Payments">
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(240px, 1fr))",
                      gap: 12,
                    }}
                  >
                    <MetricChart
                      title="Total weekly payment"
                      values={chartValues(
                        paymentsByWeek,
                        "total_weekly_payment",
                        "currency",
                      )}
                    />
                    <MetricChart
                      title="Payment made"
                      values={chartValues(
                        paymentsByWeek,
                        "payment_made",
                        "currency",
                      )}
                    />
                  </div>
                </Card>
                <Card type="inner" title="Incidences">
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(240px, 1fr))",
                      gap: 12,
                    }}
                  >
                    <MetricChart
                      title="Number of incidences"
                      values={chartValues(
                        incidenceByWeek,
                        "number_of_incidences",
                      )}
                    />
                  </div>
                </Card>
              </Space>
            )}
          </Space>
        </Card>
      )}
    </Space>
  );
};
