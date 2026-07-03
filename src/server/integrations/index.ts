/**
 * Integrations barrel (CA10). Connector interfaces + mock adapters + registry + scheduler wiring.
 * Tenancy, secrets, and sync-run persistence live in `src/server/services/integrationService.ts`.
 */

export * from "./types";
export { MockSalesforceConnector, MockHubSpotConnector, SALESFORCE_FIELD_MAP, HUBSPOT_FIELD_MAP } from "./crm/mockCrm";
export type { SalesforceFixture, HubSpotFixture } from "./crm/mockCrm";
export {
  MockSnowflakeConnector,
  MockBigQueryConnector,
  parseWarehouseCsv,
  type RawWarehouseRow,
} from "./warehouse/mockWarehouse";
export { NotImplementedError, RealSalesforceConnector, RealSnowflakeConnector } from "./notImplemented";
export { loadCrmConnector, loadWarehouseConnector, CRM_CONNECTOR_IDS, WAREHOUSE_CONNECTOR_IDS } from "./registry";
export { startIntegrationScheduler, scheduleCrmPull } from "./scheduler";
export { parseCsv } from "./csv";
