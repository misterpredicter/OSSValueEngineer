/**
 * MCP resources (CA9, §B.6): `value-framework://{id}`, `business-case://{id}`,
 * `value-summary://{scenarioId}`. Each resolves through the service layer (ACL + tenancy
 * enforced) and declares the read scope the dispatcher checks first. Cross-tenant ids resolve to
 * a not-found resource (no existence oracle).
 */

import type { AuthContext } from "../auth/types";
import { getFramework, getBusinessCase, getValueSummary, listScenarios } from "../services";
import { NotFoundError } from "../services/errors";

export interface McpResourceDef {
  scheme: string;
  scope: string;
  description: string;
  /** Parse the id out of a `scheme://id` uri and load the resource contents. */
  read: (ctx: AuthContext, id: string) => Promise<unknown>;
}

export const MCP_RESOURCES: McpResourceDef[] = [
  {
    scheme: "value-framework",
    scope: "framework:read",
    description: "The workspace value framework and its use cases.",
    read: async (ctx) => {
      const fw = await getFramework(ctx);
      if (!fw) throw new NotFoundError("ValueFramework");
      return fw;
    },
  },
  {
    scheme: "business-case",
    scope: "cases:read",
    description: "A business case with its scenarios.",
    read: async (ctx, id) => {
      const bc = await getBusinessCase(ctx, id);
      if (!bc) throw new NotFoundError("BusinessCase", id);
      const scenarios = await listScenarios(ctx, id);
      return { ...bc, scenarios };
    },
  },
  {
    scheme: "value-summary",
    scope: "cases:read",
    description: "The realized value summary for a scenario.",
    read: async (ctx, scenarioId) => {
      const vs = await getValueSummary(ctx, scenarioId);
      if (!vs) throw new NotFoundError("ValueSummary", scenarioId);
      return vs;
    },
  },
];

export const RESOURCES_BY_SCHEME = new Map(MCP_RESOURCES.map((r) => [r.scheme, r]));

/** Split `scheme://id` into its parts, or null if not a recognized OpenValue resource uri. */
export function parseResourceUri(uri: string): { scheme: string; id: string } | null {
  const m = /^([a-z-]+):\/\/(.+)$/.exec(uri);
  if (!m || m[1] === undefined || m[2] === undefined) return null;
  return { scheme: m[1], id: m[2] };
}
