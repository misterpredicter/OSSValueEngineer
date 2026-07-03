/**
 * Case realization canvas (CA7). Server component: resolves the case's single realization scenario,
 * loads the roll-up via `getRealizationView`, and composes the CA7 pieces — per-card conversion,
 * the measurement grid, the realized-vs-estimated summary chart, and the milestone list.
 *
 * Golden-path steps 7–10 live here: convert a card → enter monthly measurements (with carry-forward
 * fill + CSV import) → watch the Value Summary show realized-to-date with the estimate overlay.
 */

import { EmptyState, Card, Badge } from "@/components/ui";
import { MeasurementTable, ValueSummaryChart, MilestoneList, ConvertButton } from "@/components/realization";
import { getUiContext } from "@/components/realization/context";
import { getRuntime } from "@/server/services/runtime";
import { getRealizationView } from "@/server/services/realizationService";
import { getBusinessCase } from "@/server/services/businessCaseService";
import { monthRange } from "@/lib/dates";

export default async function CaseRealizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getUiContext();
  if (!ctx) {
    return <EmptyState title="Sign in required" description="Authenticate to view value realization." />;
  }

  const bc = await getBusinessCase(ctx, id);
  if (!bc) {
    return <EmptyState title="Case not found" description="This business case does not exist in your workspace." />;
  }

  const scenario = await getRuntime().repo.findFirst<{ id: string }>("Scenario", ctx.workspaceId, {
    businessCaseId: id,
    kind: "realization",
  });
  if (!scenario) {
    return (
      <div style={{ padding: "var(--ov-space-6)", maxWidth: 720 }}>
        <h1 style={{ marginBottom: "var(--ov-space-3)" }}>{bc.name}</h1>
        <EmptyState
          title="Not in realization yet"
          description="Close this case as won to open its realization scenario, then convert cards to start tracking actuals."
        />
      </div>
    );
  }

  const view = await getRealizationView(ctx, scenario.id);
  // Once measurements exist the window is their span; before that, offer a default entry window.
  const months = view.summary.months.length > 0 ? view.summary.months : monthRange("2026-01", "2026-06");

  const metrics = view.cards.flatMap((c) =>
    c.metrics.map((m) => ({ calcInputId: m.calcInputId, displayName: m.displayName, cardName: c.name, measurements: m.measurements })),
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-6)", padding: "var(--ov-space-6)", maxWidth: 1100, margin: "0 auto" }}>
      <header>
        <h1 style={{ margin: 0 }}>{bc.name}</h1>
        <p style={{ color: "var(--ov-neutral-600)", marginTop: 4 }}>Value realization · {bc.currency}</p>
      </header>

      <ValueSummaryChart
        realizedToDateMinor={view.summary.realizedToDateMinor}
        estimatedToDateMinor={view.summary.estimatedToDateMinor}
        overTime={view.summary.overTime}
        perUseCase={view.summary.perUseCase}
        currency={bc.currency}
      />

      <Card title="Use cases">
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-3)" }}>
          {view.cards.map((c) => (
            <div key={c.cardId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--ov-space-3)", padding: "8px 0", borderBottom: "1px solid var(--ov-border)" }}>
              <div>
                <span style={{ fontWeight: 600 }}>{c.name}</span>{" "}
                <Badge tone={c.valueCategory === "cost" ? "accent" : c.valueCategory === "revenue" ? "success" : "warning"}>{c.valueCategory}</Badge>
              </div>
              {c.converted ? (
                <Badge tone="success">tracking</Badge>
              ) : c.conversion ? (
                <ConvertButton
                  caseId={id}
                  scenarioId={scenario.id}
                  calculationId={c.conversion.calculationId}
                  calcName={c.conversion.calcName}
                  driverName={c.conversion.driverName}
                />
              ) : (
                <Badge tone="neutral">no calc</Badge>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card title="Measurements">
        <MeasurementTable caseId={id} scenarioId={scenario.id} months={months} metrics={metrics} />
      </Card>

      <Card title="Milestones">
        <MilestoneList caseId={id} global={view.milestones.global} useCase={view.milestones.useCase} />
      </Card>
    </div>
  );
}
