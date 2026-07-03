"use client";

/**
 * ValueSummaryChart (CA7) — the realized-vs-estimated story. A cumulative benefit-over-time line
 * chart with an overlay toggle for the estimated (promised) line, headline realized/estimated
 * totals, and a per-use-case breakdown bar. All figures come from the server roll-up in minor
 * units; this component only formats them (no valuation math in the browser).
 */

import { useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Card, Button } from "@/components/ui";
import { fromMinor, formatMoney } from "@/lib/money";

export interface OverTimePoint {
  month: string;
  cumulativeRealizedMinor: number;
  cumulativeEstimatedMinor: number;
}
export interface PerUseCasePoint {
  cardName: string;
  realizedMinor: number;
  estimatedMinor: number;
}
export interface ValueSummaryChartProps {
  realizedToDateMinor: number;
  estimatedToDateMinor: number;
  overTime: OverTimePoint[];
  perUseCase: PerUseCasePoint[];
  currency?: string;
}

const REALIZED = "var(--ov-accent, #2f6df6)";
const ESTIMATED = "#9aa4b2";

export function ValueSummaryChart({ realizedToDateMinor, estimatedToDateMinor, overTime, perUseCase, currency = "USD" }: ValueSummaryChartProps) {
  const [showEstimate, setShowEstimate] = useState(true);

  const lineData = overTime.map((p) => ({
    month: p.month,
    realized: fromMinor(p.cumulativeRealizedMinor, currency),
    estimated: fromMinor(p.cumulativeEstimatedMinor, currency),
  }));
  const barData = perUseCase.map((p) => ({
    name: p.cardName,
    realized: fromMinor(p.realizedMinor, currency),
    estimated: fromMinor(p.estimatedMinor, currency),
  }));

  const attainment = estimatedToDateMinor > 0 ? Math.round((realizedToDateMinor / estimatedToDateMinor) * 100) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-4)" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "var(--ov-space-3)" }}>
        <Stat label="Realized to date" value={formatMoney(realizedToDateMinor, currency)} tone={REALIZED} />
        <Stat label="Estimated to date" value={formatMoney(estimatedToDateMinor, currency)} tone={ESTIMATED} />
        <Stat label="Attainment" value={attainment === null ? "—" : `${attainment}%`} tone={attainment !== null && attainment >= 100 ? "var(--ov-success)" : "var(--ov-warning)"} />
      </div>

      <Card
        title="Benefit over time"
        actions={
          <Button variant="secondary" size="sm" onClick={() => setShowEstimate((s) => !s)} aria-pressed={showEstimate}>
            {showEstimate ? "Hide estimate" : "Show estimate"}
          </Button>
        }
      >
        <div style={{ width: "100%", height: 260 }}>
          <ResponsiveContainer>
            <LineChart data={lineData} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--ov-border)" />
              <XAxis dataKey="month" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} width={72} tickFormatter={(v: number) => formatMoney(Math.round(v * 100), currency)} />
              <Tooltip formatter={(value) => formatMoney(Math.round(Number(value) * 100), currency)} />
              <Legend />
              <Line type="monotone" dataKey="realized" name="Realized" stroke={REALIZED} strokeWidth={2} dot={false} />
              {showEstimate && (
                <Line type="monotone" dataKey="estimated" name="Estimated" stroke={ESTIMATED} strokeWidth={2} strokeDasharray="5 4" dot={false} />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {barData.length > 0 && (
        <Card title="By use case">
          <div style={{ width: "100%", height: Math.max(160, barData.length * 48) }}>
            <ResponsiveContainer>
              <BarChart data={barData} layout="vertical" margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--ov-border)" />
                <XAxis type="number" tick={{ fontSize: 12 }} tickFormatter={(v: number) => formatMoney(Math.round(v * 100), currency)} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 12 }} width={140} />
                <Tooltip formatter={(value) => formatMoney(Math.round(Number(value) * 100), currency)} />
                <Legend />
                <Bar dataKey="estimated" name="Estimated" fill={ESTIMATED} />
                <Bar dataKey="realized" name="Realized" fill={REALIZED} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div style={{ border: "1px solid var(--ov-border)", borderRadius: "var(--ov-radius-lg)", padding: "var(--ov-space-3) var(--ov-space-4)", background: "var(--ov-surface)" }}>
      <div style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-neutral-600)", textTransform: "uppercase", letterSpacing: "0.04em" }}>{label}</div>
      <div style={{ fontSize: "var(--ov-text-xl, 22px)", fontWeight: 700, color: tone }}>{value}</div>
    </div>
  );
}
