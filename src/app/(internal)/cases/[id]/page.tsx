/**
 * Case Canvas route (`/cases/[id]`) — CA5. Server Component: builds the AuthContext, loads the
 * computed `CaseView` through `caseViewService`, and hands it to the `CaseCanvas` client island.
 * A cross-tenant or unknown id resolves to `notFound()` (404 semantics, no existence oracle).
 */

import { notFound } from "next/navigation";
import { EmptyState, Button } from "@/components/ui";
import Link from "next/link";
import { CaseCanvas } from "@/components/case";
import { getCaseView } from "@/server/services/caseViewService";
import { getInternalContext } from "../../_context";

export const dynamic = "force-dynamic";

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getInternalContext();
  if (!ctx) {
    return (
      <EmptyState
        title="Sign in to continue"
        action={
          <Link href="/login">
            <Button>Go to sign in</Button>
          </Link>
        }
      />
    );
  }

  const view = await getCaseView(ctx, id).catch(() => null);
  if (!view) notFound();

  return <CaseCanvas view={view} />;
}
