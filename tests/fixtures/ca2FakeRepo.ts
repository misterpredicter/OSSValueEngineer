/**
 * Minimal in-memory TenantRepo for CA2 identity-flow unit tests (password + MFA gate + sessions +
 * token revocation). It lets us exercise `authenticate()` with a persisted `passwordHash` without
 * depending on the frozen schema's missing column (see NEEDS-SCHEMA.md) or a live SQLite file.
 *
 * It implements only the subset of the TenantRepo surface those flows call, with the same tenant
 * semantics that matter for the tests: `create` stamps workspaceId; tenant reads inject
 * workspaceId; `updateById` is workspace-scoped. It is deliberately NOT a general Prisma stand-in.
 */

import type { TenantRepo } from "@/server/db/tenantRepo";

type Row = Record<string, unknown>;

function keyOf(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

function matches(row: Row, where: Row): boolean {
  for (const [k, cond] of Object.entries(where)) {
    const v = row[k];
    if (cond !== null && typeof cond === "object" && "in" in (cond as Row)) {
      const arr = (cond as { in: unknown[] }).in;
      if (!arr.includes(v)) return false;
    } else if (v !== cond) {
      return false;
    }
  }
  return true;
}

export class FakeRepo {
  private readonly tables = new Map<string, Row[]>();

  private table(model: string): Row[] {
    const k = keyOf(model);
    let t = this.tables.get(k);
    if (!t) {
      t = [];
      this.tables.set(k, t);
    }
    return t;
  }

  /** Direct seed helper for tests (no workspace stamping). */
  seed(model: string, rows: Row[]): void {
    this.table(model).push(...rows.map((r) => ({ ...r })));
  }

  /** All rows of a model (for assertions). */
  all(model: string): Row[] {
    return this.table(model).map((r) => ({ ...r }));
  }

  transaction<T>(fn: (tx: FakeRepo) => Promise<T>): Promise<T> {
    return fn(this);
  }

  async create<T>(model: string, workspaceId: string, data: Row): Promise<T> {
    const row = { ...data, workspaceId };
    this.table(model).push(row);
    return { ...row } as T;
  }
  async createChild<T>(model: string, data: Row): Promise<T> {
    const row = { ...data };
    this.table(model).push(row);
    return { ...row } as T;
  }
  async findById<T>(model: string, workspaceId: string, id: string): Promise<T | null> {
    const r = this.table(model).find((x) => x.id === id && x.workspaceId === workspaceId);
    return r ? ({ ...r } as T) : null;
  }
  async findFirst<T>(model: string, workspaceId: string, where: Row = {}, _args: Row = {}): Promise<T | null> {
    void _args;
    const r = this.table(model).find((x) => x.workspaceId === workspaceId && matches(x, where));
    return r ? ({ ...r } as T) : null;
  }
  async findMany<T>(model: string, workspaceId: string, where: Row = {}, _args: Row = {}): Promise<T[]> {
    void _args;
    return this.table(model)
      .filter((x) => x.workspaceId === workspaceId && matches(x, where))
      .map((x) => ({ ...x }) as T);
  }
  async findFirstChild<T>(model: string, where: Row, _args: Row = {}): Promise<T | null> {
    void _args;
    const r = this.table(model).find((x) => matches(x, where));
    return r ? ({ ...r } as T) : null;
  }
  async findManyChild<T>(model: string, where: Row, _args: Row = {}): Promise<T[]> {
    void _args;
    return this.table(model).filter((x) => matches(x, where)).map((x) => ({ ...x }) as T);
  }
  async updateById<T>(model: string, workspaceId: string, id: string, data: Row): Promise<T> {
    const r = this.table(model).find((x) => x.id === id && x.workspaceId === workspaceId);
    if (!r) throw new Error(`${model} ${id} not found in workspace`);
    Object.assign(r, data);
    return { ...r } as T;
  }
  async updateChild<T>(model: string, where: Row, data: Row): Promise<T> {
    const r = this.table(model).find((x) => matches(x, where));
    if (!r) throw new Error(`${model} not found`);
    Object.assign(r, data);
    return { ...r } as T;
  }
}

/** Typed as a TenantRepo for the flow functions (they only touch the implemented subset). */
export function fakeRepo(): FakeRepo & TenantRepo {
  return new FakeRepo() as unknown as FakeRepo & TenantRepo;
}
