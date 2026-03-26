export const ADMIN_ROLES = ['OWNER', 'ADMIN', 'REVIEWER'] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_CAPABILITIES = [
  'VIEW_TRANSACTIONS',
  'RESOLVE_TRANSACTIONS',
  'VIEW_AUDIT_LOGS',
  'VIEW_SETTINGS',
  'MANAGE_EXCHANGE_RATE',
  'MANAGE_BOT_REPLIES',
  'MANAGE_USERS',
] as const;

export type AdminCapability = (typeof ADMIN_CAPABILITIES)[number];

const ROLE_CAPABILITIES: Record<AdminRole, ReadonlySet<AdminCapability>> = {
  OWNER: new Set(ADMIN_CAPABILITIES),
  ADMIN: new Set([
    'VIEW_TRANSACTIONS',
    'RESOLVE_TRANSACTIONS',
    'VIEW_AUDIT_LOGS',
    'VIEW_SETTINGS',
    'MANAGE_EXCHANGE_RATE',
    'MANAGE_BOT_REPLIES',
  ]),
  REVIEWER: new Set(['VIEW_TRANSACTIONS', 'VIEW_AUDIT_LOGS', 'VIEW_SETTINGS']),
};

export type AdminPrincipal = {
  email: string;
  role: AdminRole;
};

export function isAdminRole(value: unknown): value is AdminRole {
  return (
    typeof value === 'string' &&
    (ADMIN_ROLES as readonly string[]).includes(value)
  );
}

export function canAdmin(
  principal: AdminPrincipal,
  capability: AdminCapability,
): boolean {
  return ROLE_CAPABILITIES[principal.role].has(capability);
}
