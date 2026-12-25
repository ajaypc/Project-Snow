/**
 * Which role holds which permission, read from the migration that seeds
 * role_permissions. The app has no copy of this, so tests that stand in for
 * the database take it from here. A later migration that changes the grants
 * must be added to this file; tests/unit/03-permissions.test.ts fails until
 * it is.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Permission, RoleName } from "@/lib/permissions";

export const GRANTS_MIGRATION = "100_permission_catalog.sql";

const sql = readFileSync(resolve("supabase/migrations", GRANTS_MIGRATION), "utf8");

export const ROLE_GRANTS = Object.fromEntries(
  [...sql.matchAll(/^  \('([a-z_]+)', ARRAY\[(.*)\]::text\[\]\)/gm)]
    .map(([, role, list]) => [role, [...list.matchAll(/'([a-z_]+)'/g)].map(([, key]) => key)]),
) as Record<RoleName, Permission[]>;

export function grantsOf(role: string): Permission[] {
  return ROLE_GRANTS[role as RoleName] ?? [];
}

export function roleHas(role: string, permission: string): boolean {
  return grantsOf(role).includes(permission as Permission);
}
