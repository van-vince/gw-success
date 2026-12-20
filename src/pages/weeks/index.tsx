import { useEffect, useState } from "react";
import { DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";
import {
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Table,
  Typography,
  message,
} from "antd";
import type { TableColumnsType } from "antd";
import { supabaseClient } from "../../providers/supabase-client";

const { Title, Text } = Typography;

type WeekRecord = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};

type WeekFormValues = {
  week_number: string;
  date_range: [Dayjs, Dayjs];
};

const displayDate = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString();
};

export const WeeksPage = () => {
  const [notify, contextHolder] = message.useMessage();
  const [form] = Form.useForm<WeekFormValues>();
  const [weeks, setWeeks] = useState<WeekRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string>();
  const [editingWeek, setEditingWeek] = useState<WeekRecord>();
  const [modalOpen, setModalOpen] = useState(false);

  const loadWeeks = async () => {
    setLoading(true);
    const { data, error } = await supabaseClient
      .from("weeks")
      .select("id, week_number, start_date, end_date")
      .order("week_number", { ascending: true });

    if (error) {
      notify.error({ content: `Unable to load weeks: ${error.message}` });
    } else {
      setWeeks((data ?? []) as WeekRecord[]);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadWeeks();
  }, []);

  const openCreate = () => {
    setEditingWeek(undefined);
    form.resetFields();
    setModalOpen(true);
  };

  const openEdit = (week: WeekRecord) => {
    setEditingWeek(week);
    form.setFieldsValue({
      week_number: week.week_number,
      date_range: [dayjs(week.start_date), dayjs(week.end_date)],
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      const [startDate, endDate] = values.date_range;
      if (endDate.isBefore(startDate, "day")) {
        notify.error({
          content: "The end date must be on or after the start date.",
        });
        return;
      }
      const weekNumber = values.week_number.trim();

      setSaving(true);
      const payload = {
        week_number: weekNumber,
        start_date: startDate.format("YYYY-MM-DD"),
        end_date: endDate.format("YYYY-MM-DD"),
      };
      const result = editingWeek
        ? await supabaseClient
            .from("weeks")
            .update(payload)
            .eq("id", editingWeek.id)
        : await supabaseClient.from("weeks").insert(payload);

      if (result.error) throw result.error;
      notify.success({
        content: editingWeek ? "Week updated." : "Week created.",
      });
      setModalOpen(false);
      setEditingWeek(undefined);
      await loadWeeks();
    } catch (error) {
      if (error && typeof error === "object" && "errorFields" in error) return;
      notify.error({
        content:
          error instanceof Error
            ? `Unable to save week: ${error.message}`
            : "Unable to save week.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (week: WeekRecord) => {
    setDeletingId(week.id);
    const { error } = await supabaseClient
      .from("weeks")
      .delete()
      .eq("id", week.id);

    if (error) {
      notify.error({ content: `Unable to delete week: ${error.message}` });
    } else {
      notify.success({ content: `Week ${week.week_number} deleted.` });
      setWeeks((current) => current.filter(({ id }) => id !== week.id));
    }
    setDeletingId(undefined);
  };

  const columns: TableColumnsType<WeekRecord> = [
    {
      title: "Week number",
      dataIndex: "week_number",
      width: 140,
      sorter: (a, b) =>
        a.week_number.localeCompare(b.week_number, undefined, {
          numeric: true,
        }),
    },
    {
      title: "Date range",
      key: "date_range",
      render: (_, week) =>
        `${displayDate(week.start_date)} – ${displayDate(week.end_date)}`,
      sorter: (a, b) => a.start_date.localeCompare(b.start_date),
    },
    {
      title: "Actions",
      key: "actions",
      width: 112,
      render: (_, week) => (
        <Space size={4}>
          <Button
            size="small"
            aria-label={`Edit week ${week.week_number}`}
            title="Edit week"
            icon={<EditOutlined />}
            onClick={() => openEdit(week)}
          />
          <Popconfirm
            title={`Delete week ${week.week_number}?`}
            description="This action cannot be undone."
            okText="Delete"
            okButtonProps={{ danger: true, loading: deletingId === week.id }}
            onConfirm={() => void handleDelete(week)}
          >
            <Button
              size="small"
              danger
              aria-label={`Delete week ${week.week_number}`}
              title="Delete week"
              icon={<DeleteOutlined />}
              loading={deletingId === week.id}
            />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Space
      direction="vertical"
      size={20}
      style={{ display: "flex"}}
    >
      {contextHolder}
      <Card
        title="Weeks"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            Create week
          </Button>
        }
      >
        <Table<WeekRecord>
          rowKey="id"
          columns={columns}
          dataSource={weeks}
          loading={loading}
          size="small"
          pagination={{ pageSize: 20, showSizeChanger: true }}
        />
      </Card>
      <Modal
        title={editingWeek ? "Edit week" : "Create week"}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => void handleSave()}
        confirmLoading={saving}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="week_number"
            label="Week number"
            rules={[
              {
                required: true,
                whitespace: true,
                message: "Enter a week number.",
              },
            ]}
          >
            <Input placeholder="e.g. Week 1 or Week one" />
          </Form.Item>
          <Form.Item
            name="date_range"
            label="Date range"
            rules={[
              { required: true, message: "Select a start and end date." },
            ]}
          >
            <DatePicker.RangePicker
              format="YYYY-MM-DD"
              style={{ width: "100%" }}
              placeholder={["Start date", "End date"]}
            />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
};
