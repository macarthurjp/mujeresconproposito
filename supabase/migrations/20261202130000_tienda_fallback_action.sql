-- Tienda Solidaria desde la app móvil: la verificación de respaldo (form-fallback-token) también debe poder
-- emitirse para la acción 'store-order'. Solo amplía el conjunto de acciones permitidas.
alter table public.form_verification_fallbacks drop constraint if exists form_verification_fallbacks_action_check;
alter table public.form_verification_fallbacks
  add constraint form_verification_fallbacks_action_check check (action in ('join', 'contact', 'store-order'));
