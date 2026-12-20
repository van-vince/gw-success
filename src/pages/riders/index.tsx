import { useEffect, useRef, useState } from "react";
import { DeleteOutlined, EditOutlined } from "@ant-design/icons";
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import type { TableColumnsType } from "antd";
import readXlsxFile from "read-excel-file/browser";
import { useNavigate } from "react-router";
import { supabaseClient } from "../../providers/supabase-client";

const { Paragraph, Title, Text } = Typography;
const DRIVER_EMAIL_BATCH_SIZE = 1000;
const INSERT_BATCH_SIZE = 500;
const RIDER_LOAD_BATCH_SIZE = 50;
const RIDER_TABLE_SCROLL_HEIGHT = 480;

type Rider = {
  id: string;
  driver_uuid: string | null;
  driver_name: string;
  mobile: string;
  driver_email: string;
};

type RiderDetails = Omit<Rider, "id">;

type ImportResult = {
  riders: RiderDetails[];
  duplicateCount: number;
  invalidCount: number;
};

const normalizeHeader = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const cellText = (value: unknown) => String(value ?? "").trim();

const isValidEmail = (email: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const isValidUuid = (uuid: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    uuid,
  );

const getExistingDriverEmails = async () => {
  const emails = new Set<string>();
  let offset = 0;

  while (true) {
    const { data, error } = await supabaseClient
      .from("riders")
      .select("driver_email")
      .range(offset, offset + DRIVER_EMAIL_BATCH_SIZE - 1);

    if (error) throw error;

    for (const rider of data ?? []) {
      const email = cellText(rider.driver_email).toLowerCase();
      if (email) emails.add(email);
    }

    if (!data || data.length < DRIVER_EMAIL_BATCH_SIZE) break;
    offset += DRIVER_EMAIL_BATCH_SIZE;
  }

  return emails;
};

const parseWorkbook = async (
  file: File,
  existingEmails: Set<string>,
): Promise<ImportResult> => {
  const sheets = await readXlsxFile(file);
  const rows = sheets[0]?.data ?? [];
  if (rows.length === 0)
    throw new Error("The workbook does not contain a worksheet.");
  const headers = (rows[0] ?? []).map(normalizeHeader);
  const columnIndexes = {
    driver_uuid: headers.findIndex((header) =>
      ["driveruuid", "uuid", "driverid", "driveridentifier"].includes(header),
    ),
    driver_name: headers.findIndex((header) =>
      ["drivername", "name"].includes(header),
    ),
    mobile: headers.findIndex((header) =>
      ["mobile", "phone", "phonenumber", "mobilenumber"].includes(header),
    ),
    driver_email: headers.findIndex((header) =>
      ["driveremail", "email", "emailaddress"].includes(header),
    ),
  };
  const missingColumns = Object.entries(columnIndexes)
    .filter(([, index]) => index < 0)
    .map(([column]) => column.replace("_", " "));

  if (missingColumns.length) {
    throw new Error(
      `Missing required column${
        missingColumns.length > 1 ? "s" : ""
      }: ${missingColumns.join(", ")}.`,
    );
  }

  const seenEmails = new Set(existingEmails);
  const riders: RiderDetails[] = [];
  let duplicateCount = 0;
  let invalidCount = 0;

  for (const row of rows.slice(1)) {
    const driver_uuid = cellText(row[columnIndexes.driver_uuid]).toLowerCase();
    const driver_name = cellText(row[columnIndexes.driver_name]);
    const mobile = cellText(row[columnIndexes.mobile]);
    const driver_email = cellText(
      row[columnIndexes.driver_email],
    ).toLowerCase();

    if (![driver_uuid, driver_name, mobile, driver_email].some(Boolean))
      continue;
    if (!isValidUuid(driver_uuid) || !isValidEmail(driver_email)) {
      invalidCount += 1;
      continue;
    }
    if (seenEmails.has(driver_email)) {
      duplicateCount += 1;
      continue;
    }

    seenEmails.add(driver_email);
    riders.push({ driver_uuid, driver_name, mobile, driver_email });
  }

  return { riders, duplicateCount, invalidCount };
};

const importColumns: TableColumnsType<RiderDetails> = [
  { title: "Driver UUID", dataIndex: "driver_uuid" },
  { title: "Driver name", dataIndex: "driver_name" },
  { title: "Mobile", dataIndex: "mobile" },
  { title: "Driver email", dataIndex: "driver_email" },
];

export const RidersPage = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [notify, contextHolder] = message.useMessage();
  const [form] = Form.useForm<RiderDetails>();
  const [selectedFile, setSelectedFile] = useState<string>();
  const [riders, setRiders] = useState<RiderDetails[]>([]);
  const [savedRiders, setSavedRiders] = useState<Rider[]>([]);
  const [savedRidersLoading, setSavedRidersLoading] = useState(true);
  const [loadingMoreRiders, setLoadingMoreRiders] = useState(false);
  const [hasMoreRiders, setHasMoreRiders] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [editingRider, setEditingRider] = useState<Rider>();
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingRiderId, setDeletingRiderId] = useState<string>();
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [invalidCount, setInvalidCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const nextRiderOffset = useRef(0);
  const requestVersion = useRef(0);
  const isLoadingMoreRef = useRef(false);

  const loadSavedRiders = async (reset = false, searchTerm = activeSearch) => {
    if (!reset && (isLoadingMoreRef.current || !hasMoreRiders)) return;

    const version = reset ? ++requestVersion.current : requestVersion.current;
    const offset = reset ? 0 : nextRiderOffset.current;
    if (reset) {
      nextRiderOffset.current = 0;
      isLoadingMoreRef.current = false;
      setLoadingMoreRiders(false);
      setSavedRiders([]);
      setHasMoreRiders(true);
      setSavedRidersLoading(true);
    } else {
      isLoadingMoreRef.current = true;
      setLoadingMoreRiders(true);
    }

    try {
      let request = supabaseClient
        .from("riders")
        .select("id, driver_uuid, driver_name, mobile, driver_email")
        .order("driver_name", { ascending: true })
        .order("id", { ascending: true });

      if (searchTerm) {
        const escapedTerm = searchTerm
          .replace(/\\/g, "\\\\")
          .replace(/"/g, '\\"')
          .replace(/[(),]/g, "\\$&");
        const pattern = `"%${escapedTerm}%"`;
        request = request.or(
          `driver_uuid.ilike.${pattern},driver_name.ilike.${pattern},mobile.ilike.${pattern},driver_email.ilike.${pattern}`,
        );
      }

      const { data, error } = await request.range(
        offset,
        offset + RIDER_LOAD_BATCH_SIZE - 1,
      );
      if (error) throw error;
      if (version !== requestVersion.current) return;

      const batch = (data ?? []) as Rider[];
      setSavedRiders((current) => (reset ? batch : [...current, ...batch]));
      nextRiderOffset.current = offset + batch.length;
      setHasMoreRiders(batch.length === RIDER_LOAD_BATCH_SIZE);
    } catch (error) {
      if (version === requestVersion.current) {
        notify.error({
          content:
            error instanceof Error
              ? `Unable to load riders: ${error.message}`
              : "Unable to load riders.",
        });
      }
    } finally {
      if (version === requestVersion.current) {
        if (reset) setSavedRidersLoading(false);
        else {
          isLoadingMoreRef.current = false;
          setLoadingMoreRiders(false);
        }
      }
    }
  };

  useEffect(() => {
    void loadSavedRiders(true, activeSearch);
  }, [activeSearch]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setActiveSearch(searchInput.trim());
    }, 300);

    return () => window.clearTimeout(timeoutId);
  }, [searchInput]);

  const openEdit = (rider: Rider) => {
    setEditingRider(rider);
    form.setFieldsValue({
      driver_uuid: rider.driver_uuid,
      driver_name: rider.driver_name,
      mobile: rider.mobile,
      driver_email: rider.driver_email,
    });
  };

  const handleSaveEdit = async () => {
    if (!editingRider) return;

    try {
      const values = await form.validateFields();
      setSavingEdit(true);
      const { error } = await supabaseClient
        .from("riders")
        .update({
          ...values,
          driver_uuid: values.driver_uuid?.trim().toLowerCase() || null,
          driver_email: values.driver_email.trim().toLowerCase(),
        })
        .eq("id", editingRider.id);

      if (error) throw error;
      notify.success({ content: "Rider updated." });
      setEditingRider(undefined);
      await loadSavedRiders(true);
    } catch (error) {
      if (error && typeof error === "object" && "errorFields" in error) return;
      notify.error({
        content:
          error instanceof Error
            ? `Unable to update rider: ${error.message}`
            : "Unable to update rider.",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRemove = async (rider: Rider) => {
    setDeletingRiderId(rider.id);
    const { error } = await supabaseClient
      .from("riders")
      .delete()
      .eq("id", rider.id);

    if (error) {
      notify.error({ content: `Unable to remove rider: ${error.message}` });
    } else {
      notify.success({ content: "Rider removed." });
      setSavedRiders((current) => current.filter(({ id }) => id !== rider.id));
    }
    setDeletingRiderId(undefined);
  };

  const savedRiderColumns: TableColumnsType<Rider> = [
    { title: "Driver UUID", dataIndex: "driver_uuid", width: 250, },
    { title: "Driver name", dataIndex: "driver_name" },
    { title: "Mobile", dataIndex: "mobile" },
    { title: "Driver email", dataIndex: "driver_email" },
    {
      title: "Actions",
      key: "actions",
      width: 75,
      render: (_, rider) => (
        <Space size={4} onClick={(event) => event.stopPropagation()}>
          <Button
            size="small"
            aria-label={`Edit ${rider.driver_name}`}
            title="Edit rider"
            icon={<EditOutlined />}
            onClick={() => openEdit(rider)}
          />
          <Popconfirm
            title="Remove this rider?"
            description="This action cannot be undone."
            okText="Remove"
            okButtonProps={{
              danger: true,
              loading: deletingRiderId === rider.id,
            }}
            onConfirm={() => void handleRemove(rider)}
          >
            <Button
              size="small"
              danger
              aria-label={`Remove ${rider.driver_name}`}
              title="Remove rider"
              icon={<DeleteOutlined />}
              loading={deletingRiderId === rider.id}
            ></Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const handleFile = async (file?: File) => {
    if (!file) return;

    setLoading(true);
    setSelectedFile(file.name);
    setRiders([]);
    setDuplicateCount(0);
    setInvalidCount(0);

    try {
      const existingEmails = await getExistingDriverEmails();
      const result = await parseWorkbook(file, existingEmails);
      setRiders(result.riders);
      setDuplicateCount(result.duplicateCount);
      setInvalidCount(result.invalidCount);
      if (result.riders.length === 0) {
        notify.info({
          content: "No new valid riders were found in this workbook.",
        });
      }
    } catch (error) {
      setSelectedFile(undefined);
      notify.error({
        content:
          error instanceof Error
            ? error.message
            : "Unable to read the selected workbook.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleImport = async () => {
    if (riders.length === 0) return;

    setImporting(true);
    let insertedCount = 0;

    try {
      for (
        let offset = 0;
        offset < riders.length;
        offset += INSERT_BATCH_SIZE
      ) {
        const batch = riders.slice(offset, offset + INSERT_BATCH_SIZE);
        const { data, error } = await supabaseClient
          .from("riders")
          .upsert(batch, {
            onConflict: "driver_email",
            ignoreDuplicates: true,
          })
          .select("driver_email");

        if (error) throw error;
        insertedCount += data?.length ?? 0;
      }

      notify.success({
        content: `Added ${insertedCount} new rider${
          insertedCount === 1 ? "" : "s"
        }.`,
      });
      setRiders([]);
      setSelectedFile(undefined);
      await loadSavedRiders(true);
    } catch (error) {
      notify.error({
        content:
          error instanceof Error
            ? `Import failed: ${error.message}`
            : "Import failed. Check the riders table and try again.",
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Space
      direction="vertical"
      size={20}
      style={{ display: "flex"}}
    >
      {contextHolder}

      <Card title="Import from Excel">
        <Space direction="vertical" size={16} style={{ display: "flex" }}>
          <Text type="secondary">
            The first worksheet must have header columns for Driver UUID, Driver
            Name, Mobile, and Driver Email.
          </Text>
          <Space wrap>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx"
              hidden
              onChange={(event) => {
                void handleFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <Button
              onClick={() => fileInputRef.current?.click()}
              loading={loading}
            >
              Choose Excel file
            </Button>
            {selectedFile && <Text>{selectedFile}</Text>}
          </Space>

          {selectedFile && !loading && (
            <Space wrap>
              <Tag color="green">{riders.length} ready to import</Tag>
              <Tag>
                {duplicateCount} duplicate driver email
                {duplicateCount === 1 ? "" : "s"} skipped
              </Tag>
              {invalidCount > 0 && (
                <Tag color="orange">
                  {invalidCount} invalid UUID or driver email
                  {invalidCount === 1 ? "" : "s"} skipped
                </Tag>
              )}
            </Space>
          )}

          {riders.length > 0 && (
            <>
              <Table<RiderDetails>
                rowKey="driver_email"
                columns={importColumns}
                dataSource={riders}
                pagination={{ pageSize: 10, showSizeChanger: false }}
                scroll={{ x: true }}
                size="small"
              />
              <Button
                type="primary"
                onClick={() => void handleImport()}
                loading={importing}
              >
                Import {riders.length} rider{riders.length === 1 ? "" : "s"}
              </Button>
            </>
          )}
        </Space>
      </Card>

      <Card
        title={
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <Text strong style={{ fontSize: 16 }}>
              Rider directory
            </Text>
            <Input.Search
              placeholder="Search UUID, driver name, mobile, or email"
              aria-label="Search riders by UUID, driver name, mobile, or email"
              allowClear
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              style={{ width: 320, maxWidth: "100%" }}
            />
          </div>
        }
      >
        <Table<Rider>
          rowKey="id"
          columns={savedRiderColumns}
          dataSource={savedRiders}
          loading={savedRidersLoading}
          size="small"
          pagination={false}
          scroll={{ x: true, y: RIDER_TABLE_SCROLL_HEIGHT }}
          onScroll={(event) => {
            const { scrollTop, scrollHeight, clientHeight } =
              event.currentTarget;
            if (
              scrollHeight - scrollTop - clientHeight < 80 &&
              hasMoreRiders &&
              !savedRidersLoading &&
              !loadingMoreRiders
            ) {
              void loadSavedRiders(false);
            }
          }}
          onRow={(rider) => ({
            onClick: () => navigate(`/riders/show/${rider.id}`),
            style: { cursor: "pointer" },
          })}
        />
        {loadingMoreRiders && (
          <Text type="secondary">Loading more riders…</Text>
        )}
        {!hasMoreRiders && savedRiders.length > 0 && (
          <Text type="secondary">All matching riders are loaded.</Text>
        )}
      </Card>

      <Modal
        title="Edit rider"
        open={Boolean(editingRider)}
        onCancel={() => setEditingRider(undefined)}
        onOk={() => void handleSaveEdit()}
        confirmLoading={savingEdit}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="driver_uuid"
            label="Driver UUID"
            rules={[
              { required: true, message: "Driver UUID is required" },
              {
                pattern:
                  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
                message: "Enter a valid UUID",
              },
            ]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="driver_name"
            label="Driver name"
            rules={[{ required: true }]}
          >
            <Input />
          </Form.Item>
          <Form.Item name="mobile" label="Mobile">
            <Input />
          </Form.Item>
          <Form.Item
            name="driver_email"
            label="Driver email"
            rules={[{ required: true, type: "email" }]}
          >
            <Input />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
};
