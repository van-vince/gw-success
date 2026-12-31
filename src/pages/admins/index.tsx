import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DeleteOutlined, UserAddOutlined } from "@ant-design/icons";
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Popconfirm,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import type { TableColumnsType } from "antd";
import { useNavigate } from "react-router";
import { supabaseClient } from "../../providers/supabase-client";

const { Title, Text } = Typography;

type AppUser = {
  id: string;
  email: string | null;
  role: "admin" | "user";
  created_at: string;
};
type InviteForm = { email: string };
const EMPTY_USERS: AppUser[] = [];

const getErrorMessage = (error: unknown) => {
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "FunctionsFetchError"
  ) {
    const cause = "context" in error ? error.context : undefined;
    const causeMessage =
      cause instanceof Error ? ` Details: ${cause.message}` : "";
    return `The admin-users Edge Function could not be reached. Confirm it is deployed to this Supabase project and that its CORS settings allow this app's origin.${causeMessage}`;
  }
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

type AdminUsersData = {
  redirectToLogin?: boolean;
  currentUserId?: string;
  users: AppUser[];
  accessError?: string;
};

const fetchAdminUsers = async (): Promise<AdminUsersData> => {
  const { data: authData, error: authError } =
    await supabaseClient.auth.getUser();
  if (authError || !authData.user) {
    return { redirectToLogin: true, users: [] };
  }
  const currentUserId = authData.user.id;
  const { data: profile, error: profileError } = await supabaseClient
    .from("users")
    .select("role")
    .eq("id", currentUserId)
    .maybeSingle();
  if (profileError) throw profileError;
  if (profile?.role !== "admin") {
    return {
      currentUserId,
      users: [],
      accessError: "Administrator access is required to manage users.",
    };
  }
  const { data, error } = await supabaseClient
    .from("users")
    .select("id, email, role, created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return { currentUserId, users: (data ?? []) as AppUser[] };
};

export const AdminsPage = () => {
  const navigate = useNavigate();
  const [notify, contextHolder] = message.useMessage();
  const [form] = Form.useForm<InviteForm>();
  const usersQuery = useQuery({
    queryKey: ["admin-users"],
    queryFn: fetchAdminUsers,
  });
  const usersData = usersQuery.data;
  const users = usersData?.users ?? EMPTY_USERS;
  const currentUserId = usersData?.currentUserId;
  const loading = usersQuery.isPending;
  const accessError =
    usersData?.accessError ??
    (usersQuery.error ? getErrorMessage(usersQuery.error) : undefined);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string>();

  useEffect(() => {
    if (usersData?.redirectToLogin) navigate("/login", { replace: true });
  }, [usersData, navigate]);

  const loadUsers = usersQuery.refetch;

  const sendInvite = async (values: InviteForm) => {
    setSaving(true);
    try {
      const { data, error } = await supabaseClient.functions.invoke(
        "admin-users",
        {
          body: { action: "invite", email: values.email.trim().toLowerCase() },
        }
      );
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      notify.success({ content: `Invitation sent to ${values.email.trim()}.` });
      form.resetFields();
      await loadUsers();
    } catch (error) {
      notify.error({
        content: `Unable to send invitation: ${getErrorMessage(error)}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const removeUser = async (user: AppUser) => {
    setDeletingId(user.id);
    try {
      const { data, error } = await supabaseClient.functions.invoke(
        "admin-users",
        {
          body: { action: "remove", userId: user.id },
        }
      );
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      notify.success({ content: `Removed ${user.email ?? "user"}.` });
      await loadUsers();
    } catch (error) {
      notify.error({
        content: `Unable to remove user: ${getErrorMessage(error)}`,
      });
    } finally {
      setDeletingId(undefined);
    }
  };

  const columns: TableColumnsType<AppUser> = [
    {
      title: "Email",
      dataIndex: "email",
      render: (email: string | null) => email ?? "—",
    },
    {
      title: "Role",
      dataIndex: "role",
      width: 120,
      render: (role: AppUser["role"]) => (
        <Tag color={role === "admin" ? "green" : "default"}>{role}</Tag>
      ),
    },
    {
      title: "Created",
      dataIndex: "created_at",
      width: 200,
      render: (value: string) => new Date(value).toLocaleString(),
    },
    {
      title: "Actions",
      key: "actions",
      width: 100,
      render: (_, user) => (
        <Popconfirm
          title={`Remove ${user.email ?? "this user"}?`}
          description="This deletes the account and prevents further sign-in."
          okText="Remove"
          okButtonProps={{ danger: true, loading: deletingId === user.id }}
          onConfirm={() => void removeUser(user)}
          disabled={user.id === currentUserId}
        >
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            aria-label={`Remove ${user.email ?? "user"}`}
            disabled={user.id === currentUserId}
            loading={deletingId === user.id}
          />
        </Popconfirm>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={20} style={{ display: "flex" }}>
      {contextHolder}
      {accessError ? (
        <Alert type="error" showIcon message={accessError} />
      ) : (
        <>
          <Card title="Invite a user">
            <Form
              form={form}
              layout="inline"
              onFinish={(values) => void sendInvite(values)}
            >
              <Form.Item
                name="email"
                rules={[
                  {
                    required: true,
                    whitespace: true,
                    message: "Enter an email address.",
                  },
                  { type: "email", message: "Enter a valid email address." },
                ]}
              >
                <Input
                  type="email"
                  placeholder="user@example.com"
                  autoComplete="email"
                  style={{ width: 280 }}
                />
              </Form.Item>
              <Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  icon={<UserAddOutlined />}
                  loading={saving}
                >
                  Send invite
                </Button>
              </Form.Item>
            </Form>
          </Card>
          <Card title="Users">
            <Table<AppUser>
              rowKey="id"
              columns={columns}
              dataSource={users}
              loading={loading}
              size="small"
              pagination={{ pageSize: 20, showSizeChanger: true }}
            />
          </Card>
        </>
      )}
    </Space>
  );
};
