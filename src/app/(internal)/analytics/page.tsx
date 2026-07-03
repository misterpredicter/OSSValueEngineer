/**
 * Analytics route (CA8). Server component: builds the request's AuthContext (session cookie, PAT,
 * or dev-autologin), reads the analytics datasets through the CA8 service, and hands them to the
 * client `AnalyticsView` bound to the seeded default view. Renders non-empty offline once the seed
 * has populated `BusinessCaseSummary` rows; degrades to an empty state when unauthenticated or
 * before the seed runs.
 *
 * NOTE: the `(internal)` layout (nav shell) is owned by CA5. This page renders standalone until
 * that lands; it only depends on the frozen UI primitives + CA8's own components.
 */

import { headers } from "next/headers";
import { buildAuthContext } from "@/server/auth/context";
import { getRuntime } from "@/server/services/runtime";
import { getAnalyticsDataset } from "@/server/services/analyticsService";
import { AnalyticsView, DEFAULT_ANALYTICS_VIEW, type AnalyticsDataset } from "@/components/analytics";
import { EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";

async function loadDataset(): Promise<AnalyticsDataset | null> {
  const rt = getRuntime();
  try {
    const h = await headers();
    const req = new Request("http://internal/analytics", { headers: h as unknown as HeadersInit });
    const ctx = await buildAuthContext(req, "ui", { repo: rt.repo, clock: rt.clock });
    if (!ctx) return null;
    const ds = await getAnalyticsDataset(ctx);
    return ds as unknown as AnalyticsDataset;
  } catch {
    return null;
  }
}

export default async function AnalyticsPage() {
  const dataset = await loadDataset();

  return (
    <main style={{ maxWidth: 1200, margin: "0 auto", padding: "var(--ov-space-6) var(--ov-space-5)" }}>
      {dataset ? (
        <AnalyticsView view={DEFAULT_ANALYTICS_VIEW} dataset={dataset} />
      ) : (
        <EmptyState
          title="No analytics yet"
          description="Create a business case and add value use cases. Your portfolio analytics populate automatically as cases are built and realized."
        />
      )}
    </main>
  );
}
