import { describe, expect, it } from "vitest";
import { can, invitableRoles, isOrgRole } from "@/server/permissions";

describe("role permissions", () => {
  it.each([
    ["owner", true, true, true],
    ["admin", true, true, false],
    ["editor", true, false, false],
    ["viewer", false, false, false],
  ] as const)("%s: create project=%s, invite=%s, manage billing=%s", (role, project, invite, billing) => {
    expect(can(role, "project", "create")).toBe(project);
    expect(can(role, "invitation", "create")).toBe(invite);
    expect(can(role, "billing", "manage")).toBe(billing);
  });

  it("every role can read projects and leads", () => {
    for (const role of ["owner", "admin", "editor", "viewer"]) {
      expect(can(role, "project", "read")).toBe(true);
      expect(can(role, "lead", "read")).toBe(true);
    }
  });

  it("unknown roles get nothing and owner is never invitable", () => {
    expect(isOrgRole("superuser")).toBe(false);
    expect(can("superuser", "project", "read")).toBe(false);
    expect(invitableRoles).not.toContain("owner");
  });
});
