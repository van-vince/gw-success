import { Button, Typography, theme } from "antd";
import { LeftOutlined, RightOutlined } from "@ant-design/icons";

const { Text } = Typography;

type WeekPickerProps = {
  options: string[];
  index: number;
  onChange: (index: number) => void;
};

export const formatGhs = (value: number) =>
  `GHS ${value.toLocaleString("en-GH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

// Options are ordered newest first, so "previous" moves to a higher index.
export const WeekPicker = ({ options, index, onChange }: WeekPickerProps) => {
  const { token } = theme.useToken();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        background: token.colorBgContainer,
        border: `1px solid ${token.colorBorderSecondary}`,
        borderRadius: 12,
        padding: "12px 16px",
      }}
    >
      <div style={{ minWidth: 0 }}>
        <Text type="secondary" style={{ fontSize: 12, letterSpacing: 0.5 }}>
          SELECTED WEEK
        </Text>
        <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.3 }}>
          {options[index]}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: 4,
          background: token.colorFillTertiary,
          borderRadius: 999,
          flexShrink: 0,
        }}
      >
        <Button
          type="text"
          shape="circle"
          icon={<LeftOutlined />}
          disabled={index >= options.length - 1}
          onClick={() => onChange(index + 1)}
          aria-label="Previous week"
        />
        <Button
          type="text"
          shape="circle"
          icon={<RightOutlined />}
          disabled={index === 0}
          onClick={() => onChange(index - 1)}
          aria-label="Next week"
        />
      </div>
    </div>
  );
};
