import { useEffect, useMemo, useState } from "react";
import { DownloadOutlined } from "@ant-design/icons";
import {
  Button,
  Card,
  Input,
  Select,
  Space,
  Table,
  Tabs,
  Typography,
  message,
} from "antd";
import type { TableColumnsType } from "antd";
import { useNavigate } from "react-router";
import { supabaseClient } from "../../providers/supabase-client";

const { Title, Text } = Typography;
const PAGE_SIZE = 500;

type WeekRecord = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};
type ReportRow = Record<string, unknown> & {
  id: string;
  week_id: string;
  driver_uuid?: string | null;
  email?: string | null;
  driver_email?: string | null;
  rider_id?: string;
  rider_name?: string;
  week_number?: string;
};
type ReportKind = "performance" | "payments" | "incidence";
type MetricColumn = { title: string; dataIndex: string; currency?: boolean };

const metricColumns: Record<ReportKind, MetricColumn[]> = {
  performance: [
    { title: "Total earnings", dataIndex: "total_earnings", currency: true },
    { title: "Earnings / hr", dataIndex: "earnings_per_hr", currency: true },
    { title: "Trips taken", dataIndex: "trips_taken" },
    { title: "Acceptance rate", dataIndex: "acceptance_rate" },
    { title: "Cancellation rate", dataIndex: "cancellation_rate" },
  ],
  payments: [
    {
      title: "Total weekly payment",
      dataIndex: "total_weekly_payment",
      currency: true,
    },
    { title: "Payment made", dataIndex: "payment_made", currency: true },
  ],
  incidence: [
    { title: "Number of incidences", dataIndex: "number_of_incidences" },
    { title: "Type of incidence", dataIndex: "type_of_incidence" },
    { title: "Issue description", dataIndex: "issue_description" },
  ],
};

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  )
    return error.message;
  return "Unknown error.";
};
const displayValue = (value: unknown, currency = false) => {
  if (value === null || value === undefined || value === "") return "—";
  if (currency && typeof value === "number") {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: "USD",
    }).format(value);
  }
  return String(value);
};

const sumFields: Record<ReportKind, string[]> = {
  performance: [
    "total_earnings",
    "cash_collected",
    "hours_online",
    "hours_on_trip",
    "hours_on_job",
    "trips_taken",
  ],
  payments: ["total_weekly_payment", "payment_made"],
  incidence: ["number_of_incidences"],
};
const averageFields: Record<ReportKind, string[]> = {
  performance: [
    "earnings_per_hr",
    "trips_per_hr",
    "acceptance_rate",
    "cancellation_rate",
  ],
  payments: [],
  incidence: [],
};

const aggregateRows = (kind: ReportKind, rows: ReportRow[]) => {
  const grouped = new Map<string, ReportRow>();
  for (const row of rows) {
    const key = row.rider_id ?? String(row.email ?? row.driver_uuid ?? row.id);
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, { ...row, id: key });
      continue;
    }
    for (const field of sumFields[kind]) {
      existing[field] = Number(existing[field] ?? 0) + Number(row[field] ?? 0);
    }
    for (const field of averageFields[kind]) {
      const currentCount = Number(existing.__aggregate_count ?? 1);
      const rowCount = Number(row.__aggregate_count ?? 1);
      existing[field] =
        (Number(existing[field] ?? 0) * currentCount +
          Number(row[field] ?? 0) * rowCount) /
        (currentCount + rowCount);
    }
    existing.__aggregate_count = Number(existing.__aggregate_count ?? 1) + 1;
    if (kind === "incidence") {
      for (const field of ["type_of_incidence", "issue_description"]) {
        const values = new Set(
          [
            ...String(existing[field] ?? "").split("\n"),
            ...String(row[field] ?? "").split("\n"),
          ].filter(Boolean),
        );
        existing[field] = [...values].join("\n");
      }
    }
  }
  return [...grouped.values()];
};

const fetchTableRows = async (kind: ReportKind, weekIds: string[]) => {
  const table = {
    performance: "performance_records",
    payments: "payment_records",
    incidence: "incidence_records",
  }[kind];
  const allRows: ReportRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabaseClient
      .from(table)
      .select("*")
      .in("week_id", weekIds)
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = (data ?? []) as ReportRow[];
    allRows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return allRows;
};

const enrichRows = async (rows: ReportRow[], weeks: WeekRecord[]) => {
  const emails = [
    ...new Set(
      rows.flatMap((row) => {
        const email = String(row.email ?? row.driver_email ?? "")
          .trim()
          .toLowerCase();
        return email ? [email] : [];
      }),
    ),
  ];
  const uuids = [
    ...new Set(
      rows.flatMap((row) => {
        const uuid = String(row.driver_uuid ?? "")
          .trim()
          .toLowerCase();
        return uuid ? [uuid] : [];
      }),
    ),
  ];
  const byEmail = new Map<
    string,
    {
      id: string;
      driver_name: string;
      driver_email: string;
      driver_uuid: string | null;
    }
  >();
  const byUuid = new Map<
    string,
    {
      id: string;
      driver_name: string;
      driver_email: string;
      driver_uuid: string | null;
    }
  >();
  for (
    let offset = 0;
    offset < Math.max(emails.length, uuids.length);
    offset += PAGE_SIZE
  ) {
    const emailBatch = emails.slice(offset, offset + PAGE_SIZE);
    const uuidBatch = uuids.slice(offset, offset + PAGE_SIZE);
    const queries = await Promise.all([
      emailBatch.length
        ? supabaseClient
            .from("riders")
            .select("id, driver_name, driver_email, driver_uuid")
            .in("driver_email", emailBatch)
        : Promise.resolve({ data: [], error: null }),
      uuidBatch.length
        ? supabaseClient
            .from("riders")
            .select("id, driver_name, driver_email, driver_uuid")
            .in("driver_uuid", uuidBatch)
        : Promise.resolve({ data: [], error: null }),
    ]);
    for (const result of queries) {
      if (result.error) throw result.error;
      for (const rider of (result.data ?? []) as Array<{
        id: string;
        driver_name: string;
        driver_email: string;
        driver_uuid: string | null;
      }>) {
        byEmail.set(rider.driver_email.toLowerCase(), rider);
        if (rider.driver_uuid)
          byUuid.set(rider.driver_uuid.toLowerCase(), rider);
      }
    }
  }
  const weekMap = new Map(weeks.map((week) => [week.id, week.week_number]));
  return rows.map((row) => {
    const email = String(row.email ?? row.driver_email ?? "")
      .trim()
      .toLowerCase();
    const uuid = String(row.driver_uuid ?? "")
      .trim()
      .toLowerCase();
    const rider =
      (email ? byEmail.get(email) : undefined) ??
      (uuid ? byUuid.get(uuid) : undefined);
    return {
      ...row,
      rider_id: rider?.id,
      rider_name: rider?.driver_name ?? "Rider not found",
      email: email || rider?.driver_email || "",
      driver_uuid: uuid || rider?.driver_uuid || "",
      week_number: weekMap.get(row.week_id) ?? "Week unavailable",
    };
  });
};

const TrackerTab = ({
  kind,
  weeks,
}: {
  kind: ReportKind;
  weeks: WeekRecord[];
}) => {
  const navigate = useNavigate();
  const [notify, contextHolder] = message.useMessage();
  const [selectedWeekIds, setSelectedWeekIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [visibleCount, setVisibleCount] = useState(50);

  const selectedKey = selectedWeekIds.join(",");
  useEffect(() => {
    let cancelled = false;
    const loadRows = async () => {
      if (selectedWeekIds.length === 0) {
        setRows([]);
        setLoadError(undefined);
        return;
      }
      setLoading(true);
      setLoadError(undefined);
      try {
        const sourceRows = await fetchTableRows(kind, selectedWeekIds);
        const enriched = await enrichRows(sourceRows, weeks);
        if (!cancelled) setRows(aggregateRows(kind, enriched));
      } catch (error) {
        if (!cancelled) {
          const detail = getErrorMessage(error);
          setLoadError(detail);
          notify.error({
            content: `Unable to load ${kind} tracker: ${detail}`,
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadRows();
    return () => {
      cancelled = true;
    };
  }, [kind, selectedKey, weeks]);

  useEffect(() => {
    setVisibleCount(50);
  }, [selectedKey, search, kind]);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) =>
      Object.values(row).some((value) =>
        String(value ?? "")
          .toLowerCase()
          .includes(query),
      ),
    );
  }, [rows, search]);

  const columns: TableColumnsType<ReportRow> = [
    { title: "Driver", dataIndex: "rider_name", width: 180 },
    {
      title: "Email",
      dataIndex: "email",
      width: 240,
      render: (value: unknown) => displayValue(value),
    },
    ...metricColumns[kind].map((column) => ({
      title: column.title,
      dataIndex: column.dataIndex,
      width:
        kind === "incidence" && column.dataIndex === "issue_description"
          ? 360
          : 170,
      render: (value: unknown) => displayValue(value, column.currency),
    })),
  ];
  const weekOptions = weeks.map((week) => ({
    value: week.id,
    label: `${week.week_number} (${week.start_date} – ${week.end_date})`,
  }));

  const exportExcel = async () => {
    const exportRows = filteredRows.map((row) => {
      const output: Record<string, unknown> = {
        Driver: row.rider_name,
        Email: row.email,
      };
      for (const column of metricColumns[kind])
        output[column.title] = row[column.dataIndex];
      return output;
    });
    const XLSX = await import("xlsx");
    const sheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, `${kind} tracker`);
    XLSX.writeFile(workbook, `${kind}-tracker.xlsx`);
  };

  return (
    <Space direction="vertical" size={16} style={{ display: "flex" }}>
      {contextHolder}
      <Space wrap style={{ width: "100%", justifyContent: "space-between" }}>
        <Select
          mode="multiple"
          allowClear
          aria-label={`${kind} tracker weeks`}
          placeholder="Select one or more weeks"
          options={weekOptions}
          value={selectedWeekIds}
          onChange={setSelectedWeekIds}
          showSearch
          optionFilterProp="label"
          style={{ minWidth: 320, maxWidth: "100%" }}
          maxTagCount="responsive"
        />
        <Space wrap>
          <Input.Search
            placeholder="Search tracker"
            allowClear
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            style={{ width: 260 }}
          />
          <Button
            icon={<DownloadOutlined />}
            onClick={exportExcel}
            disabled={filteredRows.length === 0}
          >
            Export to Excel
          </Button>
        </Space>
      </Space>
      {selectedWeekIds.length === 0 ? (
        <Card>
          <Text type="secondary">
            Select a week or range of weeks to display tracker data.
          </Text>
        </Card>
      ) : loadError ? (
        <Card>
          <Text type="danger">{loadError}</Text>
        </Card>
      ) : (
        <Table<ReportRow>
          rowKey="id"
          columns={columns}
          dataSource={filteredRows.slice(0, visibleCount)}
          loading={loading}
          size="small"
          pagination={false}
          scroll={{ x: "max-content", y: 560 }}
          onScroll={(event) => {
            const target = event.currentTarget;
            if (
              target.scrollTop + target.clientHeight >=
                target.scrollHeight - 100 &&
              visibleCount < filteredRows.length
            ) {
              setVisibleCount((count) =>
                Math.min(count + 50, filteredRows.length),
              );
            }
          }}
          onRow={(record) => ({
            onClick: () => {
              if (record.rider_id) navigate(`/riders/show/${record.rider_id}`);
            },
            style: { cursor: record.rider_id ? "pointer" : "default" },
          })}
        />
      )}
    </Space>
  );
};

export const ReportsPage = () => {
  const [weeks, setWeeks] = useState<WeekRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const loadWeeks = async () => {
      const { data, error: queryError } = await supabaseClient
        .from("weeks")
        .select("id, week_number, start_date, end_date")
        .order("start_date", { ascending: false });
      if (queryError) setError(queryError.message);
      else setWeeks((data ?? []) as WeekRecord[]);
      setLoading(false);
    };
    void loadWeeks();
  }, []);

  return (
    <Space
      direction="vertical"
      size={20}
      style={{ display: "flex", padding: 24 }}
    >
      <div>
        <Title level={2} style={{ marginBottom: 8 }}>
          Reports
        </Title>
        <Text type="secondary">
          Select weeks to see cumulative performance, payment, and incidence
          totals by rider. Search or export the filtered results.
        </Text>
      </div>
      {error ? (
        <Card>
          <Text type="danger">Unable to load weeks: {error}</Text>
        </Card>
      ) : (
        <Tabs
          items={[
            {
              key: "performance",
              label: "Performance tracker",
              children: <TrackerTab kind="performance" weeks={weeks} />,
            },
            {
              key: "payments",
              label: "Payments tracker",
              children: <TrackerTab kind="payments" weeks={weeks} />,
            },
            {
              key: "incidence",
              label: "Incidence tracker",
              children: <TrackerTab kind="incidence" weeks={weeks} />,
            },
          ]}
        />
      )}
      {loading && <Text type="secondary">Loading weeks…</Text>}
    </Space>
  );
};
