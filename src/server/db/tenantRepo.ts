/**
 * TenantRepo — the tenant-scoping choke point and the only module (besides `client.ts`)
 * that touches raw Prisma. Every service reaches the database through here.
 *
 * Guarantees it provides:
 *  - Reads on tenant-scoped models inject `where:{ workspaceId }`.
 *  - Writes on tenant-scoped models stamp `workspaceId` server-side (a `workspaceId` supplied
 *    in `data` is overwritten, never trusted).
 *  - `updateById` / `deleteById` first prove the row belongs to the caller's workspace; a
 *    cross-tenant id resolves to **not found (404 semantics)** — never 403, no existence oracle.
 *  - `transaction()` runs a callback with a repo bound to the Prisma interactive transaction
 *    client, so a service's whole mutation (rows + DomainEvent + AuditEvent) is atomic.
 *
 * Typing note: Prisma's generated delegates are not uniformly indexable by a string model
 * name, so the model dispatch uses a single, centralized structural cast INSIDE this module
 * (the sanctioned place). Callers get generic-typed results and never see `any`.
 *
 * CA2 hardens this module (adds RLS-parity assertions, richer scoping); the contract here is
 * stable so services do not change when CA2 lands.
 */

import { prisma, type PrismaClient, type Prisma } from "./client";
import { NotFoundError } from "../services/errors";

/** A Prisma client or an interactive-transaction client — both expose the model delegates. */
type PrismaLike = PrismaClient | Prisma.TransactionClient;

/** Minimal structural view of a generated Prisma model delegate. */
interface Delegate {
  create(args: unknown): Promise<unknown>;
  createMany(args: unknown): Promise<unknown>;
  findUnique(args: unknown): Promise<unknown>;
  findFirst(args: unknown): Promise<unknown>;
  findMany(args: unknown): Promise<unknown>;
  update(args: unknown): Promise<unknown>;
  updateMany(args: unknown): Promise<unknown>;
  upsert(args: unknown): Promise<unknown>;
  delete(args: unknown): Promise<unknown>;
  deleteMany(args: unknown): Promise<unknown>;
  count(args: unknown): Promise<unknown>;
}

/**
 * Names of models that carry a `workspaceId` column and are therefore tenant-scoped. Child
 * tables keyed only by a parent id (Subtotal, Total, Phase, InvestmentFee, …) are NOT here;
 * those go through the `*Child` helpers, and the service is responsible for having proven the
 * parent belongs to the tenant first.
 */
const TENANT_MODELS = new Set<string>([
  "user",
  "team",
  "session",
  "aclEntry",
  "account",
  "opportunity",
  "valueFramework",
  "propertyCategory",
  "calculation",
  "calcInput",
  "globalInput",
  "roiGuardrail",
  "supportingContent",
  "businessCase",
  "scenario",
  "useCaseCard",
  "comment",
  "measurement",
  "milestone",
  "businessCaseSummary",
  "sharedLink",
  "externalCollaborator",
  "oAuthClient",
  "accessToken",
  "refreshToken",
  "idempotencyKey",
  "integration",
  "secret",
  "warehouseSource",
  "warehouseMetricMapping",
  "byomServer",
  "mockCrmWriteBack",
  "syncRun",
  "exportJob",
  "webhookEndpoint",
  "agentSession",
  "proposedChange",
  "auditEvent",
  "domainEvent",
]);

export type TenantModel = string;

export class TenantRepo {
  constructor(private readonly client: PrismaLike = prisma) {}

  /** The lowercased delegate name → generated delegate. Centralized cast (sanctioned here). */
  private delegate(model: TenantModel): Delegate {
    const key = model.charAt(0).toLowerCase() + model.slice(1);
    const del = (this.client as unknown as Record<string, Delegate>)[key];
    if (!del) throw new Error(`TenantRepo: unknown model "${model}"`);
    return del;
  }

  private assertTenant(model: TenantModel): void {
    const key = model.charAt(0).toLowerCase() + model.slice(1);
    if (!TENANT_MODELS.has(key)) {
      throw new Error(
        `TenantRepo: "${model}" is not a tenant-scoped model; use the *Child helpers for parent-keyed rows.`,
      );
    }
  }

  /**
   * Run `fn` inside a single interactive transaction. The repo handed to `fn` is bound to the
   * transaction client, so all its writes commit or roll back together.
   */
  transaction<T>(fn: (tx: TenantRepo) => Promise<T>): Promise<T> {
    // Only a full PrismaClient exposes $transaction; a nested tx repo reuses the same client.
    const c = this.client as PrismaClient;
    if (typeof c.$transaction !== "function") {
      // Already inside a transaction: just run with the current client.
      return fn(this);
    }
    return c.$transaction((txClient) => fn(new TenantRepo(txClient)));
  }

  // ── tenant-scoped writes ───────────────────────────────────────────
  async create<T>(model: TenantModel, workspaceId: string, data: Record<string, unknown>): Promise<T> {
    this.assertTenant(model);
    return (await this.delegate(model).create({
      data: { ...data, workspaceId },
    })) as T;
  }

  // ── parent-keyed child writes (no workspaceId column) ──────────────
  async createChild<T>(model: TenantModel, data: Record<string, unknown>): Promise<T> {
    return (await this.delegate(model).create({ data })) as T;
  }

  // ── tenant-scoped reads ────────────────────────────────────────────
  async findById<T>(model: TenantModel, workspaceId: string, id: string): Promise<T | null> {
    this.assertTenant(model);
    return (await this.delegate(model).findFirst({ where: { id, workspaceId } })) as T | null;
  }

  async findByIdOrThrow<T>(model: TenantModel, workspaceId: string, id: string): Promise<T> {
    const row = await this.findById<T>(model, workspaceId, id);
    if (row === null) throw new NotFoundError(model, id);
    return row;
  }

  async findFirst<T>(
    model: TenantModel,
    workspaceId: string,
    where: Record<string, unknown> = {},
    args: Record<string, unknown> = {},
  ): Promise<T | null> {
    this.assertTenant(model);
    return (await this.delegate(model).findFirst({
      ...args,
      where: { ...where, workspaceId },
    })) as T | null;
  }

  async findMany<T>(
    model: TenantModel,
    workspaceId: string,
    where: Record<string, unknown> = {},
    args: Record<string, unknown> = {},
  ): Promise<T[]> {
    this.assertTenant(model);
    return (await this.delegate(model).findMany({
      ...args,
      where: { ...where, workspaceId },
    })) as T[];
  }

  async count(model: TenantModel, workspaceId: string, where: Record<string, unknown> = {}): Promise<number> {
    this.assertTenant(model);
    return (await this.delegate(model).count({ where: { ...where, workspaceId } })) as number;
  }

  // ── parent-keyed child reads (service must have proven parent tenancy) ─
  async findManyChild<T>(model: TenantModel, where: Record<string, unknown>, args: Record<string, unknown> = {}): Promise<T[]> {
    return (await this.delegate(model).findMany({ ...args, where })) as T[];
  }

  async findFirstChild<T>(model: TenantModel, where: Record<string, unknown>, args: Record<string, unknown> = {}): Promise<T | null> {
    return (await this.delegate(model).findFirst({ ...args, where })) as T | null;
  }

  // ── tenant-scoped updates / deletes (prove tenancy first → 404 on miss) ─
  async updateById<T>(model: TenantModel, workspaceId: string, id: string, data: Record<string, unknown>): Promise<T> {
    await this.findByIdOrThrow(model, workspaceId, id);
    // strip any client-supplied workspaceId; the tenant key is immutable
    const { workspaceId: _ignored, ...safe } = data;
    void _ignored;
    return (await this.delegate(model).update({ where: { id }, data: safe })) as T;
  }

  async deleteById<T>(model: TenantModel, workspaceId: string, id: string): Promise<T> {
    await this.findByIdOrThrow(model, workspaceId, id);
    return (await this.delegate(model).delete({ where: { id } })) as T;
  }

  // ── parent-keyed child updates / deletes ───────────────────────────
  async updateChild<T>(model: TenantModel, where: Record<string, unknown>, data: Record<string, unknown>): Promise<T> {
    return (await this.delegate(model).update({ where, data })) as T;
  }

  async upsertChild<T>(model: TenantModel, where: Record<string, unknown>, create: Record<string, unknown>, update: Record<string, unknown>): Promise<T> {
    return (await this.delegate(model).upsert({ where, create, update })) as T;
  }

  async deleteChild<T>(model: TenantModel, where: Record<string, unknown>): Promise<T> {
    return (await this.delegate(model).delete({ where })) as T;
  }

  async deleteManyChild(model: TenantModel, where: Record<string, unknown>): Promise<number> {
    const res = (await this.delegate(model).deleteMany({ where })) as { count: number };
    return res.count;
  }
}

/** Build a TenantRepo bound to the default singleton Prisma client. */
export function createDefaultTenantRepo(): TenantRepo {
  return new TenantRepo(prisma);
}
