import { Typography, theme } from "antd";

const { Text } = Typography;

export type ChartPoint = { label: string; value: number };

export const LineChart = ({
  points,
  ariaLabel = "Weekly trips line chart",
  format = (value: number) => value.toLocaleString(),
}: {
  points: ChartPoint[];
  ariaLabel?: string;
  format?: (value: number) => string;
}) => {
  const { token } = theme.useToken();
  const width = 560;
  const height = 240;
  const padX = 24;
  const padTop = 28;
  const padBottom = 30;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const max = Math.max(1, ...points.map((p) => p.value));
  const baseY = padTop + innerH;
  const coords = points.map((p, i) => ({
    ...p,
    x:
      points.length === 1
        ? width / 2
        : padX + (i / (points.length - 1)) * innerW,
    y: baseY - (p.value / max) * innerH,
  }));
  const line = coords
    .map((c, i) => `${i ? "L" : "M"}${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");
  const area = coords.length
    ? `${line} L${coords[coords.length - 1].x.toFixed(
        1
      )} ${baseY} L${coords[0].x.toFixed(1)} ${baseY} Z`
    : "";

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      role="img"
      aria-label={ariaLabel}
    >
      {[0, 0.5, 1].map((f) => (
        <line
          key={f}
          x1={padX}
          x2={width - padX}
          y1={baseY - f * innerH}
          y2={baseY - f * innerH}
          stroke={token.colorBorderSecondary}
        />
      ))}
      <path d={area} fill={LINE_COLOR} fillOpacity={0.12} />
      <path
        d={line}
        fill="none"
        stroke={LINE_COLOR}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      {coords.map((c) => (
        <g key={c.label}>
          <circle
            cx={c.x}
            cy={c.y}
            r={4}
            fill={token.colorBgContainer}
            stroke={LINE_COLOR}
            strokeWidth={2}
          />
          <text
            x={c.x}
            y={c.y - 10}
            textAnchor="middle"
            fontSize={12}
            fill="#262626"
          >
            {format(c.value)}
          </text>
          <text
            x={c.x}
            y={height - 8}
            textAnchor="middle"
            fontSize={12}
            fill="#8c8c8c"
          >
            {c.label}
          </text>
        </g>
      ))}
    </svg>
  );
};

const LINE_COLOR = "#1677ff";

export const BarChart = ({
  points,
  ariaLabel,
  format = (value: number) => value.toLocaleString(),
}: {
  points: ChartPoint[];
  ariaLabel: string;
  format?: (value: number) => string;
}) => {
  const { token } = theme.useToken();
  const width = 560;
  const height = 240;
  const padX = 24;
  const padTop = 28;
  const padBottom = 30;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const max = Math.max(1, ...points.map((p) => p.value));
  const baseY = padTop + innerH;
  const slot = innerW / Math.max(points.length, 1);
  const barW = Math.min(48, slot * 0.6);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      height={height}
      role="img"
      aria-label={ariaLabel}
    >
      <line
        x1={padX}
        x2={width - padX}
        y1={baseY}
        y2={baseY}
        stroke={token.colorBorderSecondary}
      />
      {points.map((p, i) => {
        const barH = Math.max(0, (p.value / max) * innerH);
        const x = padX + slot * i + (slot - barW) / 2;
        const cx = x + barW / 2;
        const label =
          p.label.length > 12 ? `${p.label.slice(0, 11)}…` : p.label;
        return (
          <g key={p.label}>
            <rect
              x={x}
              y={baseY - barH}
              width={barW}
              height={barH}
              rx={4}
              fill={PIE_COLORS[i % PIE_COLORS.length]}
            />
            <text
              x={cx}
              y={baseY - barH - 8}
              textAnchor="middle"
              fontSize={12}
              fill="#262626"
            >
              {format(p.value)}
            </text>
            <text
              x={cx}
              y={height - 8}
              textAnchor="middle"
              fontSize={12}
              fill="#8c8c8c"
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

const PIE_COLORS = [
  "#1677ff",
  "#ff4d4f",
  "#faad14",
  "#52c41a",
  "#eb2f96",
  "#13c2c2",
];

export const DoughnutChart = ({
  slices,
  unit = "trips",
}: {
  slices: ChartPoint[];
  unit?: string;
}) => {
  const size = 200;
  const r = 90;
  const innerR = 56;
  const c = size / 2;
  const total = slices.reduce((s, sl) => s + sl.value, 0);
  let angle = -Math.PI / 2;

  const arcs = slices.map((slice, i) => {
    const fraction = slice.value / total;
    const color = PIE_COLORS[i % PIE_COLORS.length];
    if (fraction >= 0.9999) {
      return (
        <path
          key={slice.label}
          fillRule="evenodd"
          fill={color}
          d={`M${c - r} ${c} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${
            -2 * r
          } 0 Z M${c - innerR} ${c} a${innerR} ${innerR} 0 1 0 ${
            2 * innerR
          } 0 a${innerR} ${innerR} 0 1 0 ${-2 * innerR} 0 Z`}
        />
      );
    }
    const start = angle;
    const end = angle + fraction * 2 * Math.PI;
    angle = end;
    const point = (radius: number, theta: number) =>
      `${(c + radius * Math.cos(theta)).toFixed(2)} ${(
        c +
        radius * Math.sin(theta)
      ).toFixed(2)}`;
    const largeArc = fraction > 0.5 ? 1 : 0;
    return (
      <path
        key={slice.label}
        d={`M${point(r, start)} A${r} ${r} 0 ${largeArc} 1 ${point(
          r,
          end
        )} L${point(innerR, end)} A${innerR} ${innerR} 0 ${largeArc} 0 ${point(
          innerR,
          start
        )} Z`}
        fill={color}
        stroke="#fff"
        strokeWidth={2}
      />
    );
  });

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 24,
        flexWrap: "wrap",
        justifyContent: "center",
      }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        {arcs}
        <text
          x={c}
          y={c - 2}
          textAnchor="middle"
          fontSize={22}
          fontWeight={700}
          fill="#1f1f1f"
        >
          {total.toLocaleString()}
        </text>
        <text x={c} y={c + 18} textAnchor="middle" fontSize={12} fill="#8c8c8c">
          {unit}
        </text>
      </svg>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, minWidth: 180 }}>
        {slices.map((slice, i) => (
          <li
            key={slice.label}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginBottom: 8,
              fontSize: 14,
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 2,
                background: PIE_COLORS[i % PIE_COLORS.length],
                flexShrink: 0,
              }}
            />
            <span style={{ flex: 1 }}>{slice.label}</span>
            <Text type="secondary">
              {slice.value.toLocaleString()} (
              {((slice.value / total) * 100).toFixed(1)}%)
            </Text>
          </li>
        ))}
      </ul>
    </div>
  );
};
