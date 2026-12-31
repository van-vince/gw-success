import {
  AppstoreOutlined,
  BarChartOutlined,
  CloudUploadOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  LineChartOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SettingOutlined,
  SyncOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Layout, Menu, Typography } from "antd";
import type { MenuProps } from "antd";
import { useContext, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ColorModeContext } from "../../contexts/color-mode";
import "./sidebar.css";

const { Sider } = Layout;
const { Text } = Typography;

const navigationSections = [
  {
    key: "workspace",
    icon: <AppstoreOutlined />,
    label: "Workspace",
    children: [
      { key: "/", icon: <DashboardOutlined />, label: "Overview" },
      { key: "/daily-sync", icon: <SyncOutlined />, label: "Daily sync" },
      {
        key: "/weekly-performance",
        icon: <LineChartOutlined />,
        label: "Weekly performance",
      },
    ],
  },
  {
    key: "rider-operations",
    icon: <TeamOutlined />,
    label: "Rider operations",
    children: [{ key: "/riders", icon: <UserOutlined />, label: "Riders" }],
  },
  {
    key: "data",
    icon: <DatabaseOutlined />,
    label: "Data",
    children: [
      { key: "/data-feed", icon: <CloudUploadOutlined />, label: "Data feed" },
      { key: "/reports", icon: <BarChartOutlined />, label: "Reports" },
      { key: "/settings", icon: <SettingOutlined />, label: "Settings" },
    ],
  },
];

export const GreenSidebar = () => {
  const { mode } = useContext(ColorModeContext);
  const [isOpen, setIsOpen] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const selectedKey = location.pathname;
  const activeSection = navigationSections.find((section) =>
    section.children.some((item) => item.key === selectedKey)
  )?.key;

  const handleMenuClick: MenuProps["onClick"] = ({ key }) => {
    if (key.startsWith("/")) {
      navigate(key);
    }
  };

  return (
    <Sider
      className={`green-sidebar${
        mode === "dark" ? " green-sidebar--dark" : ""
      }`}
      width={isOpen ? 320 : 64}
      theme="light"
      breakpoint="lg"
      collapsedWidth={0}
    >
      <div className={`green-sidebar__layout${isOpen ? "" : " is-collapsed"}`}>
        <aside className="green-sidebar__rail" aria-label="Main sections">
          <div className="green-sidebar__mark" aria-label="Performance tracker">
            <img src="/logo.png" alt="" className="green-sidebar__logo" />
          </div>
          <div className="green-sidebar__rail-nav">
            {navigationSections.map((section) => (
              <button
                key={section.key}
                type="button"
                className={`green-sidebar__rail-button${
                  activeSection === section.key ? " is-active" : ""
                }`}
                aria-label={section.label}
                aria-pressed={activeSection === section.key}
                onClick={() => navigate(section.children[0].key)}
              >
                {section.icon}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="green-sidebar__toggle"
            aria-label={isOpen ? "Close sidebar" : "Open sidebar"}
            aria-expanded={isOpen}
            onClick={() => setIsOpen((open) => !open)}
          >
            {isOpen ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />}
          </button>
        </aside>

        <div className="green-sidebar__content">
          <div className="green-sidebar__brand">
            <div className="green-sidebar__brand-copy">
              <Text className="green-sidebar__brand-name">
                Performance Tracker
              </Text>
            </div>
          </div>
          <Menu
            className="green-sidebar__menu"
            mode="inline"
            theme="light"
            items={navigationSections}
            selectedKeys={[selectedKey]}
            defaultOpenKeys={navigationSections.map((section) => section.key)}
            onClick={handleMenuClick}
          />
        </div>
      </div>
    </Sider>
  );
};
