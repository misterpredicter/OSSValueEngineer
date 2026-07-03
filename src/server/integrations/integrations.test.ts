/**
 * CA10 connector unit tests (pure, no DB): CSV parsing, CRM field-mapping + cursor pagination +
 * status derivation + HubSpot orphan skip, warehouse FLOAT64 validation + cursor filtering, and the
 * NotImplemented real-adapter stubs.
 */

import { describe, it, expect } from "vitest";
import { parseCsv } from "./csv";
import {
  MockSalesforceConnector,
  MockHubSpotConnector,
  type SalesforceFixture,
  type HubSpotFixture,
} from "./crm/mockCrm";
import { MockSnowflakeConnector, parseWarehouseCsv } from "./warehouse/mockWarehouse";
import { RealSalesforceConnector, RealSnowflakeConnector, NotImplementedError } from "./notImplemented";

describe("parseCsv", () => {
  it("parses a header + rows, honoring quotes and CRLF", () => {
    const rows = parseCsv('a,b,c\r\n1,"two, still two",3\n4,5,6\n');
    expect(rows).toEqual([
      { a: "1", b: "two, still two", c: "3" },
      { a: "4", b: "5", c: "6" },
    ]);
  });
  it("handles a trailing row with no newline and escaped quotes", () => {
    const rows = parseCsv('x\n"he said ""hi"""');
    expect(rows).toEqual([{ x: 'he said "hi"' }]);
  });
});

describe("MockSalesforceConnector", () => {
  const fixture: SalesforceFixture = {
    accounts: [
      { Id: "A1", Name: "Acme", Industry: "Tech", NumberOfEmployees: 10, AnnualRevenue: 1000000 },
      { Id: "A2", Name: "Beta", AnnualRevenue: 500000 },
      { Id: "A3", Name: "Gamma" },
    ],
    opportunities: [
      { Id: "O1", AccountId: "A1", Name: "Deal 1", StageName: "Prospecting", Amount: 1000, IsWon: false, IsClosed: false },
      { Id: "O2", AccountId: "A2", Name: "Deal 2", StageName: "Closed Won", Amount: 2000, IsWon: true, IsClosed: true },
      { Id: "O3", AccountId: "A3", Name: "Deal 3", IsWon: false, IsClosed: true },
    ],
  };

  it("paginates accounts by cursor (page size 2) and converts money to minor units", async () => {
    const c = new MockSalesforceConnector(fixture);
    const p1 = await c.pullAccounts();
    expect(p1.records.map((r) => r.externalId)).toEqual(["A1", "A2"]);
    expect(p1.records[0]!.annualRevenueMinor).toBe(100000000);
    expect(p1.nextCursor).toBe("2");
    const p2 = await c.pullAccounts(p1.nextCursor);
    expect(p2.records.map((r) => r.externalId)).toEqual(["A3"]);
    expect(p2.nextCursor).toBeUndefined();
  });

  it("derives open/won/lost status from the CRM flags", async () => {
    const c = new MockSalesforceConnector(fixture);
    const all = [...(await c.pullOpportunities()).records, ...(await c.pullOpportunities("2")).records];
    expect(all.map((o) => o.status)).toEqual(["open", "won", "lost"]);
    expect(all[0]!.amountMinor).toBe(100000);
  });

  it("writeBack echoes a synthetic external id", async () => {
    const c = new MockSalesforceConnector(fixture);
    // Minimal payload — writeBack only reads externalOpportunityId.
    const res = await c.writeBack({ externalOpportunityId: "O1" } as never);
    expect(res.externalRecordId).toBe("sf-writeback-O1");
  });
});

describe("MockHubSpotConnector", () => {
  const fixture: HubSpotFixture = {
    companies: [{ id: "C1", properties: { name: "Co One" } }],
    deals: [
      { id: "D1", associatedCompanyId: "C1", properties: { dealname: "With company", dealstage: "closedwon", amount: "300" } },
      { id: "D2", properties: { dealname: "Orphan", dealstage: "appointmentscheduled", amount: "50" } },
    ],
  };
  it("skips deals with no associated company", async () => {
    const c = new MockHubSpotConnector(fixture);
    const page = await c.pullOpportunities();
    expect(page.records.map((d) => d.externalId)).toEqual(["D1"]);
    expect(page.records[0]!.status).toBe("won");
  });
});

describe("MockSnowflakeConnector row contract", () => {
  const csv = [
    "account,metricId,value,measuredAt,cursor,period",
    "ACME,m1,5.0,2026-01-31T00:00:00Z,2026-01-31T00:00:00Z,2026-01",
    "ACME,m1,not_a_float,2026-02-28T00:00:00Z,2026-02-28T00:00:00Z,2026-02",
    "ACME,m1,7.5,2026-03-31T00:00:00Z,2026-03-31T00:00:00Z,2026-03",
  ].join("\n");

  it("filters by cursor and flags non-FLOAT64 values", async () => {
    const c = new MockSnowflakeConnector(parseWarehouseCsv(csv));
    const all = await c.readMetrics(null);
    expect(all.rows).toHaveLength(3);
    expect(all.rows[0]!.valueValid).toBe(true);
    expect(all.rows[1]!.valueValid).toBe(false); // "not_a_float"
    expect(all.nextCursor).toBe("2026-03-31T00:00:00Z");

    const after = await c.readMetrics("2026-01-31T00:00:00Z");
    expect(after.rows.map((r) => r.period)).toEqual(["2026-02", "2026-03"]);
  });
});

describe("real adapters are NotImplemented stubs", () => {
  it("throws NotImplementedError", async () => {
    await expect(new RealSalesforceConnector().testConnection()).rejects.toBeInstanceOf(NotImplementedError);
    await expect(new RealSnowflakeConnector().readMetrics()).rejects.toBeInstanceOf(NotImplementedError);
  });
});
