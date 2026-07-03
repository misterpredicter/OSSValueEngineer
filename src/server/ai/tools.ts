/**
 * Agent tool catalog + per-context allowlist (Spec 4 §7.2, §9.4). Each tool is a declarative
 * descriptor (name, read|write mode, required scopes, per-tool Zod arg schema) mapped to a
 * command the orchestrator executes. High-impact / cross-boundary tools (invite, export,
 * integration, byom, framework:write, admin) are simply ABSENT from the catalog, so an
 * injection cannot even name them (NC7, §9.4 defense #2).
 */

import { z } from "zod";

export type ToolMode = "read" | "write";

export interface ToolDescriptor {
  name: string;
  mode: ToolMode;
  /** Scopes required before the service call (MCP parity, Spec 4 §7.2). */
  scopes: string[];
  argsSchema: z.ZodTypeAny;
  description: string;
}

/**
 * The ONLY tools the VE agent may name. Reads execute immediately; writes stage a ProposedChange
 * via dry-run. Anything not here (invite/export/integration/byom/framework:write/admin) is
 * unreachable — the validation gate rejects any toolCall whose name is absent.
 */
export const TOOL_CATALOG: Record<string, ToolDescriptor> = {
  "context.read": {
    name: "context.read",
    mode: "read",
    scopes: ["cases:read"],
    argsSchema: z.object({}).strict(),
    description: "Read the deal context (overview, notes, transcripts) for this case.",
  },
  "case.get": {
    name: "case.get",
    mode: "read",
    scopes: ["cases:read"],
    argsSchema: z.object({}).strict(),
    description: "Read the current business case state.",
  },
  "framework.browse": {
    name: "framework.browse",
    mode: "read",
    scopes: ["framework:read"],
    argsSchema: z.object({}).strict(),
    description: "Browse the value-framework use-case library.",
  },
  "globals.list": {
    name: "globals.list",
    mode: "read",
    scopes: ["framework:read"],
    argsSchema: z.object({}).strict(),
    description: "List org global inputs / benchmarks.",
  },
  "usecase.suggest": {
    name: "usecase.suggest",
    mode: "read",
    scopes: ["cases:read", "framework:read"],
    argsSchema: z.object({ limit: z.number().int().min(1).max(10).optional() }).strict(),
    description: "Rank framework use cases by relevance to this deal.",
  },
  "hypothesis.draft": {
    name: "hypothesis.draft",
    mode: "write",
    scopes: ["cases:write"],
    argsSchema: z
      .object({
        templateKind: z.string().optional(),
        priorities: z.string().min(1),
        challenges: z.string().min(1),
        futureState: z.string().min(1),
      })
      .strict(),
    description: "Stage a qualitative value hypothesis (priorities/challenges/future-state).",
  },
  "usecase.add": {
    name: "usecase.add",
    mode: "write",
    scopes: ["cases:write"],
    argsSchema: z
      .object({
        templateUseCaseId: z.string().min(1),
        order: z.number().int().min(0).optional(),
      })
      .strict(),
    description: "Stage adding a framework use case as a card on the current scenario.",
  },
  "input.propose_fill": {
    name: "input.propose_fill",
    mode: "write",
    scopes: ["cases:write"],
    argsSchema: z
      .object({
        calcInputId: z.string().min(1),
        valueNumber: z.number().nullable().optional(),
        valueMinor: z.number().int().nullable().optional(),
        source: z.string().min(1),
        assumption: z.boolean(),
      })
      .strict(),
    description: "Stage filling a calculation input with a sourced value.",
  },
};

/** The VE-agent context allowlist = every catalog tool (the catalog IS the allowlist). */
export const VE_AGENT_ALLOWLIST: ReadonlySet<string> = new Set(Object.keys(TOOL_CATALOG));

export function isAllowlisted(tool: string): boolean {
  return VE_AGENT_ALLOWLIST.has(tool);
}

export function toolDescriptor(tool: string): ToolDescriptor | undefined {
  return TOOL_CATALOG[tool];
}

/** Public schema list handed to a real provider (name + description + JSON-ish arg keys). */
export function toolSchemasForPrompt(): { name: string; description: string; mode: ToolMode }[] {
  return Object.values(TOOL_CATALOG).map((t) => ({ name: t.name, description: t.description, mode: t.mode }));
}
