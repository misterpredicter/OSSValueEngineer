/**
 * Soft adapter for CA8's analyticsService (CA9). Analytics is a sibling Wave-2 workstream that
 * may land after CA9; to avoid a hard compile-time dependency the module is loaded via a
 * computed dynamic-import specifier (opaque to the type resolver) and gracefully degrades to an
 * empty rollup when absent. When CA8 ships `analyticsService.ts`, these calls light up with no
 * change here.
 */

import type { AuthContext } from "../auth/types";

async function loadAnalytics(): Promise<Record<string, unknown> | null> {
  try {
    // Computed specifier → not statically resolved, so tsc does not require the module to exist.
    const spec = "../services/" + "analyticsService";
    const mod = (await import(/* @vite-ignore */ spec)) as Record<string, unknown>;
    return mod;
  } catch {
    return null;
  }
}

export async function pipelineAnalytics(ctx: AuthContext): Promise<unknown> {
  const mod = await loadAnalytics();
  const fn = mod?.getPipelineAnalytics as ((c: AuthContext) => Promise<unknown>) | undefined;
  if (!fn) return { available: false, stages: [] };
  return fn(ctx);
}

export async function useCaseAnalytics(ctx: AuthContext): Promise<unknown> {
  const mod = await loadAnalytics();
  const fn = mod?.getUseCaseAnalytics as ((c: AuthContext) => Promise<unknown>) | undefined;
  if (!fn) return { available: false, useCases: [] };
  return fn(ctx);
}
