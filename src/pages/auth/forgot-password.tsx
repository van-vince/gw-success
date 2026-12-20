import { useState } from "react";
import { useNavigate } from "react-router";
import { useNotification } from "@refinedev/core";
import { Button, Card, Form, Input, Typography } from "antd";
import { MailOutlined } from "@ant-design/icons";
import { supabaseClient } from "../../providers/supabase-client";

const { Title, Text } = Typography;

export const ForgotPassword = () => {
  const navigate = useNavigate();
  const { open } = useNotification();
  const [loading, setLoading] = useState(false);

  const handleForgotPassword = async (values: { email: string }) => {
    setLoading(true);
    try {
      const { error } = await supabaseClient.auth.resetPasswordForEmail(
        values.email.trim().toLowerCase(),
        {
          redirectTo: `${window.location.origin}/reset-password`,
        },
      );
      if (error) throw error;

      open?.({
        type: "success",
        message: "Reset email requested",
        description:
          "If an account exists for this email, Supabase will send password reset instructions. Check your inbox and spam folder.",
      });
    } catch (error) {
      open?.({
        type: "error",
        message: "Could not request password reset",
        description:
          error instanceof Error
            ? error.message
            : "Supabase could not send the reset email. Check Auth email/SMTP settings.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "#f4f7f5",
      }}
    >
      <Card style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <Title level={3} style={{ marginBottom: 8 }}>
            Forgot Password
          </Title>
          <Text type="secondary">
            Enter your email to receive password reset instructions.
          </Text>
        </div>

        <Form layout="vertical" onFinish={handleForgotPassword}>
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: "Please enter your email" },
              { type: "email", message: "Please enter a valid email" },
            ]}
          >
            <Input
              prefix={<MailOutlined />}
              placeholder="Enter your email"
              autoComplete="email"
            />
          </Form.Item>

          <Button
            type="primary"
            htmlType="submit"
            loading={loading}
            block
            size="large"
          >
            Send Reset Link
          </Button>

          <Button
            type="link"
            block
            style={{ marginTop: 8 }}
            onClick={() => navigate("/login")}
          >
            Back to Login
          </Button>
        </Form>
      </Card>
    </div>
  );
};
