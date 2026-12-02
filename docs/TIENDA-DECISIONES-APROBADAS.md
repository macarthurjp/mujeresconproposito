# Tienda Solidaria · Decisiones aprobadas (Fase 3)

Sustituye a `TIENDA-DECISIONES-PENDIENTES.md`. Aprobadas por Jean Pierre; no se vuelven a consultar.

| ID | Decisión | Implementación |
|---|---|---|
| DR-06 | Reserva de 72 h, configurable y prorrogable | `tienda_config.reserva_horas` (def. 72), trigger de inserción, `tienda_prorrogar_reserva`, `tienda_expirar_reservas` (migración `20261203100000`) |
| DR-07 | Administración completa de artículos en la app, con imágenes y variantes | `mobile/src/app/admin/tienda-articulo.tsx` + `lib/tienda-articulos*.ts` |
| DR-08 | WhatsApp por enlace `wa.me`, sin API | Web y app; mensaje exacto; solo si hay número válido |
| DR-09 | Exportar reportes solo en web; en la app solo se ven | Sin exportación en la app (intencional) |
| DR-10 | Redondeo por línea a 2 decimales. **Validación contable PENDIENTE** | Ver `TIENDA-VALIDACION-FINANCIERA.md`. Sin factura fiscal, NCF ni e-factura |
| DR-11 | Configuración general solo en web | Sin pantalla de parámetros en la app (intencional) |
| DR-12 | Docker/Supabase local primero, staging después | Ver `TIENDA-SUPABASE-LOCAL.md` y `TIENDA-STAGING-Y-RECUPERACION.md` |
