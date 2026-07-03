/**
 * The ONE raw Prisma client. This module is the single sanctioned importer of
 * `@prisma/client` (ESLint `no-restricted-imports` + `db:check` grep enforce this everywhere
 * else). Everything outside `src/server/db/` must go through `TenantRepo` or a service.
 *
 * A module-level singleton avoids exhausting SQLite connections across hot reloads.
 */

import { PrismaClient } from "@prisma/client";

// Re-exported so db-internal modules (TenantRepo) can type transaction clients without a
// second `@prisma/client` import elsewhere.
export type { PrismaClient } from "@prisma/client";
export type { Prisma } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { __ovPrisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.__ovPrisma ?? new PrismaClient();

if (!globalForPrisma.__ovPrisma) {
  globalForPrisma.__ovPrisma = prisma;
}
