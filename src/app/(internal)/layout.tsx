/**
 * Layout for all authed internal routes. Wraps every page in the persistent nav shell so no page
 * has to (previously only Home and the case canvas self-wrapped, leaving Framework, Realization,
 * Analytics, and Settings without a rail). Present mode opts out inside `InternalShell`.
 */

import type { ReactNode } from "react";
import { InternalShell } from "@/components/shared";
import { AI_KEYED } from "./_context";

export default function InternalLayout({ children }: { children: ReactNode }) {
  return <InternalShell aiKeyed={AI_KEYED}>{children}</InternalShell>;
}
