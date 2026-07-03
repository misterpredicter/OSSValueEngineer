/**
 * CA2 field-redaction suite: the serializer strips `financial`/`pii` fields server-side for viewer
 * and guest, and NEVER lets `guardrailFlag` reach an external DTO (R6). Pure — no DB.
 */

import { describe, expect, it } from "vitest";
import { redactForContext, redactedClassesFor } from "./redact";
import type { AuthContext } from "./types";

function ctx(partial: Partial<AuthContext>): AuthContext {
  return {
    workspaceId: "w1",
    principal: { type: "user", id: "u1" },
    orgRole: "member",
    teamIds: [],
    scopes: [],
    via: "ui",
    ...partial,
  };
}

const row = {
  name: "Contoso Expansion",
  annualBenefitMinor: 5_000_00,
  roi: 4.2,
  guardrailFlag: true,
  ownerEmail: "rep@northwind.example",
  email: "rep@northwind.example",
  nested: [{ valueMinor: 20000, label: "row" }],
};

describe("redactedClassesFor", () => {
  it("member/manager/admin see everything", () => {
    expect(redactedClassesFor(ctx({ orgRole: "member" }))).toEqual([]);
    expect(redactedClassesFor(ctx({ orgRole: "admin" }))).toEqual([]);
  });
  it("viewer loses financial; guest loses financial + pii", () => {
    expect(redactedClassesFor(ctx({ orgRole: "viewer" }))).toEqual(["financial"]);
    expect(redactedClassesFor(ctx({ orgRole: "viewer", guest: true }))).toEqual(["financial", "pii"]);
  });
});

describe("redactForContext", () => {
  it("keeps all fields for an editor", () => {
    const out = redactForContext(ctx({ orgRole: "member" }), row) as typeof row;
    expect(out.annualBenefitMinor).toBe(5_000_00);
    expect(out.guardrailFlag).toBe(true);
  });

  it("strips financial fields (incl. guardrailFlag and nested money) for a viewer", () => {
    const out = redactForContext(ctx({ orgRole: "viewer" }), row) as Record<string, unknown>;
    expect(out.annualBenefitMinor).toBeUndefined();
    expect(out.roi).toBeUndefined();
    expect(out.guardrailFlag).toBeUndefined();
    expect((out.nested as Array<Record<string, unknown>>)[0]!.valueMinor).toBeUndefined();
    // Non-sensitive fields survive.
    expect(out.name).toBe("Contoso Expansion");
    // pii survives for an internal viewer.
    expect(out.email).toBe("rep@northwind.example");
  });

  it("strips financial AND pii for an external guest (R6)", () => {
    const out = redactForContext(ctx({ orgRole: "viewer", guest: true }), row) as Record<string, unknown>;
    expect(out.guardrailFlag).toBeUndefined();
    expect(out.email).toBeUndefined();
    expect(out.name).toBe("Contoso Expansion");
  });

  it("honors an explicit redactClasses override (external DTO builder)", () => {
    const out = redactForContext(ctx({ orgRole: "owner" }), row, { redactClasses: ["financial"] }) as Record<string, unknown>;
    expect(out.guardrailFlag).toBeUndefined();
    expect(out.roi).toBeUndefined();
  });
});
