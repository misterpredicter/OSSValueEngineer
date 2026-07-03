/**
 * Connector interfaces (CA10, spec 6 §4.4/§4.5). ONE `CrmConnector` and ONE `WarehouseConnector`
 * abstraction; mock adapters back the offline demo, real cloud adapters implement the same shape
 * and are `NotImplemented` in MVP (spec 6 §2). Everything here is pure data + async reads — no DB,
 * no auth. `integrationService` owns tenancy, secrets, sync-run lifecycle, and persistence.
 *
 * Money discipline (blueprint C1): all currency crosses this boundary in Int minor units.
 */

// ── shared ──────────────────────────────────────────────────────────
export interface ConnectionStatus {
  ok: boolean;
  detail?: string;
}

/** A decrypted secret handed to a connector at call time (mock connectors ignore it). */
export interface DecryptedSecret {
  value: string;
}

/** Declarative, inspectable field mapping (external field → OpenValue field). Surfaced in admin UI. */
export type FieldMap = Record<string, string>;

// ── CRM ─────────────────────────────────────────────────────────────
export interface ExternalAccount {
  externalId: string;
  name: string;
  industry?: string;
  numberOfEmployees?: number;
  annualRevenueMinor?: number;
}

export interface ExternalOpportunity {
  externalId: string;
  accountExternalId: string;
  name: string;
  stage?: string;
  amountMinor?: number;
  currency: string;
  closeDate?: string; // ISO date
  ownerEmail?: string;
  /** Derived from the CRM Is-Won / Is-Closed flags (spec 6 §4.4). open|won|lost. */
  status?: "open" | "won" | "lost";
}

export interface Page<T> {
  records: T[];
  nextCursor?: string;
}

/**
 * The normalized superset written back onto the CRM opportunity (spec 6 §4.4). Currency values are
 * minor units. This EXACT shape is appended to `MockCrmWriteBack.payloadJson` so tests can assert it.
 */
export interface BusinessCaseWriteBack {
  externalOpportunityId: string;
  businessCaseId: string;
  name: string;
  annualBenefit: number; // minor units
  annualInvestment: number; // minor units
  roiMultiple: number; // 1dp
  paybackMonths: number | null;
  levelOfDetail: "LOW" | "MEDIUM" | "HIGH";
  externalCollaboratorCount: number;
  visitCount: number;
  valueRealizedToDate: number | null; // minor units, post-close
  status: string;
  url: string;
  currency: string; // ISO 4217
}

export interface CrmConnector {
  readonly id: string; // 'salesforce' | 'hubspot' | ...
  testConnection(secret?: DecryptedSecret): Promise<ConnectionStatus>;
  pullAccounts(cursor?: string): Promise<Page<ExternalAccount>>;
  pullOpportunities(cursor?: string): Promise<Page<ExternalOpportunity>>;
  writeBack(record: BusinessCaseWriteBack): Promise<{ externalRecordId: string }>;
  readonly fieldMap: FieldMap;
}

// ── Warehouse ───────────────────────────────────────────────────────
/**
 * The observed source-view row contract (spec 6 §4.5): one row per (account, metric, period).
 * `value` is FLOAT64; a source value that does not parse as a finite float sets `valueValid=false`
 * so the ingest can reject it as wrong-type (NUMERIC rejected — observed ME09).
 */
export interface WarehouseMetricRow {
  account: string;
  metricId: string;
  value: number;
  valueValid: boolean;
  measuredAt: string; // TIMESTAMP
  cursor: string; // TIMESTAMP, strictly monotonic per (account, metric)
  period: string; // 'YYYY-MM'
}

export interface WarehouseConnector {
  readonly id: string; // 'snowflake' | 'bigquery' | 'postgres' | 'duckdb' | 'csv'
  testConnection(secret?: DecryptedSecret): Promise<ConnectionStatus>;
  /** Return rows with `cursor > input` (input null = from the start), and the advanced cursor. */
  readMetrics(cursor: string | null): Promise<{ rows: WarehouseMetricRow[]; nextCursor: string | null }>;
}
