// RC7 (DEC-1, DR-40) · La app no concede claves financieras al superadministrador ni edita permisos de la tienda.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAdminPure, FINANCIAL_PERMISSION_KEYS, isAppEditableModule, isFinancialPermission } from '../src/lib/permisos-financieros.ts';

const sa = { isSuperAdmin: true, isRevoked: false, modulePermissions: [] as string[] };

test('superadministrador sin autorización: ninguna clave financiera; el resto sí', () => {
  for (const k of FINANCIAL_PERMISSION_KEYS) { const [m, a] = k.split('.'); assert.equal(canAdminPure(sa, m, a), false, k); }
  assert.equal(canAdminPure(sa, 'store_orders', 'view'), true);
  assert.equal(canAdminPure(sa, 'events', 'delete'), true);
});

test('con la clave devuelta por el servidor (autorización vigente) sí; revocado nunca', () => {
  const conPago = { ...sa, modulePermissions: ['store_orders.confirm_payment'] };
  assert.equal(canAdminPure(conPago, 'store_orders', 'confirm_payment'), true);
  assert.equal(canAdminPure({ ...conPago, isRevoked: true }, 'store_orders', 'confirm_payment'), false);
  assert.equal(canAdminPure(null, 'events', 'view'), false);
});

test('seis claves financieras exactas; la tienda no se edita desde la app', () => {
  assert.equal(FINANCIAL_PERMISSION_KEYS.size, 6);
  assert.equal(isFinancialPermission('store_finance.view'), false);
  assert.equal(isAppEditableModule('store_finance'), false);
  assert.equal(isAppEditableModule('roles_audit'), false);
  assert.equal(isAppEditableModule('events'), true);
});
