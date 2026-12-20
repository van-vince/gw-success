import { useEffect, useState } from "react";
import { DeleteOutlined, FileExcelOutlined } from "@ant-design/icons";
import {
  Button,
  Card,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import type { TableColumnsType } from "antd";
import readXlsxFile from "read-excel-file/browser";
import { supabaseClient } from "../../providers/supabase-client";

const { Text } = Typography;
const BATCH_SIZE = 500;
const RIDER_LOAD_BATCH_SIZE = 1000;

const driverQualityFields = [
  { key: "trips_completed", label: "Trips completed", kind: "count" },
  { key: "acceptance_rate", label: "Acceptance rate", kind: "rate" },
  { key: "cancellation_rate", label: "Cancellation rate", kind: "rate" },
  { key: "completion_rate", label: "Completion rate", kind: "rate" },
  { key: "trips_rejected", label: "Trips Rejected", kind: "count" },
  { key: "trips_cancelled", label: "Trips Cancelled", kind: "count" },
  {
    key: "trips_cancelled_driver_at_fault",
    label: "Trips Cancelled-Driver At Fault",
    kind: "count",
  },
  { key: "trips_failed", label: "Trips Failed", kind: "count" },
  {
    key: "total_trips_assignments",
    label: "Total Trips Assignments",
    kind: "count",
  },
] as const;

type DriverQualityValues = {
  driver_uuid: string;
  acceptance_rate: number;
  trips_completed: number;
  cancellation_rate: number;
  completion_rate: number;
  trips_rejected: number;
  trips_cancelled: number;
  trips_cancelled_driver_at_fault: number;
  trips_failed: number;
  total_trips_assignments: number;
};
type WeekRecord = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};
type DriverQualityImport = {
  id: string;
  week_id: string;
  file_name: string;
  row_count: number;
  imported_at: string;
};

const normalizeHeader = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const cellText = (value: unknown) => String(value ?? "").trim();
const isValidUuid = (uuid: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    uuid,
  );
const parseNumber = (value: unknown) => {
  if (typeof value === "number")
    return Number.isFinite(value) ? value : undefined;
  const normalized = cellText(value).replace(/[,%\s]/g, "");
  if (!normalized) return undefined;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : undefined;
};
const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return "Unknown error.";
};
const formatDate = (value: string) => new Date(value).toLocaleString();

const parseWorkbook = async (file: File): Promise<DriverQualityValues[]> => {
  const sheets = await readXlsxFile(file);
  const rows = sheets[0]?.data ?? [];
  if (rows.length === 0) {
    throw new Error("The workbook does not contain a worksheet.");
  }

  const headers = (rows[0] ?? []).map(normalizeHeader);
  const driverUuidIndex = headers.findIndex((header) =>
    ["driveruuid", "uuid"].includes(header),
  );
  const fieldIndexes = Object.fromEntries(
    driverQualityFields.map(({ key, label }) => [
      key,
      headers.indexOf(normalizeHeader(label)),
    ]),
  ) as Record<(typeof driverQualityFields)[number]["key"], number>;
  const missingColumns = [
    ...(driverUuidIndex < 0 ? ["Driver UUID"] : []),
    ...driverQualityFields
      .filter(({ key }) => fieldIndexes[key] < 0)
      .map(({ label }) => label),
  ];
  if (missingColumns.length) {
    throw new Error(`Missing required columns: ${missingColumns.join(", ")}.`);
  }

  const seenUuids = new Set<string>();
  const parsedRows: DriverQualityValues[] = [];
  for (const [index, row] of rows.slice(1).entries()) {
    if ((row ?? []).every((value) => !cellText(value))) continue;

    const driver_uuid = cellText(row[driverUuidIndex]).toLowerCase();
    if (!isValidUuid(driver_uuid)) {
      throw new Error(`Row ${index + 2} has an invalid Driver UUID.`);
    }
    if (seenUuids.has(driver_uuid)) {
      throw new Error(`Row ${index + 2} repeats Driver UUID ${driver_uuid}.`);
    }
    seenUuids.add(driver_uuid);

    const record = { driver_uuid } as DriverQualityValues;
    for (const { key, label, kind } of driverQualityFields) {
      const value = parseNumber(row[fieldIndexes[key]]);
      const valid =
        value !== undefined &&
        (kind === "rate"
          ? value >= 0 && value <= 100
          : Number.isInteger(value) && value >= 0);
      if (!valid) {
        throw new Error(
          `Row ${index + 2} has an invalid ${label} value; ${
            kind === "rate"
              ? "use a value from 0 to 100."
              : "use a non-negative whole number."
          }`,
        );
      }
      record[key] = value;
    }
    parsedRows.push(record);
  }

  if (parsedRows.length === 0) {
    throw new Error("No driver quality rows were found in the worksheet.");
  }
  return parsedRows;
};

const getMissingDriverUuids = async (rows: DriverQualityValues[]) => {
  const expectedUuids = [
    ...new Set(rows.map(({ driver_uuid }) => driver_uuid)),
  ];
  const existingUuids = new Set<string>();
  let offset = 0;
  while (true) {
    const { data, error } = await supabaseClient
      .from("riders")
      .select("driver_uuid")
      .range(offset, offset + RIDER_LOAD_BATCH_SIZE - 1);
    if (error) throw error;
    for (const rider of data ?? []) {
      const uuid = cellText(rider.driver_uuid).toLowerCase();
      if (uuid) existingUuids.add(uuid);
    }
    if (!data || data.length < RIDER_LOAD_BATCH_SIZE) break;
    offset += RIDER_LOAD_BATCH_SIZE;
  }
  return expectedUuids.filter((uuid) => !existingUuids.has(uuid));
};

export const DriverQualityPage = () => {
  const [notify, contextHolder] = message.useMessage();
  const [weeks, setWeeks] = useState<WeekRecord[]>([]);
  const [imports, setImports] = useState<DriverQualityImport[]>([]);
  const [selectedWeekId, setSelectedWeekId] = useState<string>();
  const [selectedFile, setSelectedFile] = useState<File>();
  const [previewRows, setPreviewRows] = useState<DriverQualityValues[]>([]);
  const [loading, setLoading] = useState(true);
  const [readingFile, setReadingFile] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deletingId, setDeletingId] = useState<string>();

  const loadData = async () => {
    setLoading(true);
    const [weeksResult, importsResult] = await Promise.all([
      supabaseClient
        .from("weeks")
        .select("id, week_number, start_date, end_date")
        .order("start_date", { ascending: false }),
      supabaseClient
        .from("driver_quality_imports")
        .select("id, week_id, file_name, row_count, imported_at")
        .order("imported_at", { ascending: false }),
    ]);
    if (weeksResult.error) {
      notify.error({
        content: `Unable to load weeks: ${weeksResult.error.message}`,
      });
    } else {
      setWeeks((weeksResult.data ?? []) as WeekRecord[]);
    }
    if (importsResult.error) {
      notify.error({
        content: `Unable to load imports: ${importsResult.error.message}`,
      });
    } else {
      setImports((importsResult.data ?? []) as DriverQualityImport[]);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleFile = async (file?: File) => {
    if (!file) return;
    setReadingFile(true);
    setSelectedFile(file);
    setPreviewRows([]);
    try {
      const rows = await parseWorkbook(file);
      setPreviewRows(rows);
      notify.success({
        content: `Validated ${rows.length} driver quality rows.`,
      });
    } catch (error) {
      setSelectedFile(undefined);
      notify.error({ content: getErrorMessage(error) });
    } finally {
      setReadingFile(false);
    }
  };

  const handleImport = async () => {
    if (!selectedWeekId || !selectedFile || previewRows.length === 0) return;
    setImporting(true);
    let importId: string | undefined;
    try {
      const missingUuids = await getMissingDriverUuids(previewRows);
      if (missingUuids.length > 0) {
        const visible = missingUuids.slice(0, 5).join(", ");
        const remaining = missingUuids.length - 5;
        notify.error({
          content: `Add these Driver UUIDs to Riders before importing: ${visible}${
            remaining > 0 ? `, and ${remaining} more` : ""
          }.`,
        });
        return;
      }

      const { data: importRecord, error: importError } = await supabaseClient
        .from("driver_quality_imports")
        .insert({
          week_id: selectedWeekId,
          file_name: selectedFile.name,
          row_count: previewRows.length,
        })
        .select("id")
        .single();
      if (importError) throw importError;
      importId = importRecord.id;

      for (let offset = 0; offset < previewRows.length; offset += BATCH_SIZE) {
        const batch = previewRows
          .slice(offset, offset + BATCH_SIZE)
          .map((row) => ({
            ...row,
            week_id: selectedWeekId,
            import_id: importId,
          }));
        const { error } = await supabaseClient
          .from("driver_quality_records")
          .insert(batch);
        if (error) throw error;
      }

      notify.success({
        content: `Imported ${previewRows.length} records from ${selectedFile.name}.`,
      });
      setSelectedFile(undefined);
      setPreviewRows([]);
      setSelectedWeekId(undefined);
      await loadData();
    } catch (error) {
      if (importId) {
        const { error: cleanupError } = await supabaseClient
          .from("driver_quality_imports")
          .delete()
          .eq("id", importId);
        if (cleanupError) {
          notify.error({
            content: `Could not remove the incomplete import: ${cleanupError.message}`,
          });
        }
      }
      notify.error({ content: `Import failed: ${getErrorMessage(error)}` });
    } finally {
      setImporting(false);
    }
  };

  const handleDelete = async (record: DriverQualityImport) => {
    setDeletingId(record.id);
    const { error } = await supabaseClient
      .from("driver_quality_imports")
      .delete()
      .eq("id", record.id);
    if (error) {
      notify.error({ content: `Unable to delete import: ${error.message}` });
    } else {
      setImports((current) => current.filter(({ id }) => id !== record.id));
      notify.success({
        content: `Deleted ${record.row_count} records from ${record.file_name}.`,
      });
    }
    setDeletingId(undefined);
  };

  const weekOptions = weeks.map((week) => ({
    value: week.id,
    label: `${week.week_number} (${week.start_date} – ${week.end_date})`,
  }));
  const previewColumns: TableColumnsType<DriverQualityValues> = [
    { title: "Driver UUID", dataIndex: "driver_uuid", width: 300 },
    ...driverQualityFields.map(({ key, label }) => ({
      title: label,
      dataIndex: key,
      width: 180,
    })),
  ];
  const importColumns: TableColumnsType<DriverQualityImport> = [
    {
      title: "File",
      dataIndex: "file_name",
      render: (name: string) => (
        <Space>
          <FileExcelOutlined />
          {name}
        </Space>
      ),
    },
    {
      title: "Week",
      dataIndex: "week_id",
      render: (weekId: string) =>
        weeks.find(({ id }) => id === weekId)?.week_number ??
        "Week unavailable",
      sorter: (a, b) => a.week_id.localeCompare(b.week_id),
    },
    { title: "Records", dataIndex: "row_count", width: 100 },
    {
      title: "Imported",
      dataIndex: "imported_at",
      render: formatDate,
      width: 200,
    },
    {
      title: "Actions",
      key: "actions",
      width: 100,
      render: (_, record) => (
        <Popconfirm
          title="Delete this import and its records?"
          description={`This permanently deletes ${record.row_count} driver quality records.`}
          okText="Delete"
          okButtonProps={{ danger: true, loading: deletingId === record.id }}
          onConfirm={() => void handleDelete(record)}
        >
          <Button
            size="small"
            danger
            aria-label={`Delete ${record.file_name} import`}
            icon={<DeleteOutlined />}
            loading={deletingId === record.id}
          />
        </Popconfirm>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={20} style={{ display: "flex" }}>
      {contextHolder}
      <Card title="Import weekly driver quality">
        <Space direction="vertical" size={16} style={{ display: "flex" }}>
          <Text type="secondary">
            Choose a week and Excel file with Driver UUID and all requested
            driver quality metric columns.
          </Text>
          <Select
            aria-label="Driver quality week"
            placeholder="Select a week"
            options={weekOptions}
            value={selectedWeekId}
            onChange={setSelectedWeekId}
            style={{ width: "100%", maxWidth: 520 }}
            showSearch
            optionFilterProp="label"
            disabled={weeks.length === 0}
          />
          {weeks.length === 0 && !loading && (
            <Text type="warning">
              Create a week before importing driver quality data.
            </Text>
          )}
          <Space wrap>
            <input
              type="file"
              accept=".xlsx"
              aria-label="Choose driver quality Excel file"
              onChange={(event) => {
                void handleFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            {selectedFile && <Text>{selectedFile.name}</Text>}
          </Space>
          {previewRows.length > 0 && (
            <>
              <Tag color="green">{previewRows.length} rows validated</Tag>
              <Table<DriverQualityValues>
                rowKey="driver_uuid"
                columns={previewColumns}
                dataSource={previewRows}
                size="small"
                pagination={{ pageSize: 5, showSizeChanger: false }}
                scroll={{ x: "max-content" }}
              />
              <Button
                type="primary"
                loading={importing}
                disabled={!selectedWeekId || readingFile}
                onClick={() => void handleImport()}
              >
                Import to week
              </Button>
              {!selectedWeekId && (
                <Text type="warning">
                  Select a week to import these records.
                </Text>
              )}
            </>
          )}
          {readingFile && <Text type="secondary">Reading workbook…</Text>}
        </Space>
      </Card>
      <Card title="Driver quality import history">
        <Table<DriverQualityImport>
          rowKey="id"
          columns={importColumns}
          dataSource={imports}
          loading={loading}
          size="small"
          pagination={{ pageSize: 20, showSizeChanger: true }}
          scroll={{ x: true }}
        />
      </Card>
    </Space>
  );
};
