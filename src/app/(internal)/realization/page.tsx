/**
 * Portfolio realization roll-up (CA7 `/realization`). Server component: every case in active
 * realization, with realized-to-date, estimated-to-date, and attainment, plus workspace totals.
 * Each row links to that case's realization canvas.
 */

import Link from "next/link";
import { EmptyState, Table, Badge, type TableColumn } from "@/components/ui";
import { getUiContext } from "@/components/realization/context";
import { getPortfolioSummary, type PortfolioRow } from "@/server/services/realizationService";
import { formatMoney } from "@/lib/money";

export default async function PortfolioRealizationPage() {
  const ctx = await getUiContext();
  if (!ctx) {
    return <EmptyState title="Sign in required" description="Authenticate to view the portfolio roll-up." />;
  }

  const portfolio = await getPortfolioSummary(ctx);

  if (portfolio.rows.length === 0) {
    return (
      <div style={{ padding: "var(--ov-space-6)", maxWidth: 900, margin: "0 auto" }}>
        <h1>Value realization</h1>
        <EmptyState title="No active realizations" description="Close a case as won to begin tracking realized value." />
      </div>
    );
  }

  const columns: TableColumn<PortfolioRow>[] = [
    {
      key: "name",
      header: "Business case",
      cell: (r) => (
        <Link href={`/cases/${r.businessCaseId}/realization`} style={{ color: "var(--ov-accent)", fontWeight: 600 }}>
          {r.businessCaseName}
        </Link>
      ),
    },
    { key: "uc", header: "Use cases", align: "right", cell: (r) => r.useCaseCount },
    { key: "realized", header: "Realized", align: "right", cell: (r) => formatMoney(r.realizedToDateMinor, r.currency) },
    { key: "estimated", header: "Estimated", align: "right", cell: (r) => formatMoney(r.estimatedToDateMinor, r.currency) },
    {
      key: "attain",
      header: "Attainment",
      align: "right",
      cell: (r) =>
        r.attainmentPct === null ? (
          <span style={{ color: "var(--ov-neutral-500)" }}>—</span>
        ) : (
          <Badge tone={r.attainmentPct >= 100 ? "success" : "warning"}>{r.attainmentPct}%</Badge>
        ),
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-5)", padding: "var(--ov-space-6)", maxWidth: 1000, margin: "0 auto" }}>
      <header>
        <h1 style={{ margin: 0 }}>Value realization</h1>
        <p style={{ color: "var(--ov-neutral-600)", marginTop: 4 }}>
          Portfolio realized <strong>{formatMoney(portfolio.totalRealizedMinor)}</strong> of{" "}
          <strong>{formatMoney(portfolio.totalEstimatedMinor)}</strong> estimated to date.
        </p>
      </header>
      <Table columns={columns} rows={portfolio.rows} rowKey={(r) => r.scenarioId} />
    </div>
  );
}
