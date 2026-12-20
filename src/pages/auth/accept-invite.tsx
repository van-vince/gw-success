import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button, Card, Form, Input, Typography, message } from "antd";
import { LockOutlined, MailOutlined } from "@ant-design/icons";
import { supabaseClient } from "../../providers/supabase-client";

const { Title, Text } = Typography;

export const AcceptInvite = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(true);
  const [email, setEmail] = useState("");
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    let active = true;
    const queryParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(
      window.location.hash.replace(/^#/, ""),
    );

    const prepareInvite = async () => {
      const callbackError =
        queryParams.get("error_description") ??
        hashParams.get("error_description") ??
        queryParams.get("error") ??
        hashParams.get("error") ??
        "";

      if (callbackError) {
        if (active) {
          setEmail("");
          setSessionReady(false);
          setValidating(false);
        }
        message.error(
          callbackError.replaceAll("+", " ") ||
            "This invitation link is invalid or has expired.",
        );
        return;
      }

      const inviteCode =
        queryParams.get("code") ?? hashParams.get("code") ?? "";

      if (inviteCode) {
        const { data, error } =
          await supabaseClient.auth.exchangeCodeForSession(inviteCode);

        if (!active) return;
        setEmail(data.session?.user.email ?? "");
        setSessionReady(Boolean(data.session));
        setValidating(false);

        if (error) {
          console.error("Could not exchange invitation code:", error);
          message.error(
            error.message || "This invitation link is invalid or has expired.",
          );
        }
        return;
      }

      const tokenHash =
        queryParams.get("token_hash") ?? hashParams.get("token_hash") ?? "";

      if (tokenHash) {
        const linkType =
          queryParams.get("type") ?? hashParams.get("type") ?? "invite";
        const otpType = linkType === "invite" ? "invite" : "email";

        const { data, error } = await supabaseClient.auth.verifyOtp({
          token_hash: tokenHash,
          type: otpType,
        });

        if (!active) return;
        setEmail(data.session?.user.email ?? "");
        setSessionReady(Boolean(data.session));
        setValidating(false);

        if (error) {
          console.error("Could not verify invitation token:", error);
          message.error(
            error.message || "This invitation link is invalid or has expired.",
          );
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
        setEmail(data.session?.user.email ?? "");
        setSessionReady(Boolean(data.session));
        setValidating(false);

        if (error) {
          console.error("Could not establish invitation session:", error);
          message.error(
            error.message || "This invitation link is invalid or has expired.",
          );
        }
        return;
      }

      if (active) {
        setEmail("");
        setSessionReady(false);
        setValidating(false);
      }
    };

    const hasInviteCallback = Boolean(
      queryParams.get("code") ||
        queryParams.get("token_hash") ||
        queryParams.get("access_token") ||
        queryParams.get("error") ||
        queryParams.get("error_description") ||
        hashParams.get("code") ||
        hashParams.get("token_hash") ||
        hashParams.get("access_token") ||
        hashParams.get("error") ||
        hashParams.get("error_description"),
    );

    prepareInvite();

    const {
      data: { subscription },
    } = supabaseClient.auth.onAuthStateChange((_event, session) => {
      if (!active || !hasInviteCallback) return;
      setEmail(session?.user.email ?? "");
      setSessionReady(Boolean(session));
      setValidating(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleAccept = async (values: { password: string }) => {
    setLoading(true);

    try {
      const { error } = await supabaseClient.auth.updateUser({
        password: values.password,
      });

      if (error) throw error;

      message.success("Invitation accepted. You can now use the app.");
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Could not accept invitation:", error);
      message.error(
        error instanceof Error
          ? error.message
          : "Could not accept the invitation.",
      );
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
            Accept Invitation
          </Title>
          <Text type="secondary">
            Set a password to activate your Greenwheels account.
          </Text>
        </div>

        {validating ? (
          <Text>Validating invitation...</Text>
        ) : !sessionReady ? (
          <div>
            <Text type="danger">
              This invitation link is invalid or has expired.
            </Text>
            <br />
            <Button
              type="link"
              style={{ paddingLeft: 0 }}
              onClick={() => navigate("/login")}
            >
              Return to login
            </Button>
          </div>
        ) : (
          <Form layout="vertical" onFinish={handleAccept}>
            <Form.Item label="Email">
              <Input value={email} prefix={<MailOutlined />} disabled />
            </Form.Item>

            <Form.Item
              label="Password"
              name="password"
              rules={[
                { required: true, message: "Please enter a password" },
                { min: 8, message: "Password must be at least 8 characters" },
              ]}
            >
              <Input.Password
                prefix={<LockOutlined />}
                placeholder="Create a password"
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
              Accept Invitation
            </Button>
          </Form>
        )}
      </Card>
    </div>
  );
};
