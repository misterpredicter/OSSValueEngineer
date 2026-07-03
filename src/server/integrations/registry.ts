/**
 * Connector registry (CA10). Resolves a `connectorId` to a live connector instance, loading the
 * offline fixtures from disk on first use. `integrationService` calls these; tests bypass them by
 * injecting an in-memory connector directly, so nothing here is on the test path.
 *
 * Fixture locations (per CA10 ownership):
 *   CRM       → prisma/seed/fixtures/crm/{salesforce,hubspot}.json
 *   Warehouse → fixtures/warehouse/{snowflake,bigquery}.csv
 * Paths resolve from the repo root (two/three levels up from this module) so they work regardless
 * of the process CWD.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  MockHubSpotConnector,
  MockSalesforceConnector,
  type HubSpotFixture,
  type SalesforceFixture,
} from "./crm/mockCrm";
import {
  MockBigQueryConnector,
  MockSnowflakeConnector,
  parseWarehouseCsv,
} from "./warehouse/mockWarehouse";
import type { CrmConnector, WarehouseConnector } from "./types";

const HERE = dirname(fileURLToPath(import.meta.url)); // src/server/integrations
const REPO_ROOT = resolve(HERE, "..", "..", ".."); // → openvalue/

function repoPath(...parts: string[]): string {
  return resolve(REPO_ROOT, ...parts);
}

export const CRM_CONNECTOR_IDS = ["salesforce", "hubspot"] as const;
export const WAREHOUSE_CONNECTOR_IDS = ["snowflake", "bigquery"] as const;

export async function loadCrmConnector(connectorId: string): Promise<CrmConnector> {
  switch (connectorId) {
    case "salesforce": {
      const raw = await readFile(repoPath("prisma", "seed", "fixtures", "crm", "salesforce.json"), "utf8");
      return new MockSalesforceConnector(JSON.parse(raw) as SalesforceFixture);
    }
    case "hubspot": {
      const raw = await readFile(repoPath("prisma", "seed", "fixtures", "crm", "hubspot.json"), "utf8");
      return new MockHubSpotConnector(JSON.parse(raw) as HubSpotFixture);
    }
    default:
      throw new Error(`unknown CRM connector: ${connectorId}`);
  }
}

export async function loadWarehouseConnector(connectorId: string): Promise<WarehouseConnector> {
  switch (connectorId) {
    case "snowflake": {
      const raw = await readFile(repoPath("fixtures", "warehouse", "snowflake.csv"), "utf8");
      return new MockSnowflakeConnector(parseWarehouseCsv(raw));
    }
    case "bigquery": {
      const raw = await readFile(repoPath("fixtures", "warehouse", "bigquery.csv"), "utf8");
      return new MockBigQueryConnector(parseWarehouseCsv(raw));
    }
    default:
      throw new Error(`unknown warehouse connector: ${connectorId}`);
  }
}
