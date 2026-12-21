import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, ownerAc } from "better-auth/plugins/organization/access";

/** Every permission in the product: resource → actions. */
export const statement = {
  ...defaultStatements,
  project: ["create", "read", "update", "delete"],
  lead: ["read"],
  billing: ["read", "manage"],
} as const;

export const ac = createAccessControl(statement);

const allProject = ["create", "read", "update", "delete"] as const;

export const roles = {
  owner: ac.newRole({
    ...ownerAc.statements,
    project: [...allProject],
    lead: ["read"],
    billing: ["read", "manage"],
  }),
  admin: ac.newRole({ ...adminAc.statements, project: [...allProject], lead: ["read"], billing: ["read"] }),
  editor: ac.newRole({ project: [...allProject], lead: ["read"] }),
  viewer: ac.newRole({ project: ["read"], lead: ["read"] }),
};

export type OrgRole = keyof typeof roles;
export const orgRoles = Object.keys(roles) as OrgRole[];
/** Roles an owner/admin may assign through invitations. */
export const invitableRoles: OrgRole[] = ["admin", "editor", "viewer"];

type Resource = keyof typeof statement;

export function isOrgRole(value: string): value is OrgRole {
  return Object.hasOwn(roles, value);
}

export function can<R extends Resource>(
  role: string,
  resource: R,
  action: (typeof statement)[R][number],
): boolean {
  if (!isOrgRole(role)) return false;
  return roles[role].authorize({ [resource]: [action] } as never).success;
}
