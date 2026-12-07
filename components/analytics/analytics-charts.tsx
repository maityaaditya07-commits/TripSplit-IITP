"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getCurrencyMinorDecimals } from "@/engines/money";
import { formatMinorCurrency } from "@/lib/utils";

const CATEGORY_COLORS = [
  "#007AFF",
  "#09090B",
  "#2563EB",
  "#059669",
  "#0284C7",
  "#60A5FA",
  "#52525B",
  "#0F172A",
];

function formatCompactAxisMinor(minor: number, currency: string): string {
  const decimals = getCurrencyMinorDecimals(currency);
  const divisor = Math.pow(10, decimals);
  const major = Math.round(minor / divisor);
  if (Math.abs(major) >= 100000) {
    return `${(major / 100000).toFixed(1)}L`;
  }
  if (Math.abs(major) >= 1000) {
    return `${(major / 1000).toFixed(1)}k`;
  }
  return String(major);
}

export interface CategoryChartDatum {
  name: string;
  amountMinor: number;
  expenseCount: number;
}

export interface MemberChartDatum {
  name: string;
  paidMinor: number;
  assignedShareMinor: number;
}

export interface TrendChartDatum {
  bucketKey: string;
  label: string;
  amountMinor: number;
  expenseCount: number;
}

export function CategoryBreakdownChart({
  data,
  currency,
}: {
  data: CategoryChartDatum[];
  currency: string;
}) {
  return (
    <div
      className="h-[280px] w-full min-w-0"
      role="region"
      aria-label={`Category spending chart in ${currency}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 24 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 11, fill: "#475569" }}
            interval={0}
            angle={-20}
            textAnchor="end"
            height={52}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "#475569" }}
            tickFormatter={(val) => formatCompactAxisMinor(Number(val ?? 0), currency)}
            width={48}
          />
          <Tooltip
            formatter={(value) => [
              formatMinorCurrency(Number(value ?? 0), currency),
              "Expenditure",
            ]}
            contentStyle={{
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              fontSize: "12px",
            }}
          />
          <Bar dataKey="amountMinor" name="Expenditure" radius={[6, 6, 0, 0]}>
            {data.map((entry, idx) => (
              <Cell
                key={entry.name}
                fill={CATEGORY_COLORS[idx % CATEGORY_COLORS.length] ?? "#0f172a"}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MemberComparisonChart({
  data,
  currency,
}: {
  data: MemberChartDatum[];
  currency: string;
}) {
  return (
    <div
      className="h-[280px] w-full min-w-0"
      role="region"
      aria-label={`Member paid versus assigned shares chart in ${currency}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 18 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#475569" }} />
          <YAxis
            tick={{ fontSize: 11, fill: "#475569" }}
            tickFormatter={(val) => formatCompactAxisMinor(Number(val ?? 0), currency)}
            width={48}
          />
          <Tooltip
            formatter={(value, name) => [
              formatMinorCurrency(Number(value ?? 0), currency),
              String(name ?? ""),
            ]}
            contentStyle={{
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar dataKey="paidMinor" name="Paid by member" fill="#0f172a" radius={[4, 4, 0, 0]} />
          <Bar
            dataKey="assignedShareMinor"
            name="Assigned expense share"
            fill="#ea580c"
            radius={[4, 4, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SpendingTrendChart({
  data,
  currency,
}: {
  data: TrendChartDatum[];
  currency: string;
}) {
  return (
    <div
      className="h-[280px] w-full min-w-0"
      role="region"
      aria-label={`Expenditure trend over time in ${currency}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="bucketKey" tick={{ fontSize: 11, fill: "#475569" }} />
          <YAxis
            tick={{ fontSize: 11, fill: "#475569" }}
            tickFormatter={(val) => formatCompactAxisMinor(Number(val ?? 0), currency)}
            width={48}
          />
          <Tooltip
            formatter={(value) => [formatMinorCurrency(Number(value ?? 0), currency), "Spend"]}
            labelFormatter={(label) => `UTC Date: ${String(label ?? "")}`}
            contentStyle={{
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              fontSize: "12px",
            }}
          />
          <Area
            type="monotone"
            dataKey="amountMinor"
            name="Daily / Weekly Spend"
            stroke="#7c3aed"
            strokeWidth={2}
            fill="#7c3aed"
            fillOpacity={0.14}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
