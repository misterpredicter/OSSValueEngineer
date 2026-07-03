/**
 * Case list — the authed home (CA5). Server Component: builds the AuthContext, lists the
 * workspace's business cases through the service layer, and renders them in the app shell. Empty
 * and unauthenticated states are handled gracefully so the app never hard-crashes offline.
 */

import Link from "next/link";
import { Button, Badge, EmptyState } from "@/components/ui";
import { OnboardingChecklist } from "@/components/case";
import { formatMoney } from "@/lib/money";
import { listBusinessCases } from "@/server/services/businessCaseService";
import { getCaseView } from "@/server/services/caseViewService";
import { getInternalContext } from "./_context";

export const dynamic = "force-dynamic";

const LIFECYCLE_TONE: Record<string, "neutral" | "accent" | "success" | "warning"> = {
  draft: "neutral",
  editing: "neutral",
  saved: "accent",
  shared: "accent",
  closed_won: "success",
  realization_active: "success",
};

export default async function CaseListPage() {
  const ctx = await getInternalContext();

  if (!ctx) {
    return (
      <EmptyState
        title="Sign in to continue"
        description="No active session. Set OPENVALUE_DEV_AUTOLOGIN=1 for the offline demo, or sign in."
        action={
          <Link href="/login">
            <Button>Go to sign in</Button>
          </Link>
        }
      />
    );
  }

  const cases = await listBusinessCases(ctx);

  // Pull ROI headline per case (cheap for the seed's handful of cases).
  const rows = await Promise.all(
    cases.map(async (c) => {
      const view = await getCaseView(ctx, c.id).catch(() => null);
      const scenario = view?.scenarios.find((s) => s.id === view.defaultScenarioId) ?? view?.scenarios[0];
      return {
        id: c.id,
        name: c.name,
        lifecycle: c.lifecycle,
        currency: c.currency,
        benefitMinor: scenario?.valuation.annualBenefitMinor ?? null,
        roi: scenario?.valuation.roiMultiple ?? null,
      };
    }),
  );

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--ov-space-5)" }}>
        <h1 style={{ margin: 0, fontSize: "var(--ov-text-2xl)" }}>Business cases</h1>
        <Button disabled title="Creating cases lands with the framework editor (CA6)">
          New business case
        </Button>
      </div>

      {rows.length === 0 ? (
        <>
          <EmptyState
            icon="▦"
            title="No business cases yet"
            description="Seed the Northwind demo (npm run seed) or create a case to get started."
          />
          <div style={{ marginTop: "var(--ov-space-5)", display: "flex", justifyContent: "center" }}>
            <OnboardingChecklist />
          </div>
        </>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--ov-text-sm)" }}>
            <caption className="ov-visually-hidden">Business cases with lifecycle, annual benefit, and ROI.</caption>
            <thead>
              <tr>
                <th scope="col" style={th}>Name</th>
                <th scope="col" style={th}>Status</th>
                <th scope="col" style={{ ...th, textAlign: "right" }}>Annual benefit</th>
                <th scope="col" style={{ ...th, textAlign: "right" }}>ROI</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 600 }}>
                    <Link href={`/cases/${r.id}`}>{r.name}</Link>
                  </th>
                  <td style={td}>
                    <Badge tone={LIFECYCLE_TONE[r.lifecycle] ?? "neutral"}>{r.lifecycle.replace(/_/g, " ")}</Badge>
                  </td>
                  <td style={{ ...td, textAlign: "right" }}>
                    {r.benefitMinor == null ? "—" : formatMoney(r.benefitMinor, r.currency)}
                  </td>
                  <td style={{ ...td, textAlign: "right" }}>{r.roi == null ? "—" : `${r.roi.toFixed(1)}×`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const th: React.CSSProperties = {
  textAlign: "left",
  padding: "var(--ov-space-2) var(--ov-space-3)",
  borderBottom: "1px solid var(--ov-border)",
  color: "var(--ov-text-muted)",
  fontWeight: 600,
  whiteSpace: "nowrap",
};
const td: React.CSSProperties = {
  padding: "var(--ov-space-3)",
  borderBottom: "1px solid var(--ov-neutral-100)",
  whiteSpace: "nowrap",
};
