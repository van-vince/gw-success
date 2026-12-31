import { useEffect, useMemo, useState } from "react";
import type { Key } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import type { TableColumnsType } from "antd";
import { fetchWeeks } from "../../../providers/queries";
import { supabaseClient } from "../../../providers/supabase-client";

const { Title, Text, Paragraph } = Typography;

type BatchDataset = "performance" | "payments" | "incidents";
type ImportRecord = {
  // Unique across both batch tables, e.g. "sheet_imports:<id>".
  key: string;
  id: string;
  table: "performance_imports" | "sheet_imports";
  dataset: BatchDataset;
  week_id: string;
  file_name: string;
  row_count: number;
  source: "upload" | "google_sheet";
  imported_at: string;
};
type SyncDataset = "riders" | "performance" | "payments" | "incidents";
type SyncRun = {
  id: string;
  created_at: string;
  dataset: SyncDataset;
  file_name: string;
  upload_date: string | null;
  status: "success" | "error";
  message: string;
  rows_received: number;
  rows_saved: number;
  rows_removed: number;
};
type WeekOption = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};
type WeekForm = { week_number: string; start_date: string; end_date: string };

const SOURCE_LABELS: Record<
  ImportRecord["source"],
  { label: string; color: string }
> = {
  upload: { label: "Upload", color: "default" },
  google_sheet: { label: "Google Sheet", color: "green" },
};

const BATCH_DATASET_LABELS: Record<
  BatchDataset,
  { label: string; color: string }
> = {
  performance: { label: "Performance", color: "blue" },
  payments: { label: "Payments", color: "purple" },
  incidents: { label: "Incidents", color: "orange" },
};

const DATASET_LABELS: Record<SyncDataset, string> = {
  riders: "Riders",
  performance: "Performance",
  payments: "Payments",
  incidents: "Incidents",
};

const getErrorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === "object" && error !== null && "message" in error
    ? String((error as { message: unknown }).message)
    : "Unknown error.";

const fetchBatches = async (): Promise<ImportRecord[]> => {
  const [performanceResult, sheetResult] = await Promise.all([
    supabaseClient
      .from("performance_imports")
      .select("id, week_id, file_name, row_count, source, imported_at")
      .order("imported_at", { ascending: false }),
    supabaseClient
      .from("sheet_imports")
      .select("id, week_id, dataset, file_name, row_count, imported_at")
      .order("imported_at", { ascending: false }),
  ]);
  if (performanceResult.error || sheetResult.error) {
    throw new Error(
      `Unable to load batches: ${
        performanceResult.error?.message ?? sheetResult.error?.message
      }`
    );
  }
  const performanceBatches: ImportRecord[] = (performanceResult.data ?? []).map(
    (record) => ({
      key: `performance_imports:${record.id}`,
      id: record.id,
      table: "performance_imports",
      dataset: "performance",
      week_id: record.week_id,
      file_name: record.file_name,
      row_count: record.row_count,
      source: record.source,
      imported_at: record.imported_at,
    })
  );
  const sheetBatches: ImportRecord[] = (sheetResult.data ?? []).map(
    (record) => ({
      key: `sheet_imports:${record.id}`,
      id: record.id,
      table: "sheet_imports",
      dataset: record.dataset as BatchDataset,
      week_id: record.week_id,
      file_name: record.file_name,
      row_count: record.row_count,
      source: "google_sheet",
      imported_at: record.imported_at,
    })
  );
  return [...performanceBatches, ...sheetBatches].sort((a, b) =>
    b.imported_at.localeCompare(a.imported_at)
  );
};

const fetchRuns = async (week?: WeekOption): Promise<SyncRun[]> => {
  let query = supabaseClient
    .from("sheet_sync_runs")
    .select(
      "id, created_at, dataset, file_name, upload_date, status, message, rows_received, rows_saved, rows_removed"
    )
    .order("created_at", { ascending: false })
    .limit(200);
  // Runs record the upload date, which decides the week they belong to.
  if (week) {
    query = query
      .gte("upload_date", week.start_date)
      .lte("upload_date", week.end_date);
  }
  const { data, error } = await query;
  if (error) throw new Error(`Unable to load sync log: ${error.message}`);
  return (data ?? []) as SyncRun[];
};

export const DataFeedPage = () => {
  const [notify, contextHolder] = message.useMessage();
  const queryClient = useQueryClient();
  const weeksQuery = useQuery({ queryKey: ["weeks"], queryFn: fetchWeeks });
  const batchesQuery = useQuery({
    queryKey: ["batches"],
    queryFn: fetchBatches,
  });
  const weeks = useMemo(() => weeksQuery.data ?? [], [weeksQuery.data]);
  const imports = useMemo(() => batchesQuery.data ?? [], [batchesQuery.data]);
  const loading = weeksQuery.isFetching || batchesQuery.isFetching;
  const [weekFilter, setWeekFilter] = useState<string>();
  const [selectedIds, setSelectedIds] = useState<Key[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [weekModalOpen, setWeekModalOpen] = useState(false);
  const [creatingWeek, setCreatingWeek] = useState(false);
  const [weekForm] = Form.useForm<WeekForm>();
  const [selectedRunIds, setSelectedRunIds] = useState<Key[]>([]);
  const [deletingRuns, setDeletingRuns] = useState(false);

  const weekNumberById = useMemo(
    () => new Map(weeks.map((week) => [week.id, week.week_number])),
    [weeks]
  );

  const selectedWeek = useMemo(
    () => weeks.find((week) => week.id === weekFilter),
    [weeks, weekFilter]
  );

  const runsQuery = useQuery({
    queryKey: ["sync-runs", selectedWeek?.id ?? "all"],
    queryFn: () => fetchRuns(selectedWeek),
  });
  const runs = runsQuery.data ?? [];
  const runsLoading = runsQuery.isFetching;

  useEffect(() => {
    const error = weeksQuery.error ?? batchesQuery.error ?? runsQuery.error;
    if (error) notify.error({ content: error.message });
  }, [weeksQuery.error, batchesQuery.error, runsQuery.error, notify]);

  // Reloads every cached query, including other pages' data after a change.
  const loadData = async () => {
    setSelectedIds([]);
    setSelectedRunIds([]);
    await queryClient.invalidateQueries();
  };

  // Deletes sync log entries only; the imported batches are not changed.
  const deleteRuns = async (ids: string[]) => {
    if (ids.length === 0) return;
    setDeletingRuns(true);
    const { error } = await supabaseClient
      .from("sheet_sync_runs")
      .delete()
      .in("id", ids);
    if (error) {
      notify.error({ content: `Unable to delete: ${getErrorMessage(error)}` });
    } else {
      notify.success({
        content: `Deleted ${ids.length} sync log entr${
          ids.length === 1 ? "y" : "ies"
        }.`,
      });
      await loadData();
    }
    setDeletingRuns(false);
  };

  // Selected sync log rows belong to the previous week, so clear them.
  useEffect(() => {
    setSelectedRunIds([]);
  }, [selectedWeek?.id]);

  const visibleImports = useMemo(
    () =>
      weekFilter
        ? imports.filter((record) => record.week_id === weekFilter)
        : imports,
    [imports, weekFilter]
  );

  const deleteBatches = async (keys: string[]) => {
    if (keys.length === 0) return;
    setDeleting(true);
    // Each batch is deleted from its own table. Records cascade from the batch row.
    const selected = imports.filter((record) => keys.includes(record.key));
    const removedRows = selected.reduce(
      (total, record) => total + record.row_count,
      0
    );
    let failure: string | null = null;
    for (const table of ["performance_imports", "sheet_imports"] as const) {
      const ids = selected
        .filter((record) => record.table === table)
        .map((record) => record.id);
      if (ids.length === 0) continue;
      const { error } = await supabaseClient.from(table).delete().in("id", ids);
      if (error) {
        failure = getErrorMessage(error);
        break;
      }
    }
    if (failure) {
      notify.error({ content: `Unable to delete: ${failure}` });
    } else {
      notify.success({
        content: `Deleted ${keys.length} batch${
          keys.length === 1 ? "" : "es"
        } (${removedRows.toLocaleString("en-US")} records).`,
      });
      await loadData();
    }
    setDeleting(false);
  };

  // Weeks are created here by hand. Sheet uploads find their week by date.
  const createWeek = async (values: WeekForm) => {
    setCreatingWeek(true);
    const weekNumber = values.week_number.trim();
    const { error } = await supabaseClient.from("weeks").insert({
      week_number: weekNumber,
      start_date: values.start_date,
      end_date: values.end_date,
    });
    if (error) {
      notify.error({
        content: `Unable to create week: ${getErrorMessage(error)}`,
      });
    } else {
      notify.success({ content: `Created ${weekNumber}.` });
      setWeekModalOpen(false);
      weekForm.resetFields();
      await loadData();
    }
    setCreatingWeek(false);
  };

  const columns: TableColumnsType<ImportRecord> = [
    {
      title: "Week",
      dataIndex: "week_id",
      render: (weekId: string) => weekNumberById.get(weekId) ?? "Unknown week",
    },
    {
      title: "Dataset",
      dataIndex: "dataset",
      render: (dataset: BatchDataset) => {
        const meta = BATCH_DATASET_LABELS[dataset];
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: "Source",
      dataIndex: "source",
      render: (source: ImportRecord["source"]) => {
        const meta = SOURCE_LABELS[source] ?? SOURCE_LABELS.upload;
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    { title: "File", dataIndex: "file_name" },
    {
      title: "Records",
      dataIndex: "row_count",
      align: "right",
      render: (value: number) => value.toLocaleString("en-US"),
    },
    {
      title: "Imported",
      dataIndex: "imported_at",
      render: (value: string) => new Date(value).toLocaleString(),
    },
    {
      title: "",
      key: "actions",
      align: "right",
      render: (_, record) => (
        <Popconfirm
          title="Delete this batch?"
          description={`This permanently deletes ${
            record.row_count
          } ${BATCH_DATASET_LABELS[
            record.dataset
          ].label.toLowerCase()} records.${
            record.source === "google_sheet"
              ? " The next sheet sync re-creates them if they are still in the sheet."
              : ""
          }`}
          okText="Delete"
          okButtonProps={{ danger: true }}
          onConfirm={() => deleteBatches([record.key])}
        >
          <Button
            danger
            size="small"
            icon={<DeleteOutlined />}
            disabled={deleting}
          >
            Delete
          </Button>
        </Popconfirm>
      ),
    },
  ];

  const selectedRecords = imports.filter((record) =>
    selectedIds.includes(record.key)
  );
  const selectedRowCount = selectedRecords.reduce(
    (total, record) => total + record.row_count,
    0
  );

  return (
    <Space direction="vertical" size="large" style={{ width: "100%" }}>
      {contextHolder}
      <Space style={{ width: "100%", justifyContent: "space-between" }} wrap>
        <div>
          <Title level={2} style={{ margin: 0, fontWeight: 700 }}>
            Data feed
          </Title>
          <Text type="secondary">
            Batches loaded into Supabase. Delete a batch to remove wrong data in
            one step.
          </Text>
        </div>
        <Space>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setWeekModalOpen(true)}
          >
            Create week
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => void loadData()}
            loading={loading}
          >
            Refresh
          </Button>
        </Space>
      </Space>

      <Modal
        title="Create week"
        open={weekModalOpen}
        onCancel={() => setWeekModalOpen(false)}
        onOk={() => weekForm.submit()}
        okText="Create week"
        confirmLoading={creatingWeek}
        destroyOnClose
      >
        <Form<WeekForm>
          form={weekForm}
          layout="vertical"
          onFinish={(values) => void createWeek(values)}
        >
          <Form.Item
            name="week_number"
            label="Week"
            rules={[
              {
                required: true,
                whitespace: true,
                message: "Enter a week name, for example Week 52.",
              },
            ]}
          >
            <Input placeholder="Week 52" />
          </Form.Item>
          <Form.Item
            name="start_date"
            label="Start date"
            rules={[{ required: true, message: "Choose a start date." }]}
          >
            <Input type="date" />
          </Form.Item>
          <Form.Item
            name="end_date"
            label="End date"
            dependencies={["start_date"]}
            rules={[
              { required: true, message: "Choose an end date." },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  const start = getFieldValue("start_date");
                  if (!value || !start || value >= start) {
                    return Promise.resolve();
                  }
                  return Promise.reject(
                    new Error("End date must be on or after the start date.")
                  );
                },
              }),
            ]}
          >
            <Input type="date" />
          </Form.Item>
        </Form>
      </Modal>

      <Card>
        <Space direction="vertical" size="middle" style={{ width: "100%" }}>
          <Space
            wrap
            style={{ justifyContent: "space-between", width: "100%" }}
          >
            <Space wrap>
              <Select
                allowClear
                placeholder="All weeks"
                style={{ width: 220 }}
                value={weekFilter}
                onChange={(value) => {
                  setWeekFilter(value);
                  setSelectedIds([]);
                }}
                options={weeks.map((week) => ({
                  value: week.id,
                  label: week.week_number,
                }))}
              />
              <Text type="secondary">
                {visibleImports.length} batch
                {visibleImports.length === 1 ? "" : "es"}
              </Text>
            </Space>
            <Popconfirm
              title={`Delete ${selectedIds.length} selected batch${
                selectedIds.length === 1 ? "" : "es"
              }?`}
              description={`This permanently deletes ${selectedRowCount.toLocaleString(
                "en-US"
              )} records.`}
              okText="Delete"
              okButtonProps={{ danger: true }}
              disabled={selectedIds.length === 0}
              onConfirm={() => deleteBatches(selectedIds as string[])}
            >
              <Button
                danger
                icon={<DeleteOutlined />}
                disabled={selectedIds.length === 0}
                loading={deleting}
              >
                Delete selected
                {selectedIds.length ? ` (${selectedIds.length})` : ""}
              </Button>
            </Popconfirm>
          </Space>
          <Table<ImportRecord>
            rowKey="key"
            size="middle"
            loading={loading}
            columns={columns}
            dataSource={visibleImports}
            rowSelection={{
              selectedRowKeys: selectedIds,
              onChange: (keys) => setSelectedIds(keys),
            }}
            pagination={{ pageSize: 20, showSizeChanger: false }}
            locale={{
              emptyText:
                "No batches loaded yet. Google Sheet syncs appear here after the first run.",
            }}
          />
        </Space>
      </Card>

      <Card
        title="Sync log"
        extra={
          <Space>
            {selectedWeek ? (
              <Text type="secondary">{selectedWeek.week_number}</Text>
            ) : null}
            <Popconfirm
              title={`Delete ${selectedRunIds.length} selected sync log entr${
                selectedRunIds.length === 1 ? "y" : "ies"
              }?`}
              description="Only the log entries are removed. Imported batches are not changed."
              okText="Delete"
              okButtonProps={{ danger: true }}
              disabled={selectedRunIds.length === 0}
              onConfirm={() => deleteRuns(selectedRunIds as string[])}
            >
              <Button
                danger
                size="small"
                icon={<DeleteOutlined />}
                disabled={selectedRunIds.length === 0}
                loading={deletingRuns}
              >
                Delete selected
                {selectedRunIds.length ? ` (${selectedRunIds.length})` : ""}
              </Button>
            </Popconfirm>
          </Space>
        }
      >
        <Table<SyncRun>
          rowKey="id"
          size="small"
          loading={runsLoading}
          dataSource={runs}
          rowSelection={{
            selectedRowKeys: selectedRunIds,
            onChange: (keys) => setSelectedRunIds(keys),
          }}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          columns={[
            {
              title: "Time",
              dataIndex: "created_at",
              render: (value: string) => new Date(value).toLocaleString(),
            },
            {
              title: "Dataset",
              dataIndex: "dataset",
              render: (value: SyncDataset) => DATASET_LABELS[value] ?? value,
            },
            { title: "Tab", dataIndex: "file_name" },
            {
              title: "Status",
              dataIndex: "status",
              render: (value: SyncRun["status"]) =>
                value === "error" ? (
                  <Tag color="red">Error</Tag>
                ) : (
                  <Tag color="green">OK</Tag>
                ),
            },
            {
              title: "Message",
              dataIndex: "message",
              render: (value: string, record) => (
                <Text type={record.status === "error" ? "danger" : undefined}>
                  {value}
                </Text>
              ),
            },
            {
              title: "Rows",
              key: "rows",
              align: "right",
              render: (_, record) =>
                `${record.rows_saved.toLocaleString(
                  "en-US"
                )} saved, ${record.rows_removed.toLocaleString(
                  "en-US"
                )} removed`,
            },
            {
              title: "",
              key: "actions",
              align: "right",
              render: (_, record) => (
                <Popconfirm
                  title="Delete this sync log entry?"
                  description="Only the log entry is removed. Imported batches are not changed."
                  okText="Delete"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => deleteRuns([record.id])}
                >
                  <Button
                    danger
                    size="small"
                    icon={<DeleteOutlined />}
                    disabled={deletingRuns}
                  ></Button>
                </Popconfirm>
              ),
            },
          ]}
          locale={{
            emptyText: selectedWeek
              ? `No sync runs for ${selectedWeek.week_number}.`
              : "No sync runs yet.",
          }}
        />
      </Card>

      <Card size="small">
        <Paragraph type="secondary" style={{ margin: 0 }}>
          Google Sheet batches are kept in step with the sheet: a sync updates
          changed rows and removes rows deleted from the sheet. Deleting a batch
          here removes its records from database only; it does not change the
          sheet.
        </Paragraph>
      </Card>
    </Space>
  );
};
