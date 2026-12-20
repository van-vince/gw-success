import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useNotification } from "@refinedev/core";
import { Button, Card, Form, Input, Typography } from "antd";
import { LockOutlined, MailOutlined } from "@ant-design/icons";
import { supabaseClient } from "../../providers/supabase-client";

const { Title, Text } = Typography;

export const ResetPassword = () => {
  const navigate = useNavigate();
  const { open } = useNotification();
  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const [email, setEmail] = useState("");

  useEffect(() => {
    let active = true;
    let recoverySessionReady = false;

    const queryParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(
      window.location.hash.replace(/^#/, ""),
    );

    const prepareReset = async () => {
      const callbackError =
        queryParams.get("error_description") ??
        hashParams.get("error_description") ??
        queryParams.get("error") ??
        hashParams.get("error") ??
        "";

      if (callbackError) {
        if (!active) return;
        setSessionReady(false);
        setEmail("");
        setValidating(false);
        open?.({
          type: "error",
          message: "Could not reset password",
          description: callbackError.replaceAll("+", " "),
        });
        return;
      }

      const recoveryCode =
        queryParams.get("code") ?? hashParams.get("code") ?? "";

      if (recoveryCode) {
        const { data, error } =
          await supabaseClient.auth.exchangeCodeForSession(recoveryCode);

        if (!active) return;
        if (data.session) recoverySessionReady = true;
        setSessionReady(Boolean(data.session));
        setEmail(data.session?.user.email ?? "");
        setValidating(false);

        if (error) {
          console.error("Could not exchange reset code:", error);
          open?.({
            type: "error",
            message: "Invalid password reset link",
            description:
              error.message ||
              "This password reset link is invalid or has expired.",
          });
        }
        return;
      }

      const tokenHash =
        queryParams.get("token_hash") ?? hashParams.get("token_hash") ?? "";

      if (tokenHash) {
        const { data, error } = await supabaseClient.auth.verifyOtp({
          token_hash: tokenHash,
          type: "recovery",
        });

        if (!active) return;
        if (data.session) recoverySessionReady = true;
        setSessionReady(Boolean(data.session));
        setEmail(data.session?.user.email ?? "");
        setValidating(false);

        if (error) {
          console.error("Could not verify reset token:", error);
          open?.({
            type: "error",
            message: "Invalid password reset link",
            description:
              error.message ||
              "This password reset link is invalid or has expired.",
          });
        }
        return;
      }

      const accessToken =
        queryParams.get("access_token") ?? hashParams.get("access_token") ?? "";
      const refreshToken =
        queryParams.get("refresh_token") ??
        hashParams.get("refresh_token") ??
        "";

      if (accessToken && refreshToken) {
        const { data, error } = await supabaseClient.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });

        if (!active) return;
        if (data.session) recoverySessionReady = true;
        setSessionReady(Boolean(data.session));
        setEmail(data.session?.user.email ?? "");
        setValidating(false);

        if (error) {
          console.error("Could not establish reset session:", error);
          open?.({
            type: "error",
            message: "Invalid password reset link",
            description:
              error.message ||
              "This password reset link is invalid or has expired.",
          });
        }
        return;
      }

      const { data: sessionData } = await supabaseClient.auth.getSession();

      if (!active) return;

      if (sessionData.session) {
        recoverySessionReady = true;
        setSessionReady(true);
        setEmail(sessionData.session.user.email ?? "");
      } else {
        setSessionReady(false);
        setEmail("");
      }
      setValidating(false);
    };

    prepareReset();

    let recoveryPollCount = 0;
    const recoveryPoll = window.setInterval(() => {
      if (!active) {
        window.clearInterval(recoveryPoll);
        return;
      }

      recoveryPollCount += 1;
      if (recoverySessionReady) {
        window.clearInterval(recoveryPoll);
      } else if (recoveryPollCount >= 20) {
        setSessionReady(false);
        setEmail("");
        setValidating(false);
        window.clearInterval(recoveryPoll);
      }
    }, 250);

    const {
      data: { subscription },
    } = supabaseClient.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      if (event === "PASSWORD_RECOVERY" && session) {
        recoverySessionReady = true;
        setSessionReady(true);
        setEmail(session.user.email ?? "");
        setValidating(false);
      }
    });

    return () => {
      active = false;
      window.clearInterval(recoveryPoll);
      subscription.unsubscribe();
    };
  }, [open]);

  const handleReset = async (values: { password: string }) => {
    setLoading(true);

    try {
      const { error } = await supabaseClient.auth.updateUser({
        password: values.password,
      });

      if (error) throw error;

      open?.({
        type: "success",
        message: "Password reset successfully",
        description: "Your password has been updated.",
      });
      await supabaseClient.auth.signOut();
      navigate("/login", { replace: true });
    } catch (error) {
      console.error("Could not reset password:", error);
      open?.({
        type: "error",
        message: "Could not reset password",
        description:
          error instanceof Error
            ? error.message
            : "Could not reset your password.",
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
            Reset Password
          </Title>
          <Text type="secondary">Enter a new password for your account.</Text>
        </div>

        {validating ? (
          <Text>Validating password reset link...</Text>
        ) : !sessionReady ? (
          <div>
            <Text type="danger">
              This password reset link is invalid or has expired.
            </Text>
            <br />
            <Button
              type="link"
              style={{ paddingLeft: 0 }}
              onClick={() => navigate("/forgot-password")}
            >
              Request a new reset link
            </Button>
          </div>
        ) : (
          <Form layout="vertical" onFinish={handleReset}>
            <Form.Item label="Email">
              <Input value={email} prefix={<MailOutlined />} disabled />
            </Form.Item>

            <Form.Item
              label="New Password"
              name="password"
              rules={[
                { required: true, message: "Please enter a new password" },
                { min: 8, message: "Password must be at least 8 characters" },
              ]}
            >
              <Input.Password
                prefix={<LockOutlined />}
                placeholder="Enter a new password"
              />
            </Form.Item>

            <Form.Item
              label="Confirm Password"
              name="confirmPassword"
              dependencies={["password"]}
              rules={[
                { required: true, message: "Please confirm your password" },
                ({ getFieldValue }) => ({
                  validator(_, value) {
                    if (!value || getFieldValue("password") === value) {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error("Passwords do not match"));
                  },
                }),
              ]}
            >
              <Input.Password
                prefix={<LockOutlined />}
                placeholder="Confirm your password"
              />
            </Form.Item>

            <Button
              type="primary"
              htmlType="submit"
              loading={loading}
              block
              size="large"
            >
              Reset Password
            </Button>
          </Form>
        )}
      </Card>
    </div>
  );
};
