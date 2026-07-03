/**
 * Mock CRM connectors (CA10, spec 6 §4.4). `MockSalesforceConnector` + `MockHubSpotConnector` read
 * fixtures shaped in each CRM's NATIVE field names and apply a declarative `fieldMap` to normalize
 * to OpenValue's `ExternalAccount`/`ExternalOpportunity`. No network — fixtures back the offline demo.
 *
 * Faithful behaviors:
 *  - cursor pagination: `pull*` returns a bounded page + `nextCursor` (a stringified offset).
 *  - status derivation: `open|won|lost` from the CRM Is-Won / Is-Closed flags.
 *  - HubSpot deals without a company association are SKIPPED (observed).
 *  - `writeBack` echoes a synthetic external record id; `integrationService` persists the row to
 *    `MockCrmWriteBack` so tests assert the exact `BusinessCaseWriteBack` shape.
 *
 * Currency crosses the boundary in Int minor units (blueprint C1): fixture amounts are dollars and
 * are converted here (× 100, rounded).
 */

import type {
  BusinessCaseWriteBack,
  ConnectionStatus,
  CrmConnector,
  ExternalAccount,
  ExternalOpportunity,
  FieldMap,
  Page,
} from "../types";

const PAGE_SIZE = 2;

/** SQLite/Prisma `Int` is 32-bit signed; minor-unit money above this overflows the column. */
const INT32_MAX = 2147483647;

function toMinor(dollars: number | null | undefined): number | undefined {
  if (dollars === null || dollars === undefined || !Number.isFinite(dollars)) return undefined;
  return Math.round(dollars * 100);
}

/**
 * Convert a large currency figure (e.g. annual revenue) to minor units, but OMIT it if it would
 * overflow the `Int` column. `Account.annualRevenueMinor` is `Int`, so revenues above ~$21.4M in
 * cents do not fit — a genuine schema gap tracked in NEEDS-SCHEMA.md (should be `BigInt`). Until
 * that lands, an over-range revenue is dropped rather than crashing the sync.
 */
function revenueMinor(dollars: number | null | undefined): number | undefined {
  const minor = toMinor(dollars);
  if (minor === undefined) return undefined;
  return minor > INT32_MAX || minor < -INT32_MAX ? undefined : minor;
}

function paginate<T>(records: T[], cursor: string | undefined, size = PAGE_SIZE): Page<T> {
  const offset = cursor ? Number(cursor) : 0;
  const start = Number.isFinite(offset) && offset >= 0 ? offset : 0;
  const slice = records.slice(start, start + size);
  const next = start + size;
  return { records: slice, nextCursor: next < records.length ? String(next) : undefined };
}

// ── Salesforce ──────────────────────────────────────────────────────
export interface SalesforceFixture {
  accounts: Array<{
    Id: string;
    Name: string;
    Industry?: string;
    NumberOfEmployees?: number;
    AnnualRevenue?: number;
  }>;
  opportunities: Array<{
    Id: string;
    AccountId: string;
    Name: string;
    StageName?: string;
    Amount?: number;
    CloseDate?: string;
    OwnerEmail?: string;
    CurrencyIsoCode?: string;
    IsWon?: boolean;
    IsClosed?: boolean;
  }>;
}

export const SALESFORCE_FIELD_MAP: FieldMap = {
  "Account.Name": "Account.name",
  "Account.Id": "Account.externalId",
  "Opportunity.Name": "Opportunity.name",
  "Opportunity.StageName": "Opportunity.stage",
  "Opportunity.Amount": "Opportunity.amountMinor",
  "Opportunity.CloseDate": "Opportunity.closeDate",
  "User.Email": "Opportunity.ownerEmail",
};

export class MockSalesforceConnector implements CrmConnector {
  readonly id = "salesforce";
  readonly fieldMap = SALESFORCE_FIELD_MAP;
  constructor(private readonly data: SalesforceFixture) {}

  async testConnection(): Promise<ConnectionStatus> {
    return { ok: true, detail: "mock salesforce (fixture-backed)" };
  }

  async pullAccounts(cursor?: string): Promise<Page<ExternalAccount>> {
    const page = paginate(this.data.accounts, cursor);
    return {
      records: page.records.map((a) => ({
        externalId: a.Id,
        name: a.Name,
        industry: a.Industry,
        numberOfEmployees: a.NumberOfEmployees,
        annualRevenueMinor: revenueMinor(a.AnnualRevenue),
      })),
      nextCursor: page.nextCursor,
    };
  }

  async pullOpportunities(cursor?: string): Promise<Page<ExternalOpportunity>> {
    const page = paginate(this.data.opportunities, cursor);
    return {
      records: page.records.map((o) => ({
        externalId: o.Id,
        accountExternalId: o.AccountId,
        name: o.Name,
        stage: o.StageName,
        amountMinor: toMinor(o.Amount),
        currency: o.CurrencyIsoCode ?? "USD",
        closeDate: o.CloseDate,
        ownerEmail: o.OwnerEmail,
        status: deriveStatus(o.IsWon, o.IsClosed),
      })),
      nextCursor: page.nextCursor,
    };
  }

  async writeBack(record: BusinessCaseWriteBack): Promise<{ externalRecordId: string }> {
    return { externalRecordId: `sf-writeback-${record.externalOpportunityId}` };
  }
}

// ── HubSpot ─────────────────────────────────────────────────────────
export interface HubSpotFixture {
  companies: Array<{ id: string; properties: Record<string, string> }>;
  deals: Array<{ id: string; properties: Record<string, string>; associatedCompanyId?: string }>;
}

export const HUBSPOT_FIELD_MAP: FieldMap = {
  "Company.name": "Account.name",
  "Company.id": "Account.externalId",
  "Deal.dealname": "Opportunity.name",
  "Deal.dealstage": "Opportunity.stage",
  "Deal.amount": "Opportunity.amountMinor",
  "Deal.closedate": "Opportunity.closeDate",
  "Owner.email": "Opportunity.ownerEmail",
};

export class MockHubSpotConnector implements CrmConnector {
  readonly id = "hubspot";
  readonly fieldMap = HUBSPOT_FIELD_MAP;
  constructor(private readonly data: HubSpotFixture) {}

  async testConnection(): Promise<ConnectionStatus> {
    return { ok: true, detail: "mock hubspot (fixture-backed)" };
  }

  async pullAccounts(cursor?: string): Promise<Page<ExternalAccount>> {
    const page = paginate(this.data.companies, cursor);
    return {
      records: page.records.map((c) => ({
        externalId: c.id,
        name: c.properties.name ?? "",
        industry: c.properties.industry,
        numberOfEmployees: numOrUndef(c.properties.numberofemployees),
        annualRevenueMinor: revenueMinor(numOrUndef(c.properties.annualrevenue)),
      })),
      nextCursor: page.nextCursor,
    };
  }

  async pullOpportunities(cursor?: string): Promise<Page<ExternalOpportunity>> {
    // HubSpot deals with no company association are SKIPPED (observed) — filter BEFORE paginating.
    const associated = this.data.deals.filter((d) => Boolean(d.associatedCompanyId));
    const page = paginate(associated, cursor);
    return {
      records: page.records.map((d) => ({
        externalId: d.id,
        accountExternalId: d.associatedCompanyId!,
        name: d.properties.dealname ?? "",
        stage: d.properties.dealstage,
        amountMinor: toMinor(numOrUndef(d.properties.amount)),
        currency: d.properties.deal_currency_code ?? "USD",
        closeDate: d.properties.closedate,
        ownerEmail: d.properties.hubspot_owner_email,
        status: deriveStatusFromStage(d.properties.dealstage),
      })),
      nextCursor: page.nextCursor,
    };
  }

  async writeBack(record: BusinessCaseWriteBack): Promise<{ externalRecordId: string }> {
    return { externalRecordId: `hs-writeback-${record.externalOpportunityId}` };
  }
}

// ── helpers ─────────────────────────────────────────────────────────
function numOrUndef(v: string | undefined): number | undefined {
  if (v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function deriveStatus(isWon?: boolean, isClosed?: boolean): "open" | "won" | "lost" {
  if (isWon) return "won";
  if (isClosed) return "lost";
  return "open";
}

/** HubSpot has no boolean flags in the fixture; derive from the well-known closed stage labels. */
function deriveStatusFromStage(stage?: string): "open" | "won" | "lost" {
  if (stage === "closedwon") return "won";
  if (stage === "closedlost") return "lost";
  return "open";
}
