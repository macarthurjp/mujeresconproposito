// RC7 (DEC-1) / RC8.1 · Lógica pura (sin dependencias de Expo) para que la app presente los permisos igual que el servidor:
// las seis claves financieras NUNCA se conceden por ser superadministrador; solo si el servidor las devuelve (permiso explícito
// concedido por otra persona, también a una superadministradora). Ocultar botones no es el control: el control lo hace la base de datos.
export const FINANCIAL_PERMISSION_KEYS: ReadonlySet<string> = new Set([
  'store_orders.confirm_payment', 'store_finance.refund', 'store_finance.prepare',
  'store_finance.settle', 'store_finance.receipts', 'store_finance.export',
]);

export const isFinancialPermission = (key: string) => FINANCIAL_PERMISSION_KEYS.has(key);

export type AccessLike = { isSuperAdmin: boolean; isRevoked: boolean; modulePermissions: string[] } | null;

export function canAdminPure(access: AccessLike, module: string, action: string): boolean {
  if (!access || access.isRevoked) return false;
  const key = `${module}.${action}`;
  if (access.modulePermissions.includes(key)) return true;
  return access.isSuperAdmin && !isFinancialPermission(key);
}

/** DR-40: la app no administra permisos de la Tienda Solidaria (solo la web). */
export const isAppEditableModule = (moduleKey: string) => !moduleKey.startsWith('store_') && moduleKey !== 'roles_audit';
