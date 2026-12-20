import {
  BarChartOutlined,
  CreditCardOutlined,
  DatabaseOutlined,
  FlagOutlined,
  TeamOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  DashboardOutlined,
} from "@ant-design/icons";
import { Layout, Menu, Typography } from "antd";
import type { MenuProps } from "antd";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import "./sidebar.css";

const { Sider } = Layout;
const { Text } = Typography;

const navigationItems: MenuProps["items"] = [
  { key: "/", icon: <DashboardOutlined />, label: "Dashboard" },
  {
    key: "add-data",
    icon: <DatabaseOutlined />,
    label: "Add data",
    children: [
      { key: "/riders", icon: <TeamOutlined />, label: "Riders" },
      { key: "/weeks", icon: <CalendarOutlined />, label: "Weeks" },
      { key: "/payments", icon: <CreditCardOutlined />, label: "Payments" },
      { key: "/incidence", icon: <FlagOutlined />, label: "Incidence" },
      {
        key: "/performance",
        icon: <CheckCircleOutlined />,
        label: "Performance",
      },
      {
        key: "/driver-quality",
        icon: <TeamOutlined />,
        label: "Driver quality",
      },
    ],
  },
  {
    key: "reports-section",
    icon: <BarChartOutlined />,
    label: "Reports",
    children: [
      { key: "/reports", icon: <BarChartOutlined />, label: "Reports" },
    ],
  },
];

export const GreenSidebar = () => {
  const [isOpen, setIsOpen] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const selectedKey = location.pathname;
  const activeSection =
    selectedKey === "/" || selectedKey === "/reports" ? "reports" : "data";

  const handleMenuClick: MenuProps["onClick"] = ({ key }) => {
    if (key.startsWith("/")) {
      navigate(key);
    }
  };

  return (
    <Sider
      className="green-sidebar"
      width={isOpen ? 300 : 64}
      theme="light"
      breakpoint="lg"
      collapsedWidth={0}
    >
      <div className={`green-sidebar__layout${isOpen ? "" : " is-collapsed"}`}>
        <aside className="green-sidebar__rail" aria-label="Main sections">
          <div className="green-sidebar__mark" aria-label="Performance tracker">
            <img
              src="/logo.png"
              alt=""
              className="green-sidebar__logo"
            />
          </div>
          <div className="green-sidebar__rail-nav">
            <button
              type="button"
              className={`green-sidebar__rail-button${
                activeSection === "reports" ? " is-active" : ""
              }`}
              aria-label="Dashboard"
              aria-pressed={activeSection === "reports"}
              onClick={() => navigate("/")}
            >
              <DashboardOutlined />
            </button>
            <button
              type="button"
              className={`green-sidebar__rail-button${
                activeSection === "data" ? " is-active" : ""
              }`}
              aria-label="Add data"
              aria-pressed={activeSection === "data"}
              onClick={() => navigate("/riders")}
            >
              <DatabaseOutlined />
            </button>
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
            items={navigationItems}
            selectedKeys={[selectedKey]}
            defaultOpenKeys={["add-data", "reports-section"]}
            onClick={handleMenuClick}
          />
        </div>
      </div>
    </Sider>
  );
};
