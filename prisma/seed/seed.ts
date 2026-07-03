/**
 * Northwind demo seed entry (CA12) — `npm run seed`.
 *
 * Wipes the DB, then builds the deterministic "Northwind Analytics" workspace (1 value framework,
 * 5 use cases incl. a linked-input DAG fixture, 3 accounts/opportunities, 3 business cases across
 * pre-sale / below-estimate / mature-realization stages with 6 months of measurements, a populated
 * analytics read model) plus a small Org B decoy for cross-tenant probes — all through the CA3–CA11
 * service layer under a fixed clock + seeded ids. Re-runnable: two runs print identical hashes.
 *
 * Offline + no keys: the AI value hypothesis uses the deterministic MockProvider (no
 * ANTHROPIC_API_KEY, no network). No top-level await (tsx runs this as CJS).
 */

import { resetAndSeedNorthwind } from "./northwind";
import { prisma } from "../../src/server/db/client";

async function main(): Promise<void> {
  const t0 = Date.now();
  const r = await resetAndSeedNorthwind();
  const ms = Date.now() - t0;

  const c = r.counts;
  console.log("[seed] Northwind Analytics demo seeded (deterministic).");
  console.log(`[seed]   workspace   : ${r.workspaceId} (admin@northwind.example)`);
  console.log(`[seed]   framework   : 1  use cases: ${c.useCases}  (incl. 1 non-monetary linked-input DAG calc)`);
  console.log(`[seed]   accounts    : ${c.accounts}  opportunities: ${c.opportunities}`);
  console.log(`[seed]   cases       : ${c.businessCases}  (pre-sale / below-estimate / mature)`);
  console.log(`[seed]   measurements: ${c.measurements}  summary rows: ${c.summaryRows}`);
  console.log(`[seed]   below-est   : realized ${r.figures.belowRealizedToDateMinor} / estimated ${r.figures.belowEstimatedToDateMinor} (minor)`);
  console.log(`[seed]   mature      : realized ${r.figures.matureRealizedToDateMinor} / estimated ${r.figures.matureEstimatedToDateMinor} (minor)`);
  console.log(`[seed]   decoy tenant: ${r.decoyWorkspaceId}`);
  console.log(`[seed]   determinism : ${r.hash}`);
  console.log(`[seed] done in ${ms}ms — run again to confirm an identical determinism hash.`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("[seed] FAILED:", err);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
