/**
 * External shared case (`/share/[token]`) — CA5 shell over CA9's token endpoints. Present-first,
 * no account, no internal chrome. This route intentionally builds NO AuthContext and loads NO
 * internal service data: the `ExternalPresent` client island fetches only the redacted DTO from
 * CA9's `GET /api/share/{token}/present` after the email-verify gate. Nothing internal (guardrail,
 * investment breakdown, provenance, activity) is reachable here.
 */

import { ExternalPresent } from "@/components/case";

export const dynamic = "force-dynamic";

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ExternalPresent token={token} />;
}
