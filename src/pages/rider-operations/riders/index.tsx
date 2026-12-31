import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  DownloadOutlined,
  PlusOutlined,
  SearchOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import {
  Avatar,
  Button,
  Card,
  Input,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import type { TableColumnsType } from "antd";
import { supabaseClient } from "../../../providers/supabase-client";

const { Title, Text, Paragraph } = Typography;

const PAGE_SIZE = 1000;

type RiderRow = {
  id: string;
  driver_name: string;
  driver_email: string;
  driver_uuid: string | null;
  mobile: string | null;
};

type WeekRow = { id: string; week_number: string; start_date: string };

type PerformanceRow = {
  driver_email: string;
  week_id: string;
  trips_taken: number | string | null;
};

type RosterRider = {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  latestTrips: number | null;
  lifetimeTrips: number;
  weeksWorked: number;
  lastWeek: string | null;
};

const formatNumber = (value: number) => value.toLocaleString("en-US");

const FILTERS = [
  { key: "all", label: "All records" },
  { key: "active", label: "Active in latest week" },
  { key: "never-worked", label: "Never worked" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

const matchesFilter = (rider: RosterRider, filter: FilterKey) => {
  switch (filter) {
    case "all":
      return true;
    case "active":
      return rider.latestTrips !== null;
    case "never-worked":
      return rider.weeksWorked === 0;
  }
};

const fetchAllPages = async <T,>(
  load: (
    from: number,
    to: number
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>
) => {
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await load(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
};

const fetchRosterData = async () => {
  const [riders, weeks, performance] = await Promise.all([
    fetchAllPages<RiderRow>((from, to) =>
      supabaseClient
        .from("riders")
        .select("id, driver_name, driver_email, driver_uuid, mobile")
        .order("id")
        .range(from, to)
    ),
    fetchAllPages<WeekRow>((from, to) =>
      supabaseClient
        .from("weeks")
        .select("id, week_number, start_date")
        .order("start_date", { ascending: false })
        .range(from, to)
    ),
    fetchAllPages<PerformanceRow>((from, to) =>
      supabaseClient
        .from("performance_records")
        .select("driver_email, week_id, trips_taken")
        .order("id")
        .range(from, to)
    ),
  ]);

  const latest = weeks[0];
  const weekById = new Map(weeks.map((week) => [week.id, week]));
  const statsByEmail = new Map<
    string,
    {
      lifetime: number;
      weeks: number;
      latest: number | null;
      lastStart: string;
      lastWeek: string | null;
    }
  >();

  for (const row of performance) {
    const email = row.driver_email.toLowerCase();
    const trips = Number(row.trips_taken) || 0;
    const entry = statsByEmail.get(email) ?? {
      lifetime: 0,
      weeks: 0,
      latest: null,
      lastStart: "",
      lastWeek: null,
    };
    entry.lifetime += trips;
    entry.weeks += 1;
    if (row.week_id === latest?.id) entry.latest = trips;
    const week = weekById.get(row.week_id);
    if (week && week.start_date > entry.lastStart) {
      entry.lastStart = week.start_date;
      entry.lastWeek = week.week_number;
    }
    statsByEmail.set(email, entry);
  }

  const roster: RosterRider[] = riders.map((rider) => {
    const stats = statsByEmail.get(rider.driver_email.toLowerCase());
    return {
      id: rider.id,
      name: rider.driver_name || rider.driver_email,
      email: rider.driver_email,
      mobile: rider.mobile || null,
      latestTrips: stats?.latest ?? null,
      lifetimeTrips: stats?.lifetime ?? 0,
      weeksWorked: stats?.weeks ?? 0,
      lastWeek: stats?.lastWeek ?? null,
    };
  });

  return { riders: roster, latestWeek: latest?.week_number ?? null };
};

const initials = (name: string) =>
  name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

const columns: TableColumnsType<RosterRider> = [
  {
    title: "Rider",
    key: "rider",
    render: (_, record) => (
      <Space size={12}>
        <Avatar style={{ backgroundColor: "#28785f" }}>
          {initials(record.name)}
        </Avatar>
        <div>
          <div style={{ fontWeight: 600 }}>{record.name}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {record.email}
          </Text>
        </div>
      </Space>
    ),
  },
  {
    title: "Mobile",
    dataIndex: "mobile",
    key: "mobile",
    render: (value: string | null) => value ?? "—",
  },
  {
    title: "Status",
    key: "status",
    render: (_, record) => {
      if (record.latestTrips !== null) {
        return <Tag color="green">Active in latest week</Tag>;
      }
      if (record.weeksWorked > 0) {
        return <Tag color="orange">Not in latest week</Tag>;
      }
      return <Tag>Never worked</Tag>;
    },
  },
  {
    title: "Latest week trips",
    dataIndex: "latestTrips",
    key: "latestTrips",
    render: (value: number | null) =>
      value === null ? "—" : formatNumber(value),
  },
  {
    title: "Lifetime trips",
    dataIndex: "lifetimeTrips",
    key: "lifetimeTrips",
    render: (value: number) => formatNumber(value),
  },
  {
    title: "Last week worked",
    dataIndex: "lastWeek",
    key: "lastWeek",
    render: (value: string | null) => value ?? "—",
  },
];

export const RidersPage = () => {
  const navigate = useNavigate();
  const [riders, setRiders] = useState<RosterRider[]>([]);
  const [latestWeek, setLatestWeek] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const data = await fetchRosterData();
        if (cancelled) return;
        setRiders(data.riders);
        setLatestWeek(data.latestWeek);
      } catch (error) {
        if (!cancelled) {
          message.error(`Unable to load riders: ${(error as Error).message}`);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const stats = useMemo(
    () => [
      { label: "Riders", value: formatNumber(riders.length) },
      {
        label: `Active in ${latestWeek ?? "latest week"}`,
        value: formatNumber(
          riders.filter((rider) => rider.latestTrips !== null).length
        ),
      },
      {
        label: "Never worked",
        value: formatNumber(
          riders.filter((rider) => rider.weeksWorked === 0).length
        ),
      },
      {
        label: "Lifetime trips",
        value: formatNumber(
          riders.reduce((sum, rider) => sum + rider.lifetimeTrips, 0)
        ),
      },
    ],
    [riders, latestWeek]
  );

  const visibleRiders = useMemo(() => {
    const term = search.trim().toLowerCase();
    return riders.filter(
      (rider) =>
        matchesFilter(rider, filter) &&
        (term === "" ||
          rider.name.toLowerCase().includes(term) ||
          rider.email.toLowerCase().includes(term))
    );
  }, [filter, riders, search]);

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
        <Title level={2} style={{ marginBottom: 0, fontWeight: 700 }}>
          Rider roster
        </Title>
        <Space wrap>
          <Button
            icon={<UploadOutlined />}
            onClick={() => navigate("/data-feed")}
          >
            Import data
          </Button>
          <Button type="primary" icon={<PlusOutlined />}>
            Add rider
          </Button>
        </Space>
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

      <Card title="Rider profiles">
        <Space direction="vertical" size={16} style={{ display: "flex" }}>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            Riders are matched by email. Trip figures come from performance
            records.
          </Paragraph>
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
                placeholder="Search records"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                style={{ width: 240 }}
              />
              <Text type="secondary">{visibleRiders.length} records</Text>
              <Button icon={<DownloadOutlined />}>Export</Button>
            </Space>
          </div>
          <Table<RosterRider>
            rowKey="id"
            columns={columns}
            dataSource={visibleRiders}
            loading={loading}
            locale={{ emptyText: "No riders found." }}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            scroll={{ x: "max-content" }}
            onRow={(record) => ({
              onClick: () =>
                navigate(`/riders/${encodeURIComponent(record.email)}`),
              style: { cursor: "pointer" },
            })}
          />
        </Space>
      </Card>
    </Space>
  );
};
