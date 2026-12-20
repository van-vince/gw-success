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

const { Title, Text } = Typography;
const INSERT_BATCH_SIZE = 500;

const performanceFields = [
  { key: "total_earnings", label: "Total Earnings" },
  { key: "earnings_per_hr", label: "Earnings / hr" },
  { key: "cash_collected", label: "Cash Collected" },
  { key: "trips_per_hr", label: "Trips / hr" },
  { key: "hours_online", label: "Hours Online" },
  { key: "hours_on_trip", label: "Hours On Trip" },
  { key: "hours_on_job", label: "Hours On Job" },
  { key: "trips_taken", label: "Trips Taken" },
  { key: "acceptance_rate", label: "Acceptance Rate" },
  { key: "cancellation_rate", label: "Cancellation Rate" },
] as const;

type PerformanceField = (typeof performanceFields)[number]["key"];
type PerformanceValues = { driver_email: string } & Record<
  PerformanceField,
  number
>;
type WeekRecord = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};
type PerformanceImport = {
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
const isValidEmail = (email: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const fieldHeader = (field: PerformanceField) =>
  performanceFields.find(({ key }) => key === field)?.label ?? field;
const parseNumber = (value: unknown) => {
  if (typeof value === "number")
    return Number.isFinite(value) ? value : undefined;
  const normalized = cellText(value).replace(/[,$%\s]/g, "");
  if (!normalized) return undefined;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : undefined;
};

const parseWorkbook = async (file: File): Promise<PerformanceValues[]> => {
  const sheets = await readXlsxFile(file);
  const rows = sheets[0]?.data ?? [];
  if (rows.length === 0) {
    throw new Error("The workbook does not contain a worksheet.");
  }

  const headers = (rows[0] ?? []).map(normalizeHeader);
  const driverEmailIndex = headers.findIndex((header) =>
    ["driveremail", "email"].includes(header),
  );
  const fieldIndexes = Object.fromEntries(
    performanceFields.map(({ key, label }) => [
      key,
      headers.indexOf(normalizeHeader(label)),
    ]),
  ) as Record<PerformanceField, number>;
  const missingColumns = [
    ...(driverEmailIndex < 0 ? ["Driver Email"] : []),
    ...performanceFields
      .filter(({ key }) => fieldIndexes[key] < 0)
      .map(({ label }) => label),
  ];
  if (missingColumns.length) {
    throw new Error(`Missing required columns: ${missingColumns.join(", ")}.`);
  }

  const seenEmails = new Set<string>();
  const parsedRows: PerformanceValues[] = [];
  for (const [index, row] of rows.slice(1).entries()) {
    if ((row ?? []).every((value) => !cellText(value))) continue;

    const driver_email = cellText(row[driverEmailIndex]).toLowerCase();
    if (!isValidEmail(driver_email)) {
      throw new Error(`Row ${index + 2} has an invalid Driver Email.`);
    }
    if (seenEmails.has(driver_email)) {
      throw new Error(`Row ${index + 2} repeats Driver Email ${driver_email}.`);
    }
    seenEmails.add(driver_email);

    const record = { driver_email } as PerformanceValues;
    for (const { key } of performanceFields) {
      const value = parseNumber(row[fieldIndexes[key]]);
      if (value === undefined) {
        throw new Error(
          `Row ${index + 2} has an invalid or missing ${fieldHeader(
            key,
          )} value.`,
        );
      }
      if (key === "trips_taken" && !Number.isInteger(value)) {
        throw new Error(
          `Row ${index + 2} has a non-integer Trips Taken value.`,
        );
      }
      record[key] = value;
    }
    parsedRows.push(record);
  }

  if (parsedRows.length === 0) {
    throw new Error("No performance rows were found in the worksheet.");
  }
  return parsedRows;
};

const getMissingRiderEmails = async (rows: PerformanceValues[]) => {
  const emails = [...new Set(rows.map(({ driver_email }) => driver_email))];
  const existingEmails = new Set<string>();
  for (let offset = 0; offset < emails.length; offset += INSERT_BATCH_SIZE) {
    const { data, error } = await supabaseClient
      .from("riders")
      .select("driver_email")
      .in("driver_email", emails.slice(offset, offset + INSERT_BATCH_SIZE));
    if (error) throw error;
    for (const rider of data ?? []) {
      existingEmails.add(String(rider.driver_email).toLowerCase());
    }
  }
  return emails.filter((email) => !existingEmails.has(email));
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

export const PerformancePage = () => {
  const [notify, contextHolder] = message.useMessage();
  const [weeks, setWeeks] = useState<WeekRecord[]>([]);
  const [imports, setImports] = useState<PerformanceImport[]>([]);
  const [selectedWeekId, setSelectedWeekId] = useState<string>();
  const [selectedFile, setSelectedFile] = useState<File>();
  const [previewRows, setPreviewRows] = useState<PerformanceValues[]>([]);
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
        .from("performance_imports")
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
      setImports((importsResult.data ?? []) as PerformanceImport[]);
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
      notify.success({ content: `Validated ${rows.length} performance rows.` });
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
      const missingEmails = await getMissingRiderEmails(previewRows);
      if (missingEmails.length > 0) {
        const visible = missingEmails.slice(0, 5).join(", ");
        const remaining = missingEmails.length - 5;
        notify.error({
          content: `Add these driver emails to Riders before importing: ${visible}${
            remaining > 0 ? `, and ${remaining} more` : ""
          }.`,
        });
        return;
      }

      const { data: importRecord, error: importError } = await supabaseClient
        .from("performance_imports")
        .insert({
          week_id: selectedWeekId,
          file_name: selectedFile.name,
          row_count: previewRows.length,
        })
        .select("id")
        .single();
      if (importError) throw importError;
      importId = importRecord.id;

      for (
        let offset = 0;
        offset < previewRows.length;
        offset += INSERT_BATCH_SIZE
      ) {
        const batch = previewRows
          .slice(offset, offset + INSERT_BATCH_SIZE)
          .map((record) => ({
            ...record,
            week_id: selectedWeekId,
            import_id: importId,
          }));
        const { error } = await supabaseClient
          .from("performance_records")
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
          .from("performance_imports")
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

  const handleDelete = async (record: PerformanceImport) => {
    setDeletingId(record.id);
    const { error } = await supabaseClient
      .from("performance_imports")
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

  const previewColumns: TableColumnsType<PerformanceValues> = [
    {
      title: "Driver Email",
      dataIndex: "driver_email",
      fixed: "left",
      width: 220,
    },
    ...performanceFields.map(({ key, label }) => ({
      title: label,
      dataIndex: key,
      width: 140,
    })),
  ];
  const importColumns: TableColumnsType<PerformanceImport> = [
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
          description={`This permanently deletes ${record.row_count} performance records.`}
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
  const weekOptions = weeks.map((week) => ({
    value: week.id,
    label: `${week.week_number} (${week.start_date} – ${week.end_date})`,
  }));

  return (
    <Space
      direction="vertical"
      size={20}
      style={{ display: "flex"}}
    >
      {contextHolder}
      <Card title="Import weekly performance">
        <Space direction="vertical" size={16} style={{ display: "flex" }}>
          <Text type="secondary">
            Choose a week and Excel file
          </Text>
          <Select
            aria-label="Performance week"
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
              Create a week before importing performance data.
            </Text>
          )}
          <Space wrap>
            <input
              type="file"
              accept=".xlsx"
              aria-label="Choose performance Excel file"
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
              <Table<PerformanceValues>
                rowKey="driver_email"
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
      <Card title="Performance import history">
        <Table<PerformanceImport>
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
