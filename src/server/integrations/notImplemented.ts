/**
 * Real cloud adapters are out of scope for the MVP (spec 6 §2 / §B.10): they implement the same
 * interfaces and throw `NotImplementedError` until EE. Kept here so the connector registry can name
 * them and the admin UI can show "real adapter: coming (EE)" without a mock masquerading as real.
 */

import type {
  ConnectionStatus,
  CrmConnector,
  ExternalAccount,
  ExternalOpportunity,
  FieldMap,
  Page,
  WarehouseConnector,
  WarehouseMetricRow,
} from "./types";

export class NotImplementedError extends Error {
  readonly code = "not_implemented";
  constructor(what: string) {
    super(`${what} is not implemented in the MVP (EE feature)`);
    this.name = "NotImplementedError";
  }
}

export class RealSalesforceConnector implements CrmConnector {
  readonly id = "salesforce-real";
  readonly fieldMap: FieldMap = {};
  async testConnection(): Promise<ConnectionStatus> {
    throw new NotImplementedError("Salesforce (jsforce) connector");
  }
  async pullAccounts(): Promise<Page<ExternalAccount>> {
    throw new NotImplementedError("Salesforce pullAccounts");
  }
  async pullOpportunities(): Promise<Page<ExternalOpportunity>> {
    throw new NotImplementedError("Salesforce pullOpportunities");
  }
  async writeBack(): Promise<{ externalRecordId: string }> {
    throw new NotImplementedError("Salesforce writeBack");
  }
}

export class RealSnowflakeConnector implements WarehouseConnector {
  readonly id = "snowflake-real";
  async testConnection(): Promise<ConnectionStatus> {
    throw new NotImplementedError("Snowflake connector");
  }
  async readMetrics(): Promise<{ rows: WarehouseMetricRow[]; nextCursor: string | null }> {
    throw new NotImplementedError("Snowflake readMetrics");
  }
}
