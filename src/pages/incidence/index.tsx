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

type IncidenceValues = {
  row_key: string;
  driver_uuid: string | null;
  email: string | null;
  number_of_incidences: number;
  type_of_incidence: string;
  issue_description: string;
};
type WeekRecord = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};
type IncidenceImport = {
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
const parseCount = (value: unknown) => {
  if (typeof value === "number")
    return Number.isInteger(value) && value >= 0 ? value : undefined;
  const normalized = cellText(value).replace(/[ ,]/g, "");
  if (!normalized) return undefined;
  const count = Number(normalized);
  return Number.isInteger(count) && count >= 0 ? count : undefined;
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
const formatDate = (value: string) =>
  new Date(`${value}T00:00:00`).toLocaleDateString();
const parseWorkbook = async (file: File): Promise<IncidenceValues[]> => {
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
    number_of_incidences: headers.findIndex((header) =>
      ["numberofincidences", "incidencecount"].includes(header),
    ),
    type_of_incidence: headers.findIndex((header) =>
      ["typeofincidence", "incidencetype"].includes(header),
    ),
    issue_description: headers.findIndex((header) =>
      ["issuedescription", "description", "issue"].includes(header),
    ),
  };
  const missingColumns = [
    ...(indexes.email < 0 ? ["Email"] : []),
    ...(indexes.number_of_incidences < 0 ? ["Number of incidences"] : []),
    ...(indexes.type_of_incidence < 0 ? ["Type of incidence"] : []),
    ...(indexes.issue_description < 0 ? ["Issue description"] : []),
  ];
  if (missingColumns.length) {
    throw new Error(`Missing required columns: ${missingColumns.join(", ")}.`);
  }

  const parsedRows: IncidenceValues[] = [];
  for (const [index, row] of rows.slice(1).entries()) {
    if ((row ?? []).every((value) => !cellText(value))) continue;
    const driver_uuid =
      indexes.driver_uuid < 0
        ? null
        : cellText(row[indexes.driver_uuid]).toLowerCase() || null;
    const email = cellText(row[indexes.email]).toLowerCase() || null;
    if (!driver_uuid && !email) {
      throw new Error(`Row ${index + 2} needs an Email or Driver UUID.`);
    }
    if (driver_uuid && !isValidUuid(driver_uuid)) {
      throw new Error(`Row ${index + 2} has an invalid Driver UUID.`);
    }
    if (email && !isValidEmail(email)) {
      throw new Error(`Row ${index + 2} has an invalid Email.`);
    }
    const number_of_incidences = parseCount(row[indexes.number_of_incidences]);
    if (number_of_incidences === undefined) {
      throw new Error(
        `Row ${
          index + 2
        } has an invalid Number of incidences value; use a non-negative whole number.`,
      );
    }
    const type_of_incidence = cellText(row[indexes.type_of_incidence]);
    const issue_description = cellText(row[indexes.issue_description]);
    if (!type_of_incidence) {
      throw new Error(`Row ${index + 2} is missing Type of incidence.`);
    }
    if (!issue_description) {
      throw new Error(`Row ${index + 2} is missing Issue description.`);
    }
    parsedRows.push({
      row_key: `row-${index + 2}`,
      driver_uuid,
      email,
      number_of_incidences,
      type_of_incidence,
      issue_description,
    });
  }
  if (parsedRows.length === 0) {
    throw new Error("No incidence rows were found in the worksheet.");
  }
  return parsedRows;
};

const validateRiderLinks = async (rows: IncidenceValues[]) => {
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

export const IncidencePage = () => {
  const [notify, contextHolder] = message.useMessage();
  const [weeks, setWeeks] = useState<WeekRecord[]>([]);
  const [imports, setImports] = useState<IncidenceImport[]>([]);
  const [selectedWeekId, setSelectedWeekId] = useState<string>();
  const [selectedFile, setSelectedFile] = useState<File>();
  const [previewRows, setPreviewRows] = useState<IncidenceValues[]>([]);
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
        .from("incidence_imports")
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
      setImports((importsResult.data ?? []) as IncidenceImport[]);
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
      notify.success({ content: `Validated ${rows.length} incidence rows.` });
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
          content: `These driver identifiers do not match a Rider: ${visible}${
            remaining > 0 ? `, and ${remaining} more` : ""
          }.`,
        });
        return;
      }

      const { data: importRecord, error: importError } = await supabaseClient
        .from("incidence_imports")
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
            driver_uuid: row.driver_uuid,
            email: row.email,
            number_of_incidences: row.number_of_incidences,
            type_of_incidence: row.type_of_incidence,
            issue_description: row.issue_description,
            week_id: selectedWeekId,
            import_id: importId,
          }));
        const { error } = await supabaseClient
          .from("incidence_records")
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
          .from("incidence_imports")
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

  const handleDelete = async (record: IncidenceImport) => {
    setDeletingId(record.id);
    const { error } = await supabaseClient
      .from("incidence_imports")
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
  const previewColumns: TableColumnsType<IncidenceValues> = [
    {
      title: "Driver UUID",
      dataIndex: "driver_uuid",
      width: 280,
      render: (value: string | null) => value ?? "—",
    },
    {
      title: "Email",
      dataIndex: "email",
      width: 240,
      render: (value: string | null) => value ?? "—",
    },
    {
      title: "Number of incidence recorded",
      dataIndex: "number_of_incidence_recorded",
      width: 160,
    },
    { title: "Type of incidence", dataIndex: "type_of_incidence", width: 200 },
    { title: "Issue description", dataIndex: "issue_description", width: 360 },
  ];
  const importColumns: TableColumnsType<IncidenceImport> = [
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
          description={`This permanently deletes ${record.row_count} incidence records.`}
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
      <Card title="Import weekly incidence">
        <Space direction="vertical" size={16} style={{ display: "flex" }}>
          <Text type="secondary">Choose a week and Excel file</Text>
          <Select
            aria-label="Incidence week"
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
              Create a week before importing incidence records.
            </Text>
          )}
          <Space wrap>
            <input
              type="file"
              accept=".xlsx"
              aria-label="Choose incidence Excel file"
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
              <Table<IncidenceValues>
                rowKey="row_key"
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
      <Card title="Incidence import history">
        <Table<IncidenceImport>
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
