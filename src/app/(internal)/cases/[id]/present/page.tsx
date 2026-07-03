/**
 * Internal Present route (`/cases/[id]/present`) — CA5. Full-screen deck (no app shell). Present
 * mode is a toggle on the same case object, not an export: the deck is rendered client-side and
 * deterministically from the same `CaseView` the canvas uses.
 */

import { notFound } from "next/navigation";
import { CasePresent } from "@/components/case/CasePresent";
import { getCaseView } from "@/server/services/caseViewService";
import { getInternalContext } from "../../../_context";

export const dynamic = "force-dynamic";

export default async function PresentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getInternalContext();
  if (!ctx) notFound();
  const view = await getCaseView(ctx, id).catch(() => null);
  if (!view) notFound();
  return <CasePresent view={view} backHref={`/cases/${id}`} />;
}
