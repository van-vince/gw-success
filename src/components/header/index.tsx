import type { RefineThemedLayoutHeaderProps } from "@refinedev/antd";
import { useGetIdentity, useLogout } from "@refinedev/core";
import { LogoutOutlined, SafetyOutlined } from "@ant-design/icons";
import {
  Layout as AntdLayout,
  Avatar,
  Button,
  Space,
  Switch,
  theme,
  Typography,
} from "antd";
import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ColorModeContext } from "../../contexts/color-mode";
import { supabaseClient } from "../../providers/supabase-client";

const { Text } = Typography;
const { useToken } = theme;

type IUser = {
  id?: string | number;
  name?: string;
  email?: string;
  avatar?: string;
};

export const Header: React.FC<RefineThemedLayoutHeaderProps> = ({
  sticky = true,
}) => {
  const { token } = useToken();
  const { data: user } = useGetIdentity<IUser>();
  const { mutate: logout } = useLogout();
  const navigate = useNavigate();
  const [isAdmin, setIsAdmin] = useState(false);
  const { mode, setMode } = useContext(ColorModeContext);
  const emailFirstName = user?.email
    ?.split("@")[0]
    ?.split(/[._+-]/)[0]
    ?.trim();
  const fallbackName = user?.name?.split(/[\s@._+-]/)[0];
  const firstName = emailFirstName || fallbackName || "there";
  const avatarInitial = firstName.charAt(0).toUpperCase();

  useEffect(() => {
    let active = true;
    const loadRole = async () => {
      const { data: authData } = await supabaseClient.auth.getUser();
      if (!authData.user) return;
      const { data } = await supabaseClient
        .from("users")
        .select("role")
        .eq("id", authData.user.id)
        .maybeSingle();
      if (active) setIsAdmin(data?.role === "admin");
    };
    void loadRole();
    return () => {
      active = false;
    };
  }, []);

  const headerStyles: React.CSSProperties = {
    backgroundColor: token.colorBgElevated,
    display: "flex",
    justifyContent: "flex-end",
    alignItems: "center",
    padding: "0px 24px",
    height: "64px",
  };

  if (sticky) {
    headerStyles.position = "sticky";
    headerStyles.top = 0;
    headerStyles.zIndex = 1;
  }

  return (
    <AntdLayout.Header style={headerStyles}>
      <Space>
        {isAdmin && (
          <Button
            icon={<SafetyOutlined />}
            onClick={() => navigate("/admins")}
            aria-label="Open admin page"
          >
            Admin
          </Button>
        )}
        <Switch
          checkedChildren="🌛"
          unCheckedChildren="🔆"
          onChange={() => setMode(mode === "light" ? "dark" : "light")}
          defaultChecked={mode === "dark"}
        />
        <Space style={{ marginLeft: "8px" }} size="middle">
          <Text strong>Welcome, {firstName}</Text>
          <Avatar src={user?.avatar} alt={user?.name ?? user?.email}>
            {!user?.avatar && avatarInitial}
          </Avatar>
          <Button
            danger
            icon={<LogoutOutlined />}
            onClick={() => logout()}
          ></Button>
        </Space>
      </Space>
    </AntdLayout.Header>
  );
};
