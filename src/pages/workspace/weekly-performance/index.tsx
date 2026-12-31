import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  DownloadOutlined,
  PlusOutlined,
  SearchOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import {
  Button,
  Card,
  Input,
  Space,
  Table,
  Tag,
  Typography,
  message,
  theme,
} from "antd";
import type { TableColumnsType } from "antd";
import { supabaseClient } from "../../../providers/supabase-client";
import { WeekPicker, formatGhs } from "../week-picker";

const { Title, Text, Paragraph } = Typography;

const PAGE_SIZE = 500;
const LOW_ACCEPTANCE_THRESHOLD = 80;
const PERFORMANCE_SELECT =
  "id, driver_email, trips_taken, acceptance_rate, cancellation_rate, completion_rate, co, hours_online, total_earnings, riders(driver_name)";

type Week = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};

type PerformanceRow = {
  id: string;
  driver_email: string;
  trips_taken: number | string | null;
  acceptance_rate: number | string | null;
  cancellation_rate: number | string | null;
  completion_rate: number | string | null;
  co: number | string | null;
  hours_online: number | string | null;
  total_earnings: number | string | null;
  riders: { driver_name: string } | { driver_name: string }[] | null;
};

type RiderRecord = {
  id: string;
  driverEmail: string;
  name: string;
  trips: number;
  previousTrips: number | null;
  acceptance: number | null;
  cancellation: number | null;
  completion: number | null;
  co: number | null;
  hoursOnline: number | null;
  earnings: number | null;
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

const fetchWeekRows = async (weekId: string) => {
  const rows: PerformanceRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabaseClient
      .from("performance_records")
      .select(PERFORMANCE_SELECT)
      .eq("week_id", weekId)
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = (data ?? []) as PerformanceRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
};

const toRecord = (
  row: PerformanceRow,
  previousTrips: number | null
): RiderRecord => {
  const rider = Array.isArray(row.riders) ? row.riders[0] : row.riders;
  return {
    id: row.id,
    driverEmail: row.driver_email,
    name: rider?.driver_name || row.driver_email,
    trips: toNumber(row.trips_taken) ?? 0,
    previousTrips,
    acceptance: toPercent(row.acceptance_rate),
    cancellation: toPercent(row.cancellation_rate),
    completion: toPercent(row.completion_rate),
    co: toPercent(row.co),
    hoursOnline: toNumber(row.hours_online),
    earnings: toNumber(row.total_earnings),
  };
};

const FILTERS = [
  { key: "all", label: "All records" },
  { key: "comparison", label: "Comparison" },
  { key: "reduced", label: "Reduced" },
  { key: "stopped", label: "Stopped" },
  { key: "non-working", label: "Non-working" },
  { key: "low-acceptance", label: "Low acceptance" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

const matchesFilter = (record: RiderRecord, filter: FilterKey) => {
  const previous = record.previousTrips;
  switch (filter) {
    case "all":
      return true;
    case "comparison":
      return previous !== null && record.trips !== previous;
    case "reduced":
      return previous !== null && record.trips < previous;
    case "stopped":
      return record.trips === 0 && previous !== null && previous > 0;
    case "non-working":
      return record.trips === 0;
    case "low-acceptance":
      return (
        record.acceptance !== null &&
        record.acceptance < LOW_ACCEPTANCE_THRESHOLD
      );
  }
};

const renderPercent = (value: number | null) =>
  value === null ? "—" : `${value.toFixed(1)}%`;

const columns: TableColumnsType<RiderRecord> = [
  {
    title: "Rider",
    key: "rider",
    render: (_, record) => (
      <div>
        <div style={{ fontWeight: 600 }}>{record.name}</div>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {record.driverEmail}
        </Text>
      </div>
    ),
  },
  {
    title: "Trips taken",
    key: "trips",
    render: (_, record) => (
      <Space size={6}>
        <span>{formatNumber(record.trips)}</span>
        {record.previousTrips !== null &&
          record.trips !== record.previousTrips && (
            <Text
              type={record.trips < record.previousTrips ? "danger" : "success"}
            >
              {record.trips < record.previousTrips ? "▼" : "▲"}{" "}
              {formatNumber(Math.abs(record.trips - record.previousTrips))}
            </Text>
          )}
      </Space>
    ),
  },
  {
    title: "Acceptance rate",
    dataIndex: "acceptance",
    key: "acceptance",
    render: (value: number | null) =>
      value === null ? (
        "—"
      ) : (
        <Text type={value < LOW_ACCEPTANCE_THRESHOLD ? "danger" : undefined}>
          {renderPercent(value)}
        </Text>
      ),
  },
  {
    title: "Cancellation rate",
    dataIndex: "cancellation",
    key: "cancellation",
    render: renderPercent,
  },
  {
    title: "Completion rate",
    dataIndex: "completion",
    key: "completion",
    render: renderPercent,
  },
  {
    title: "Hours online",
    dataIndex: "hoursOnline",
    key: "hoursOnline",
    render: (value: number | null) => (value === null ? "—" : value.toFixed(1)),
  },
  {
    title: "C/O",
    dataIndex: "co",
    key: "co",
    render: renderPercent,
  },
  {
    title: "Total earnings",
    dataIndex: "earnings",
    key: "earnings",
    render: (value: number | null) => (value === null ? "—" : formatGhs(value)),
  },
];

export const WeeklyPerformancePage = () => {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [weekIndex, setWeekIndex] = useState(0);
  const [records, setRecords] = useState<RiderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const loadWeeks = async () => {
      const { data, error } = await supabaseClient
        .from("weeks")
        .select("id, week_number, start_date, end_date")
        .order("start_date", { ascending: false });
      if (error) {
        message.error(error.message);
        return;
      }
      setWeeks((data ?? []) as Week[]);
    };
    void loadWeeks();
  }, []);

  // weeks are sorted newest first, so the previous week is the next index.
  const selectedWeekId = weeks[weekIndex]?.id;
  const previousWeekId = weeks[weekIndex + 1]?.id;

  useEffect(() => {
    const loadRecords = async () => {
      if (!selectedWeekId) {
        setRecords([]);
        return;
      }
      setLoading(true);
      try {
        const [current, previous] = await Promise.all([
          fetchWeekRows(selectedWeekId),
          previousWeekId ? fetchWeekRows(previousWeekId) : Promise.resolve([]),
        ]);
        const previousTrips = new Map(
          previous.map((row) => [row.driver_email, toNumber(row.trips_taken)])
        );
        setRecords(
          current.map((row) =>
            toRecord(row, previousTrips.get(row.driver_email) ?? null)
          )
        );
      } catch (error) {
        message.error((error as Error).message);
      } finally {
        setLoading(false);
      }
    };
    void loadRecords();
  }, [selectedWeekId, previousWeekId]);

  const visibleRecords = useMemo(() => {
    const term = search.trim().toLowerCase();
    return records
      .filter(
        (record) =>
          matchesFilter(record, filter) &&
          (term === "" ||
            record.name.toLowerCase().includes(term) ||
            record.driverEmail.toLowerCase().includes(term))
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [records, filter, search]);

  const totalTrips = records.reduce((sum, r) => sum + r.trips, 0);
  const averageAcceptance = average(records.map((r) => r.acceptance));
  const lowAcceptanceCount = records.filter(
    (r) => r.acceptance !== null && r.acceptance < LOW_ACCEPTANCE_THRESHOLD
  ).length;
  const stats = [
    { label: "Trips", value: formatNumber(totalTrips) },
    { label: "Reporting profiles", value: formatNumber(records.length) },
    {
      label: "Avg. acceptance",
      value:
        averageAcceptance === null ? "—" : `${averageAcceptance.toFixed(1)}%`,
    },
    { label: "Low acceptance", value: formatNumber(lowAcceptanceCount) },
  ];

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
            Weekly performance
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            Rider results for the selected week, compared with the week before.
          </Paragraph>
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
            onClick={() => navigate("/data-feed")}
          >
            Log performance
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
        <WeekPicker
          options={weeks.map((week) => week.week_number)}
          index={weekIndex}
          onChange={setWeekIndex}
        />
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
          <Text type="secondary">Compare with</Text>
          <Text strong>
            {weeks[weekIndex + 1]?.week_number ?? "No earlier week"}
          </Text>
        </div>
      </div>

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
            <div style={{ fontSize: 24, fontWeight: 700 }}>{stat.value}</div>
          </Card>
        ))}
      </div>

      <Card
        title="Weekly records"
        extra={<Button icon={<DownloadOutlined />}>Export</Button>}
      >
        <Space direction="vertical" size={16} style={{ display: "flex" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <Space wrap>
              {FILTERS.map((item) => (
                <Tag.CheckableTag
                  key={item.key}
                  checked={filter === item.key}
                  onChange={() => setFilter(item.key)}
                  style={{
                    padding: "4px 12px",
                    fontSize: 14,
                    borderRadius: 999,
                  }}
                >
                  {item.label}
                </Tag.CheckableTag>
              ))}
            </Space>
            <Space wrap>
              <Input
                allowClear
                prefix={<SearchOutlined />}
                placeholder="Search riders"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                style={{ width: 240 }}
              />
              <Text type="secondary">{visibleRecords.length} records</Text>
            </Space>
          </div>
          <Table<RiderRecord>
            rowKey="id"
            columns={columns}
            dataSource={visibleRecords}
            loading={loading}
            locale={{ emptyText: "No performance records for this week." }}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            scroll={{ x: "max-content" }}
            onRow={(record) => ({
              onClick: () =>
                navigate(`/riders/${encodeURIComponent(record.driverEmail)}`),
              style: { cursor: "pointer" },
            })}
          />
        </Space>
      </Card>
    </Space>
  );
};
