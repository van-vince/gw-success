import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { CopyOutlined, PlusOutlined, PrinterOutlined } from "@ant-design/icons";
import { Button, Card, Space, Typography, message, theme } from "antd";
import { supabaseClient } from "../../../providers/supabase-client";
import { WeekPicker } from "../week-picker";

const { Title, Text, Paragraph } = Typography;

const ACCENT = "#28785f";
const PAGE_SIZE = 500;

const formatNumber = (value: number) => value.toLocaleString("en-US");

const formatSigned = (value: number) =>
  `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;

type Week = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};

type PerformanceRow = {
  trips_taken: number | string | null;
  acceptance_rate: number | string | null;
};

type WeekSummary = {
  trips: number;
  riders: number;
  acceptance: number | null;
};

// Rates may be stored as fractions (0.85) or percentages (85); normalise to percent.
const toPercent = (value: number | string | null) => {
  if (value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n <= 1 ? n * 100 : n;
};

const fetchWeekSummary = async (weekId: string): Promise<WeekSummary> => {
  const rows: PerformanceRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabaseClient
      .from("performance_records")
      .select("trips_taken, acceptance_rate")
      .eq("week_id", weekId)
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = (data ?? []) as PerformanceRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  const acceptance = rows
    .map((row) => toPercent(row.acceptance_rate))
    .filter((value): value is number => value !== null);
  return {
    trips: rows.reduce((sum, row) => sum + (Number(row.trips_taken) || 0), 0),
    riders: rows.length,
    acceptance: acceptance.length
      ? acceptance.reduce((sum, value) => sum + value, 0) / acceptance.length
      : null,
  };
};

export const DailySyncPage = () => {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [weekIndex, setWeekIndex] = useState(0);
  const [current, setCurrent] = useState<WeekSummary | null>(null);
  const [previous, setPrevious] = useState<WeekSummary | null>(null);

  const week = weeks[weekIndex];
  const previousWeek = weeks[weekIndex + 1];

  useEffect(() => {
    let cancelled = false;
    const loadWeeks = async () => {
      const { data, error } = await supabaseClient
        .from("weeks")
        .select("id, week_number, start_date, end_date")
        .order("start_date", { ascending: false });
      if (cancelled) return;
      if (error) {
        message.error(`Unable to load weeks: ${error.message}`);
        return;
      }
      setWeeks((data ?? []) as Week[]);
    };
    void loadWeeks();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadSummaries = async () => {
      if (!week) {
        setCurrent(null);
        setPrevious(null);
        return;
      }
      try {
        const [currentSummary, previousSummary] = await Promise.all([
          fetchWeekSummary(week.id),
          previousWeek ? fetchWeekSummary(previousWeek.id) : null,
        ]);
        if (cancelled) return;
        setCurrent(currentSummary);
        setPrevious(previousSummary);
      } catch (error) {
        if (!cancelled) {
          message.error(
            `Unable to load performance: ${(error as Error).message}`
          );
        }
      }
    };
    void loadSummaries();
    return () => {
      cancelled = true;
    };
  }, [week, previousWeek]);

  const tripChange =
    current && previous && previous.trips > 0
      ? ((current.trips - previous.trips) / previous.trips) * 100
      : null;

  const acceptanceText =
    current?.acceptance != null ? `${current.acceptance.toFixed(1)}%` : "—";

  const summary = (() => {
    if (!current) return "No performance data for this week yet.";
    const acceptanceNote =
      current.acceptance === null
        ? ""
        : ` Acceptance averaged ${current.acceptance.toFixed(1)}%.`;
    if (!previous || tripChange === null) {
      return `${formatNumber(current.trips)} trips across ${formatNumber(
        current.riders
      )} riders.${acceptanceNote}`;
    }
    const direction = current.trips < previous.trips ? "fell" : "rose";
    return `Trips ${direction} from ${formatNumber(
      previous.trips
    )} to ${formatNumber(current.trips)} (${formatSigned(
      tripChange
    )}) across ${formatNumber(current.riders)} riders.${acceptanceNote}`;
  })();

  const stats = [
    { label: "Riders", value: formatNumber(current?.riders ?? 0) },
    { label: "Trips", value: formatNumber(current?.trips ?? 0) },
    { label: "Avg acceptance", value: acceptanceText },
  ];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${week?.week_number ?? ""}\n${summary}`
      );
      message.success("Summary copied");
    } catch {
      message.error("Could not copy the summary");
    }
  };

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
            Daily sync
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            Your morning briefing on trips, riders and open actions.
          </Paragraph>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => navigate("/riders")}
        >
          Add action
        </Button>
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
            flexDirection: "column",
            gap: 8,
            background: token.colorBgContainer,
            border: `1px solid ${token.colorBorderSecondary}`,
            borderRadius: 12,
            padding: "12px 16px",
          }}
        >
          <Text type="secondary" style={{ fontSize: 12, letterSpacing: 0.5 }}>
            COMPARE WITH
          </Text>
          <Text strong>{previousWeek?.week_number ?? "No earlier week"}</Text>
        </div>
        <WeekPicker
          options={weeks.map((item) => item.week_number)}
          index={weekIndex}
          onChange={setWeekIndex}
        />
      </div>

      <Card
        title="Morning briefing"
        extra={
          <Space>
            <Button icon={<CopyOutlined />} onClick={handleCopy}>
              Copy summary
            </Button>
            <Button icon={<PrinterOutlined />} onClick={() => window.print()}>
              Print
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" size={16} style={{ display: "flex" }}>
          <Text type="secondary">
            Briefing for {week?.week_number ?? "no week selected"}
          </Text>
          <div
            style={{
              background: "#f0f9f5",
              border: `1px solid ${ACCENT}`,
              borderRadius: 12,
              padding: "12px 16px",
              color: ACCENT,
              fontWeight: 500,
            }}
          >
            {summary}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 12,
            }}
          >
            {stats.map((stat) => (
              <div
                key={stat.label}
                style={{
                  border: `1px solid ${token.colorBorderSecondary}`,
                  borderRadius: 12,
                  padding: "12px 16px",
                }}
              >
                <Text type="secondary">{stat.label}</Text>
                <div style={{ fontSize: 22, fontWeight: 700 }}>
                  {stat.value}
                </div>
              </div>
            ))}
          </div>
          <Space wrap>
            <Button onClick={() => navigate("/weekly-performance")}>
              Review calls
            </Button>
            <Button onClick={() => navigate("/riders")}>Compare riders</Button>
          </Space>
        </Space>
      </Card>
    </Space>
  );
};
