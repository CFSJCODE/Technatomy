import type { Role } from "../db";

/** Hierarquia: cada papel herda as permissões dos papéis abaixo. */
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, super_admin: 3 };

export type Permission =
  | "project.read" | "project.create" | "project.generate"
  | "admin.access" | "admin.credentials" | "admin.users" | "admin.settings" | "admin.prompts" | "admin.skills"
  | "admin.roles.grant_admin";

const MIN_ROLE: Record<Permission, Role> = {
  "project.read": "viewer",
  "project.create": "editor",
  "project.generate": "editor",
  "admin.access": "admin",
  "admin.users": "admin",
  "admin.settings": "admin",
  "admin.prompts": "admin",
  "admin.skills": "admin",
  "admin.credentials": "super_admin",
  "admin.roles.grant_admin": "super_admin",
};

export function can(role: Role, permission: Permission): boolean {
  return RANK[role] >= RANK[MIN_ROLE[permission]];
}

export const isRole = (v: unknown): v is Role => typeof v === "string" && v in RANK;

/** Quem pode atribuir qual papel: admin gerencia editor/viewer; só super_admin cria admins. */
export function canAssignRole(actor: Role, target: Role): boolean {
  if (actor === "super_admin") return true;
  return actor === "admin" && RANK[target] < RANK.admin;
}

export class ForbiddenError extends Error {
  constructor(public permission: Permission) { super(`Permissão negada: ${permission}`); }
}
export function assertCan(role: Role, permission: Permission) {
  if (!can(role, permission)) throw new ForbiddenError(permission);
}
