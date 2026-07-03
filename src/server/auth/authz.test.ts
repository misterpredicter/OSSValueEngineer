/**
 * CA2 authz suite (T1–T6): `can()` over org roles, permission ordering, object ACL union, and
 * guest-via-SharedLink. Pure — no DB.
 */

import { describe, expect, it } from "vitest";
import { can, systemContext, type AuthContext, type OrgRole, type Permission } from "./types";

function ctx(orgRole: OrgRole, extra: Partial<AuthContext> = {}): AuthContext {
  return {
    workspaceId: "w1",
    principal: { type: "user", id: "u1" },
    orgRole,
    teamIds: [],
    scopes: [],
    via: "ui",
    ...extra,
  };
}

const OBJ = { type: "BusinessCase", id: "bc1" };

describe("can() — org role base grants (T1)", () => {
  const cases: Array<[OrgRole, Permission, boolean]> = [
    ["owner", "admin", true],
    ["admin", "admin", true],
    ["manager", "share", true],
    ["manager", "admin", false],
    ["member", "edit", true],
    ["member", "share", false],
    ["viewer", "view", true],
    ["viewer", "comment", false],
  ];
  it.each(cases)("%s can %s → %s", (role, perm, expected) => {
    expect(can(ctx(role), perm, OBJ)).toBe(expected);
  });
});

describe("permission ordering admin>share>edit>comment>view (T2)", () => {
  it("a higher grant implies every lower permission", () => {
    const manager = ctx("manager"); // base = share
    for (const p of ["view", "comment", "edit", "share"] as Permission[]) {
      expect(can(manager, p, OBJ)).toBe(true);
    }
    expect(can(manager, "admin", OBJ)).toBe(false);
  });
});

describe("object ACL grants elevate a user (T3)", () => {
  it("a viewer with an object edit grant can edit THAT object only", () => {
    const viewerWithGrant = ctx("viewer", {
      aclGrants: [{ objectType: "BusinessCase", objectId: "bc1", permission: "edit" }],
    });
    expect(can(viewerWithGrant, "edit", { type: "BusinessCase", id: "bc1" })).toBe(true);
    // A different object gets only the viewer base.
    expect(can(viewerWithGrant, "edit", { type: "BusinessCase", id: "bc2" })).toBe(false);
    expect(can(viewerWithGrant, "view", { type: "BusinessCase", id: "bc2" })).toBe(true);
  });

  it("unions to the MAX across multiple matching grants (user+team+role)", () => {
    const v = ctx("viewer", {
      aclGrants: [
        { objectType: "BusinessCase", objectId: "bc1", permission: "comment" },
        { objectType: "BusinessCase", objectId: "bc1", permission: "share" },
      ],
    });
    expect(can(v, "share", OBJ)).toBe(true);
    expect(can(v, "admin", OBJ)).toBe(false);
  });
});

describe("guest via SharedLink (T4)", () => {
  it("has NO role base — only the shared object grant applies", () => {
    const guest = ctx("viewer", {
      guest: true,
      aclGrants: [{ objectType: "BusinessCase", objectId: "bc1", permission: "view" }],
    });
    expect(can(guest, "view", { type: "BusinessCase", id: "bc1" })).toBe(true);
    // No workspace-wide view despite orgRole=viewer, because guest suppresses the role base.
    expect(can(guest, "view", { type: "BusinessCase", id: "bc2" })).toBe(false);
    // An object-less check is denied for guests.
    expect(can(guest, "view")).toBe(false);
  });

  it("a comment-scoped guest cannot edit (T5)", () => {
    const guest = ctx("viewer", {
      guest: true,
      aclGrants: [{ objectType: "BusinessCase", objectId: "bc1", permission: "comment" }],
    });
    expect(can(guest, "comment", { type: "BusinessCase", id: "bc1" })).toBe(true);
    expect(can(guest, "edit", { type: "BusinessCase", id: "bc1" })).toBe(false);
  });
});

describe("system context (T6)", () => {
  it("grants full privileges within its workspace", () => {
    const sys = systemContext("w1");
    expect(can(sys, "admin", OBJ)).toBe(true);
  });
});
