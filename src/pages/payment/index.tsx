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

type PaymentValues = {
  driver_uuid: string | null;
  email: string | null;
  total_weekly_payment: number;
  payment_made: number;
};
type WeekRecord = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};
type PaymentImport = {
  id: string;
  week_id: string;
  file_name: string;
  row_count: number;
  imported_at: string;
};
type RiderIdentity = {
  id: string;
  driver_uuid: string | null;
  driver_email: string;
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
const isValidEmail = (email: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const parseAmount = (value: unknown) => {
  if (typeof value === "number")
    return Number.isFinite(value) ? value : undefined;
  const normalized = cellText(value).replace(/[,$\s]/g, "");
  if (!normalized) return undefined;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : undefined;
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
const formatCurrency = (value: number) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(value);

const parseWorkbook = async (file: File): Promise<PaymentValues[]> => {
  const sheets = await readXlsxFile(file);
  const rows = sheets[0]?.data ?? [];
  if (rows.length === 0) {
    throw new Error("The workbook does not contain a worksheet.");
  }
  const headers = (rows[0] ?? []).map(normalizeHeader);
  const indexes = {
    driver_uuid: headers.findIndex((header) =>
      ["driveruuid", "uuid"].includes(header),
    ),
    email: headers.findIndex((header) =>
      ["email", "driveremail", "emailaddress"].includes(header),
    ),
    total_weekly_payment: headers.findIndex((header) =>
      ["totalweeklypayment"].includes(header),
    ),
    payment_made: headers.findIndex((header) =>
      ["paymentmade"].includes(header),
    ),
  };
  const missingColumns = [
    ...(indexes.email < 0 ? ["Email"] : []),
    ...(indexes.total_weekly_payment < 0 ? ["Total weekly payment"] : []),
    ...(indexes.payment_made < 0 ? ["Payment made"] : []),
  ];
  if (missingColumns.length) {
    throw new Error(`Missing required columns: ${missingColumns.join(", ")}.`);
  }

  const seenIdentities = new Set<string>();
  const parsedRows: PaymentValues[] = [];
  for (const [index, row] of rows.slice(1).entries()) {
    if ((row ?? []).every((value) => !cellText(value))) continue;
    const driver_uuid =
      indexes.driver_uuid < 0
        ? null
        : cellText(row[indexes.driver_uuid]).toLowerCase() || null;
    const email = cellText(row[indexes.email]).toLowerCase() || null;
    if (!email) {
      throw new Error(`Row ${index + 2} is missing Email.`);
    }
    if (driver_uuid && !isValidUuid(driver_uuid)) {
      throw new Error(`Row ${index + 2} has an invalid Driver UUID.`);
    }
    if (email && !isValidEmail(email)) {
      throw new Error(`Row ${index + 2} has an invalid Email.`);
    }
    const identity = `email:${email}`;
    if (seenIdentities.has(identity)) {
      throw new Error(`Row ${index + 2} repeats the same driver identity.`);
    }
    seenIdentities.add(identity);

    const total_weekly_payment = parseAmount(row[indexes.total_weekly_payment]);
    const payment_made = parseAmount(row[indexes.payment_made]);
    if (total_weekly_payment === undefined || total_weekly_payment < 0) {
      throw new Error(`Row ${index + 2} has an invalid Total weekly payment.`);
    }
    if (payment_made === undefined || payment_made < 0) {
      throw new Error(`Row ${index + 2} has an invalid Payment made amount.`);
    }
    parsedRows.push({ driver_uuid, email, total_weekly_payment, payment_made });
  }
  if (parsedRows.length === 0) {
    throw new Error("No payment rows were found in the worksheet.");
  }
  return parsedRows;
};

const validateRiderLinks = async (rows: PaymentValues[]) => {
  const emails = [
    ...new Set(rows.flatMap(({ email }) => (email ? [email] : []))),
  ];
  const uuids = [
    ...new Set(
      rows.flatMap(({ driver_uuid }) => (driver_uuid ? [driver_uuid] : [])),
    ),
  ];
  const ridersByEmail = new Map<string, RiderIdentity>();
  const ridersByUuid = new Map<string, RiderIdentity>();
  for (
    let offset = 0;
    offset < Math.max(emails.length, uuids.length);
    offset += BATCH_SIZE
  ) {
    const emailBatch = emails.slice(offset, offset + BATCH_SIZE);
    const uuidBatch = uuids.slice(offset, offset + BATCH_SIZE);
    const requests = await Promise.all([
      emailBatch.length
        ? supabaseClient
            .from("riders")
            .select("id, driver_uuid, driver_email")
            .in("driver_email", emailBatch)
        : Promise.resolve({ data: [], error: null }),
      uuidBatch.length
        ? supabaseClient
            .from("riders")
            .select("id, driver_uuid, driver_email")
            .in("driver_uuid", uuidBatch)
        : Promise.resolve({ data: [], error: null }),
    ]);
    for (const result of requests) {
      if (result.error) throw result.error;
      for (const rider of (result.data ?? []) as RiderIdentity[]) {
        ridersByEmail.set(rider.driver_email.toLowerCase(), rider);
        if (rider.driver_uuid)
          ridersByUuid.set(rider.driver_uuid.toLowerCase(), rider);
      }
    }
  }

  const mismatches: string[] = [];
  for (const row of rows) {
    const emailRider = row.email ? ridersByEmail.get(row.email) : undefined;
    const uuidRider = row.driver_uuid
      ? ridersByUuid.get(row.driver_uuid)
      : undefined;
    if (
      (row.email && !emailRider) ||
      (row.driver_uuid && !uuidRider) ||
      (emailRider && uuidRider && emailRider.id !== uuidRider.id)
    ) {
      mismatches.push(row.email ?? row.driver_uuid ?? "Unknown driver");
    }
  }
  return mismatches;
};

export const PaymentPage = () => {
  const [notify, contextHolder] = message.useMessage();
  const [weeks, setWeeks] = useState<WeekRecord[]>([]);
  const [imports, setImports] = useState<PaymentImport[]>([]);
  const [selectedWeekId, setSelectedWeekId] = useState<string>();
  const [selectedFile, setSelectedFile] = useState<File>();
  const [previewRows, setPreviewRows] = useState<PaymentValues[]>([]);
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
        .from("payment_imports")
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
      setImports((importsResult.data ?? []) as PaymentImport[]);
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
      notify.success({ content: `Validated ${rows.length} payment rows.` });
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
      const mismatches = await validateRiderLinks(previewRows);
      if (mismatches.length > 0) {
        const visible = mismatches.slice(0, 5).join(", ");
        const remaining = mismatches.length - 5;
        notify.error({
          content: `These driver identifiers do not match the same Riders record: ${visible}${
            remaining > 0 ? `, and ${remaining} more` : ""
          }.`,
        });
        return;
      }

      const { data: importRecord, error: importError } = await supabaseClient
        .from("payment_imports")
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
          .from("payment_records")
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
          .from("payment_imports")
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

  const handleDelete = async (record: PaymentImport) => {
    setDeletingId(record.id);
    const { error } = await supabaseClient
      .from("payment_imports")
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
  const previewColumns: TableColumnsType<PaymentValues> = [
    {
      title: "Driver UUID",
      dataIndex: "driver_uuid",
      width: 300,
      render: (value: string | null) => value ?? "—",
    },
    {
      title: "Email",
      dataIndex: "email",
      width: 240,
      render: (value: string | null) => value ?? "—",
    },
    {
      title: "Total weekly payment",
      dataIndex: "total_weekly_payment",
      width: 190,
      render: formatCurrency,
    },
    {
      title: "Payment made",
      dataIndex: "payment_made",
      width: 160,
      render: formatCurrency,
    },
  ];
  const importColumns: TableColumnsType<PaymentImport> = [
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
          description={`This permanently deletes ${record.row_count} payment records.`}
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
      <Card title="Import weekly payments">
        <Space direction="vertical" size={16} style={{ display: "flex" }}>
          <Text type="secondary">
            Choose a week and Excel file to import weekly payments.
          </Text>
          <Select
            aria-label="Payment week"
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
            <Text type="warning">Create a week before importing payments.</Text>
          )}
          <Space wrap>
            <input
              type="file"
              accept=".xlsx"
              aria-label="Choose payment Excel file"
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
              <Table<PaymentValues>
                rowKey={(row) => row.email ?? row.driver_uuid ?? "unknown"}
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
      <Card title="Payment import history">
        <Table<PaymentImport>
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
