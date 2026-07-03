/**
 * Service runtime: the ambient, injectable dependencies every service needs (tenant repo,
 * clock, idGen, audit writer). Bundled here rather than threaded through every call so the
 * `doThing(ctx, args, opts?)` contract stays clean, while remaining fully overridable for
 * deterministic tests and the seed (inject `fixedClock` + `seededIdGen`).
 *
 * No domain code reads `Date.now()`/`Math.random()`: it reads `rt.clock` / `rt.idGen`.
 */

import { createDefaultTenantRepo, type TenantRepo } from "../db/tenantRepo";
import { systemClock, type Clock } from "@/lib/clock";
import { systemIdGen, type IdGen } from "@/lib/ids";
import { ProvisionalAuditWriter, type AuditWriter } from "../audit/types";

export interface ServiceRuntime {
  repo: TenantRepo;
  clock: Clock;
  idGen: IdGen;
  audit: AuditWriter;
}

let override: ServiceRuntime | null = null;

/** Lazily-built default runtime (system clock/idGen, Prisma-backed repo, provisional audit). */
function buildDefault(): ServiceRuntime {
  return {
    repo: createDefaultTenantRepo(),
    clock: systemClock,
    idGen: systemIdGen,
    audit: new ProvisionalAuditWriter(),
  };
}

let cachedDefault: ServiceRuntime | null = null;

/** Get the active runtime. Tests/seed call `configureRuntime` first for determinism. */
export function getRuntime(): ServiceRuntime {
  if (override) return override;
  if (!cachedDefault) cachedDefault = buildDefault();
  return cachedDefault;
}

/** Install a runtime (deterministic clock/idGen for tests + seed). Returns the previous one. */
export function configureRuntime(rt: Partial<ServiceRuntime>): ServiceRuntime {
  const base = override ?? getRuntime();
  override = { ...base, ...rt };
  return override;
}

/** Clear any override, reverting to the lazily-built default. */
export function resetRuntime(): void {
  override = null;
}
