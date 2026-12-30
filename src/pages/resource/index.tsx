import { Card, Empty, Space, Typography } from "antd";

const { Title, Paragraph } = Typography;

type ResourceLandingProps = {
  title: string;
  description: string;
};

export const ResourceLanding = ({
  title,
  description,
}: ResourceLandingProps) => (
  <Space
    direction="vertical"
    size={20}
    style={{ display: "flex", padding: 24 }}
  >
    <div>
      <Title level={2} style={{ marginBottom: 8, fontWeight: 700 }}>
        {title}
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 0 }}>
        {description}
      </Paragraph>
    </div>
    <Card>
      <Empty description={`No ${title.toLowerCase()} to display yet`} />
    </Card>
  </Space>
);
